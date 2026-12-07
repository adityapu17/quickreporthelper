// GET /api/casn-sla?channel=email&from=YYYY-MM-DD&to=YYYY-MM-DD&h1=0&h2=23&limit=15
//
// SL (Service Level) interaksi = persen balasan (outbound) yang dibalas dalam <= `limit` menit (default 15) dari total balasan,
// pada rentang tanggal (WIB) dan rentang jam (WIB, inklusif) tertentu. Dihitung dari DUA sumber supaya bisa dibandingkan:
//
//  A. Detail Interaction non-voice  -> tabel response_gaps: satu baris per pasangan IN -> OUT dalam satu session.
//     Tanggal/jam = waktu pesan OUT (balasan dikirim). Tidak punya kategori customer, jadi hanya "semua interaksi".
//  B. Ticketing (file ticket)       -> kolom Response Time di tabel tickets (raw_json): satu angka per interaksi/tiket.
//     Tanggal/jam = date_start interaksi. Dihitung untuk semua interaksi dan khusus CASN.
//
// Kolom Response Time di file ticket dikenali otomatis (kandidat di ticket-fields.js) atau diisi di Setting
// (ticket_response_time, satuan di ticket_response_unit).
import { cachedJson } from '../_lib/cache.js';
import { parseTs, dateMode, resolveColumns, norm } from '../_lib/ticket-fields.js';

const CASN_START = '2026-11-27';
const START_YEAR = 2026, START_MONTH0 = 10;
const WIB_MS = 7 * 3600000;
const clean = (s) => String(s == null ? '' : s).trim();
const r2 = (n) => (n == null || !isFinite(n)) ? null : Math.round(n * 100) / 100;

function normCust(v) {
  return String(v == null ? '' : v).replace(/['‘’‚‛`´"“”]/g, '').replace(/[ ​-‍﻿]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}
function isCasn(v) {
  const n = normCust(v);
  return /\bcasn\b/.test(n) && !/\b(non|bukan|bkn|tidak)\b/.test(n);
}

// Response time (menit) dari nilai sel mentah. Angka biasa dikali satuan; "jj:mm:dd" / "jj:mm" dibaca sebagai durasi.
function parseRtMinutes(v, unit) {
  if (v === null || v === undefined) return null;
  const factor = unit === 'detik' ? 1 / 60 : unit === 'jam' ? 60 : 1;
  if (typeof v === 'number') return isFinite(v) && v >= 0 ? v * factor : null;
  const s = String(v).trim();
  if (!s || s === '-') return null;
  let m = s.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
  if (m) return (+m[1]) * 60 + (+m[2]) + (+(m[3] || 0)) / 60;
  m = s.match(/^-?\d+(?:[.,]\d+)?/);
  if (!m) return null;
  const n = parseFloat(m[0].replace(',', '.'));
  if (!isFinite(n) || n < 0) return null;
  if (/detik|second|\bsec|\bs$/i.test(s)) return n / 60;
  if (/jam|hour|\bhr/i.test(s)) return n * 60;
  if (/menit|minute|\bmin/i.test(s)) return n;
  return n * factor;
}

function wibParts(v) {
  const ts = parseTs(v);
  if (ts === null) return null;
  const d = new Date(dateMode(v) === 'iso' ? ts + WIB_MS : ts);
  return { day: d.toISOString().slice(0, 10), hour: d.getUTCHours() };
}

const newAgg = () => ({ n: 0, ok: 0, sum: 0 });
function addTo(a, min, limit) { a.n++; a.sum += min; if (min <= limit) a.ok++; }
const fin = (a) => ({ n: a.n, ok: a.ok, late: a.n - a.ok, sla: a.n ? r2(a.ok / a.n * 100) : null, avgMin: a.n ? r2(a.sum / a.n) : null });

async function handleGet(context) {
  const { env, request } = context;
  try {
    const q = new URL(request.url).searchParams;
    const channel = ['email', 'whatsapp'].includes(q.get('channel')) ? q.get('channel') : 'email';
    const dateOk = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
    let from = dateOk(q.get('from')) ? q.get('from') : CASN_START;
    if (from < CASN_START) from = CASN_START;
    const to = dateOk(q.get('to')) ? q.get('to') : '9999-12-31';
    const h1 = Math.min(23, Math.max(0, parseInt(q.get('h1'), 10) || 0));
    let h2 = parseInt(q.get('h2'), 10);
    h2 = isNaN(h2) ? 23 : Math.min(23, Math.max(h1, h2));
    const limit = Math.max(0.1, parseFloat(q.get('limit')) || 15);

    const periods = (await env.DB.prepare(
      'SELECT id FROM periods WHERE year > ? OR (year = ? AND month >= ?)'
    ).bind(START_YEAR, START_YEAR, START_MONTH0).all()).results || [];
    const out = { channel, from, to: to === '9999-12-31' ? null : to, h1, h2, limit, periods: periods.length, a: null, b: null, days: [] };
    if (!periods.length) return Response.json(out);

    const cfg = {};
    ((await env.DB.prepare('SELECT key, value FROM column_config').all()).results || []).forEach(r => { cfg[r.key] = r.value; });
    const u = norm(cfg.ticket_response_unit);
    const unit = (u === 'detik' || u === 'second' || u === 'sec') ? 'detik' : (u === 'jam' || u === 'hour') ? 'jam' : 'menit';

    const ids = periods.map(p => p.id);
    const dayMap = new Map(); // day -> { a, bAll, bCasn }
    const dayRec = (d) => { let r = dayMap.get(d); if (!r) { r = { a: newAgg(), bAll: newAgg(), bCasn: newAgg() }; dayMap.set(d, r); } return r; };

    // ---- A. response_gaps (Detail Interaction non-voice), difilter di SQL ----
    const aTot = newAgg();
    const hourExpr = "CAST(strftime('%H', datetime(gap_date, '+7 hours')) AS INTEGER)";
    const dayExpr = "date(datetime(gap_date, '+7 hours'))";
    for (let i = 0; i < ids.length; i += 80) {
      const part = ids.slice(i, i + 80);
      const sql = `SELECT ${dayExpr} AS d, COUNT(*) AS n, SUM(CASE WHEN gap_min <= ? THEN 1 ELSE 0 END) AS ok, SUM(gap_min) AS sum
                   FROM response_gaps
                   WHERE period_id IN (${part.map(() => '?').join(',')}) AND lower(channel) = ? AND gap_date IS NOT NULL AND gap_min IS NOT NULL
                     AND ${dayExpr} >= ? AND ${dayExpr} <= ? AND ${hourExpr} BETWEEN ? AND ?
                   GROUP BY ${dayExpr}`;
      const { results } = await env.DB.prepare(sql).bind(limit, ...part, channel, from, to, h1, h2).all();
      (results || []).forEach(r => {
        const a = dayRec(r.d).a; a.n += Number(r.n) || 0; a.ok += Number(r.ok) || 0; a.sum += Number(r.sum) || 0;
        aTot.n += Number(r.n) || 0; aTot.ok += Number(r.ok) || 0; aTot.sum += Number(r.sum) || 0;
      });
    }
    out.a = fin(aTot);

    // ---- B. ticketing: kolom Response Time di tabel tickets ----
    const rows = [];
    for (let i = 0; i < ids.length; i += 80) {
      const part = ids.slice(i, i + 80);
      const sql = 'SELECT channel, date_start, date_open, customer_category, raw_json FROM tickets WHERE period_id IN (' + part.map(() => '?').join(',') + ') AND lower(COALESCE(channel, \'\')) = ?';
      const { results } = await env.DB.prepare(sql).bind(...part, channel).all();
      (results || []).forEach(r => rows.push(r));
    }
    const keySet = new Set();
    const parsed = [];
    for (const t of rows) {
      const pt = wibParts(t.date_start) || wibParts(t.date_open);
      if (!pt || pt.day < CASN_START || pt.day < from || pt.day > to || pt.hour < h1 || pt.hour > h2) continue;
      let raw = {};
      try { raw = t.raw_json ? JSON.parse(t.raw_json) : {}; } catch (e) { raw = {}; }
      if (keySet.size < 400) Object.keys(raw).forEach(k => keySet.add(k));
      parsed.push({ t, raw, pt });
    }
    const keys = Array.from(keySet);
    const cols = resolveColumns(keys, cfg);
    const rtCol = cols.ticket_response_time;
    const bAll = newAgg(), bCasn = newAgg();
    let noRtAll = 0, noRtCasn = 0, casnRows = 0;
    const samples = [];
    if (rtCol) {
      for (const { t, raw, pt } of parsed) {
        const casn = isCasn(t.customer_category);
        if (casn) casnRows++;
        const min = parseRtMinutes(raw[rtCol], unit);
        if (samples.length < 6 && raw[rtCol] !== null && raw[rtCol] !== undefined && clean(raw[rtCol]) !== '' && !samples.includes(String(raw[rtCol]))) samples.push(String(raw[rtCol]));
        if (min === null) { noRtAll++; if (casn) noRtCasn++; continue; }
        const rec = dayRec(pt.day);
        addTo(bAll, min, limit); addTo(rec.bAll, min, limit);
        if (casn) { addTo(bCasn, min, limit); addTo(rec.bCasn, min, limit); }
      }
    }
    out.b = {
      column: rtCol || null, unit, rows: parsed.length, casnRows, samples,
      all: { ...fin(bAll), noRt: noRtAll }, casn: { ...fin(bCasn), noRt: noRtCasn },
      // kalau kolom tidak ketemu: tampilkan kolom yang namanya mirip supaya bisa diisi di Setting
      hints: rtCol ? [] : keys.filter(k => /respon|resp|sla|durasi|waktu|time/i.test(k)).slice(0, 15)
    };

    out.days = Array.from(dayMap, ([d, r]) => ({ d, a: fin(r.a), bAll: fin(r.bAll), bCasn: fin(r.bCasn) })).sort((x, y) => x.d.localeCompare(y.d));
    return Response.json(out);
  } catch (err) {
    return Response.json({ error: err.message || String(err) }, { status: 500 });
  }
}

const SLA_REV = 1;
export const onRequestGet = (context) => cachedJson(context, () => handleGet(context), SLA_REV);
