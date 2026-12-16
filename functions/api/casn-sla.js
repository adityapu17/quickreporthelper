// GET /api/casn-sla?channel=email|whatsapp|nonvoice&from=YYYY-MM-DD&to=YYYY-MM-DD&h1=0&h2=23&limit=15
//
// SL (Service Level) interaksi = persen balasan (outbound) yang dibalas dalam <= `limit` menit (default 15)
// dibanding total balasan, pada rentang tanggal (WIB) dan rentang jam (WIB, inklusif) tertentu.
// Sumber: Detail Interaction non-voice -> tabel response_gaps (satu baris per pasangan IN -> OUT dalam satu session).
// Tanggal/jam = waktu pesan OUT (balasan dikirim). Berlaku untuk semua interaksi sejak CASN_START
// (data sumbernya tidak memuat kategori customer).
import { cachedJson } from '../_lib/cache.js';

const CASN_START = '2026-11-27';
const START_YEAR = 2026, START_MONTH0 = 10;
const r2 = (n) => (n == null || !isFinite(n)) ? null : Math.round(n * 100) / 100;

const newAgg = () => ({ n: 0, ok: 0, sum: 0 });
function addTo(a, min, limit) { a.n++; a.sum += min; if (min <= limit) a.ok++; }
const fin = (a) => ({ n: a.n, ok: a.ok, late: a.n - a.ok, sla: a.n ? r2(a.ok / a.n * 100) : null, avgMin: a.n ? r2(a.sum / a.n) : null });

async function handleGet(context) {
  const { env, request } = context;
  try {
    const q = new URL(request.url).searchParams;
    const channel = ['email', 'whatsapp', 'nonvoice'].includes(q.get('channel')) ? q.get('channel') : 'email';
    const chans = channel === 'nonvoice' ? ['email', 'whatsapp'] : [channel]; // nonvoice = Email + WhatsApp digabung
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
    const out = { channel, from, to: to === '9999-12-31' ? null : to, h1, h2, limit, periods: periods.length, total: null, days: [] };
    if (!periods.length) return Response.json(out);

    const ids = periods.map(p => p.id);
    const dayMap = new Map(); // day -> agregat
    const dayRec = (d) => { let r = dayMap.get(d); if (!r) { r = newAgg(); dayMap.set(d, r); } return r; };

    // response_gaps (Detail Interaction non-voice), difilter di SQL
    const aTot = newAgg();
    const hourExpr = "CAST(strftime('%H', datetime(gap_date, '+7 hours')) AS INTEGER)";
    const dayExpr = "date(datetime(gap_date, '+7 hours'))";
    for (let i = 0; i < ids.length; i += 80) {
      const part = ids.slice(i, i + 80);
      const sql = `SELECT ${dayExpr} AS d, COUNT(*) AS n, SUM(CASE WHEN gap_min <= ? THEN 1 ELSE 0 END) AS ok, SUM(gap_min) AS sum
                   FROM response_gaps
                   WHERE period_id IN (${part.map(() => '?').join(',')}) AND lower(channel) IN (${chans.map(() => '?').join(',')}) AND gap_date IS NOT NULL AND gap_min IS NOT NULL
                     AND ${dayExpr} >= ? AND ${dayExpr} <= ? AND ${hourExpr} BETWEEN ? AND ?
                   GROUP BY ${dayExpr}`;
      const { results } = await env.DB.prepare(sql).bind(limit, ...part, ...chans, from, to, h1, h2).all();
      (results || []).forEach(r => {
        const a = dayRec(r.d); a.n += Number(r.n) || 0; a.ok += Number(r.ok) || 0; a.sum += Number(r.sum) || 0;
        aTot.n += Number(r.n) || 0; aTot.ok += Number(r.ok) || 0; aTot.sum += Number(r.sum) || 0;
      });
    }
    Object.assign(out, { total: fin(aTot) });

    out.days = Array.from(dayMap, ([d, r]) => ({ d, ...fin(r) })).sort((x, y) => x.d.localeCompare(y.d));
    return Response.json(out);
  } catch (err) {
    return Response.json({ error: err.message || String(err) }, { status: 500 });
  }
}

const SLA_REV = 3;
export const onRequestGet = (context) => cachedJson(context, () => handleGet(context), SLA_REV);
