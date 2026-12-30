// /api/casn-cleanse — tab "Cleansing" di halaman CASN.
//   GET  : scan baris CASN (periode >= Nov 2026) dan kembalikan temuan data yang perlu dibenahi manual.
//   POST : { rowId, field: 'date_start'|'date_open'|'channel'|'company', value } -> perbaiki satu baris.
//          (Date resolved diperbaiki lewat /api/ticketing/resolved yang sudah ada.)
// POST ditolak middleware untuk role "user" (view only), jadi hanya admin yang bisa menyimpan.
import { cachedJson, bumpVersion } from '../_lib/cache.js';
import { parseTs, dateMode, resolveColumns, norm } from '../_lib/ticket-fields.js';

const CASN_START = '2026-11-27';
const START_YEAR = 2026, START_MONTH0 = 10;
const WIB_MS = 7 * 3600000;
const MAX_ROWS = 300; // baris yang dikirim per jenis temuan (jumlah total tetap dihitung penuh)
const clean = (s) => String(s == null ? '' : s).trim();

function normCust(v) {
  return String(v == null ? '' : v).replace(/['‘’‚‛`´"“”]/g, '').replace(/[ ​-‍﻿]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}
function isCasn(v) { const n = normCust(v); return /\bcasn\b/.test(n) && !/\b(non|bukan|bkn|tidak)\b/.test(n); }
function wibDay(v) {
  const ts = parseTs(v); if (ts === null) return null;
  return new Date(dateMode(v) === 'iso' ? ts + WIB_MS : ts).toISOString().slice(0, 10);
}
function rowDay(t) {
  return String(t.channel || '').toLowerCase() === 'manual'
    ? (wibDay(t.date_open) || wibDay(t.date_start)) : (wibDay(t.date_start) || wibDay(t.date_open));
}
const catLabel = (t) => (clean(t.main_category) || '-') + ' - ' + (clean(t.sub_category_raw) || '-') + ' - ' + (clean(t.detail_sub_category) || '-');

const TYPES = ['skip', 'start', 'nodate', 'channel', 'open', 'resolved', 'neg', 'company'];

async function build(context) {
  const { env } = context;
  const periods = (await env.DB.prepare('SELECT id FROM periods WHERE year > ? OR (year = ? AND month >= ?)').bind(START_YEAR, START_YEAR, START_MONTH0).all()).results || [];
  const out = { start: CASN_START, periods: periods.length, scanned: 0, types: {}, generatedAt: Date.now() };
  TYPES.forEach(k => { out.types[k] = { count: 0, rows: [] }; });
  if (!periods.length) return Response.json(out);

  const cfg = {};
  ((await env.DB.prepare('SELECT key, value FROM column_config').all()).results || []).forEach(r => { cfg[r.key] = r.value; });
  const escHeader = clean(cfg.ticketing_escalated || cfg.ticket_is_escalated || 'is_escalated');
  const excludeValue = norm(cfg.ticketing_exclude_unit || 'supervisor');

  const ids = periods.map(p => p.id), rows = [];
  for (let i = 0; i < ids.length; i += 80) {
    const part = ids.slice(i, i + 80);
    const sql = 'SELECT id, channel, main_category, sub_category_raw, detail_sub_category, escalated, date_start, date_open, company, customer_category, raw_json ' +
      'FROM tickets WHERE period_id IN (' + part.map(() => '?').join(',') + ") AND lower(COALESCE(customer_category, '')) LIKE '%casn%'";
    ((await env.DB.prepare(sql).bind(...part).all()).results || []).forEach(r => rows.push(r));
  }

  const parsed = [], skipped = [], keySet = new Set();
  const recon = { like: rows.length, counted: 0, ruleExcluded: 0, noDate: 0, badDate: 0, beforeStart: 0, oddCat: 0, otherPeriods: 0 };
  let defMode = null;
  for (const t of rows) {
    const cat = normCust(t.customer_category);
    if (!isCasn(t.customer_category)) {
      if (/\bcasn\b/.test(cat)) { recon.ruleExcluded++; continue; } // "Non CASN", "Bukan CASN", dst: dikecualikan sesuai aturan
      recon.oddCat++; // mengandung teks "casn" tapi bukan kata utuh (mis. "CASN2024"): tidak terhitung
      let raw0 = {}; try { raw0 = t.raw_json ? JSON.parse(t.raw_json) : {}; } catch (e) { raw0 = {}; }
      if (keySet.size < 400) Object.keys(raw0).forEach(k => keySet.add(k));
      skipped.push({ t, raw: raw0, day: rowDay(t), reason: 'cat', fix: 'customer_category' });
      continue;
    }
    const day = rowDay(t);
    let raw = {};
    try { raw = t.raw_json ? JSON.parse(t.raw_json) : {}; } catch (e) { raw = {}; }
    if (keySet.size < 400) Object.keys(raw).forEach(k => keySet.add(k));
    if (day && day < CASN_START) { recon.beforeStart++; skipped.push({ t, raw, day, reason: 'pre', fix: String(t.channel || '').toLowerCase() === 'manual' ? 'date_open' : 'date_start' }); continue; }
    if (!defMode) { const v = clean(t.date_open) ? t.date_open : clean(t.date_start) ? t.date_start : null; if (v) defMode = dateMode(v); }
    if (!day) {
      const hasAny = clean(t.date_start) || clean(t.date_open);
      if (hasAny) recon.badDate++; else recon.noDate++;
      skipped.push({ t, raw, day: null, reason: hasAny ? 'bad' : 'empty', fix: String(t.channel || '').toLowerCase() === 'manual' ? 'date_open' : 'date_start' });
    } else recon.counted++;
    parsed.push({ t, raw, day });
  }
  out.scanned = parsed.length;
  {
    const oth = await env.DB.prepare("SELECT COUNT(*) AS n FROM tickets WHERE lower(COALESCE(customer_category, '')) LIKE '%casn%' AND period_id NOT IN (SELECT id FROM periods WHERE year > ? OR (year = ? AND month >= ?))").bind(START_YEAR, START_YEAR, START_MONTH0).first();
    recon.otherPeriods = Number(oth && oth.n) || 0;
  }
  out.recon = recon;
  const cols = resolveColumns(Array.from(keySet), cfg);
  const escKey = Array.from(keySet).find(k => norm(k) === norm(escHeader)) || null;

  const add = (type, item) => { const b = out.types[type]; b.count++; b.rows.push(item); };
  const REASON = { cat: 'Customer category mengandung "casn" tapi bukan kata utuh', pre: 'Tanggal sebelum 27 Nov 2026 (di luar periode CASN)', bad: 'Tanggal ada tapi tidak terbaca formatnya', empty: 'Tanggal kosong, tidak terhitung' };
  for (const { t, raw, day, reason, fix } of skipped) {
    const rawOf0 = (k) => (cols[k] ? raw[cols[k]] : null);
    const modeSrc0 = [t.date_open, t.date_start].find(v => clean(v));
    add('skip', {
      rowId: t.id, id: clean(rawOf0('ticket_id')) || String(t.id), channel: clean(t.channel).toLowerCase(), day, company: clean(t.company), cat: catLabel(t),
      status: clean(rawOf0('ticket_status')), startTs: parseTs(t.date_start), openTs: parseTs(t.date_open), resTs: null, cloTs: null, lastTs: null,
      mode: modeSrc0 ? dateMode(modeSrc0) : (defMode || 'iso'), reason, fix, customer: clean(t.customer_category),
      effect: REASON[reason] + (reason === 'bad' ? ' (start: "' + clean(t.date_start) + '", open: "' + clean(t.date_open) + '")' : reason === 'cat' ? ' (isi: "' + clean(t.customer_category) + '")' : '')
    });
  }
  for (const { t, raw, day } of parsed) {
    const ch = clean(t.channel).toLowerCase(), manual = ch === 'manual';
    const rawOf = (k) => (cols[k] ? raw[cols[k]] : null);
    const rawOpen = rawOf('ticket_date_open');
    const openTs = parseTs(rawOpen) ?? parseTs(t.date_open);
    const modeSrc = [rawOpen, t.date_open, t.date_start].find(v => clean(v));
    const resTs = parseTs(rawOf('ticket_date_resolved')), cloTs = parseTs(rawOf('ticket_date_closed')), lastTs = parseTs(rawOf('ticket_date_lastupdate'));
    const status = clean(rawOf('ticket_status'));
    const base = {
      rowId: t.id, id: clean(rawOf('ticket_id')) || String(t.id), channel: ch, day, company: clean(t.company), cat: catLabel(t),
      status, startTs: parseTs(t.date_start), openTs, resTs, cloTs, lastTs, mode: modeSrc ? dateMode(modeSrc) : (defMode || 'iso')
    };
    if (!ch) add('channel', base);
    if (!manual && !clean(t.date_start)) add('start', { ...base, effect: openTs !== null ? 'Dihitung pakai date open' : 'Tidak punya tanggal sama sekali (tidak terhitung di CASN)' });
    if (manual && !clean(t.date_open) && !clean(t.date_start)) add('nodate', base);

    const escVal = escKey ? clean(raw[escKey]).toLowerCase() : '';
    if (!(escVal === 'escalated' || t.escalated === 1)) continue;
    if (cols.ticket_unit && excludeValue && norm(raw[cols.ticket_unit]).includes(excludeValue)) continue;
    if (openTs === null) add('open', base);
    if (!clean(t.company)) add('company', base);
    const st = status.toLowerCase();
    const done = (cols.ticket_status && st) ? (st.includes('closed') || st === 'close' || st.includes('resolve')) : !!(cloTs || resTs);
    if (done) {
      if (resTs === null) add('resolved', { ...base, effect: cloTs !== null ? 'Durasi dihitung pakai date closed' : lastTs !== null ? 'Durasi dihitung pakai date last update' : 'Durasi tidak terhitung' });
      const endTs = resTs ?? cloTs ?? lastTs;
      if (openTs !== null && endTs !== null && endTs < openTs) add('neg', { ...base, effect: 'Date selesai lebih awal dari date open' });
    }
  }
  TYPES.forEach(k => {
    const b = out.types[k];
    b.rows.sort((a, c) => (c.day || '').localeCompare(a.day || '') || c.rowId - a.rowId);
    b.rows = b.rows.slice(0, MAX_ROWS);
  });
  return Response.json(out);
}

const CLEANSE_REV = 2;
export const onRequestGet = (context) => cachedJson(context, async () => {
  try { return await build(context); } catch (err) { return Response.json({ error: err.message || String(err) }, { status: 500 }); }
}, CLEANSE_REV);

function pickKey(raw, override, candidates) {
  const keys = Object.keys(raw);
  if (override) { const hit = keys.find(k => norm(k) === norm(override)); if (hit) return hit; }
  return keys.find(k => candidates.includes(norm(k))) || null;
}

export async function onRequestPost(context) {
  const { request, env } = context;
  try {
    const body = await request.json();
    const rowId = Number(body.rowId), field = String(body.field || '');
    let value = String(body.value == null ? '' : body.value).trim();
    if (!Number.isInteger(rowId) || rowId <= 0) return Response.json({ error: 'rowId tidak valid.' }, { status: 400 });
    if (!['date_start', 'date_open', 'channel', 'company', 'customer_category'].includes(field)) return Response.json({ error: 'Field tidak dikenali.' }, { status: 400 });
    if (!value) return Response.json({ error: 'Nilai tidak boleh kosong.' }, { status: 400 });

    const row = await env.DB.prepare('SELECT id, raw_json FROM tickets WHERE id = ?').bind(rowId).first();
    if (!row) return Response.json({ error: 'Baris tiket tidak ditemukan.' }, { status: 404 });

    if (field === 'channel') {
      value = value.toLowerCase();
      if (!/^[a-z0-9][a-z0-9 _-]{1,29}$/.test(value)) return Response.json({ error: 'Nama channel tidak valid.' }, { status: 400 });
      await env.DB.prepare('UPDATE tickets SET channel = ? WHERE id = ?').bind(value, rowId).run();
    } else if (field === 'customer_category') {
      if (value.length > 100) return Response.json({ error: 'Customer category terlalu panjang.' }, { status: 400 });
      await env.DB.prepare('UPDATE tickets SET customer_category = ? WHERE id = ?').bind(value, rowId).run();
    } else if (field === 'company') {
      if (value.length > 200) return Response.json({ error: 'Nama company terlalu panjang.' }, { status: 400 });
      await env.DB.prepare('UPDATE tickets SET company = ? WHERE id = ?').bind(value, rowId).run();
    } else {
      if (parseTs(value) === null) return Response.json({ error: 'Format tanggal tidak valid.' }, { status: 400 });
      let raw = {};
      try { raw = row.raw_json ? JSON.parse(row.raw_json) : {}; } catch (e) { raw = {}; }
      const cfg = {};
      ((await env.DB.prepare('SELECT key, value FROM column_config').all()).results || []).forEach(r => { cfg[r.key] = r.value; });
      const hdr = field === 'date_start'
        ? pickKey(raw, cfg.ticket_date_start || 'date_start_interaction', ['datestartinteraction', 'datestart'])
        : pickKey(raw, cfg.ticket_date_open, ['dateopen']);
      if (hdr) {
        const path = '$."' + hdr.replace(/["\\]/g, '') + '"';
        await env.DB.prepare('UPDATE tickets SET ' + field + ' = ?, raw_json = json_set(raw_json, ?, ?) WHERE id = ?').bind(value, path, value, rowId).run();
      } else {
        await env.DB.prepare('UPDATE tickets SET ' + field + ' = ? WHERE id = ?').bind(value, rowId).run();
      }
    }
    await bumpVersion(env);
    return Response.json({ ok: true });
  } catch (err) {
    return Response.json({ error: err.message || String(err) }, { status: 500 });
  }
}
