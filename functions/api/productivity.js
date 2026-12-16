// GET /api/productivity?from=YYYY-MM-DD&to=YYYY-MM-DD
// Produktivitas agent harian = jumlah interaksi (baris tiket/interaksi) per nama agent per tanggal.
//  - Nama agent : kolom `created_by_name` di raw_json (override: column_config `productivity_agent`)
//  - Tanggal    : kolom `date_origin_interaction` di raw_json (override: `productivity_date`),
//                 kalau kosong dipakai date_start / date_open. Zona waktu WIB (ISO/UTC digeser +7 jam).
// Tanpa from/to -> bulan terbaru yang ada di database.
// Respons: { bounds, from, to, agentColumn, dateColumn, rows:[{d, agent, channel, n}], noDate, noAgent }
import { cachedJson } from '../_lib/cache.js';
import { parseTs, dateMode } from '../_lib/ticket-fields.js';

const REV = 1;
const WIB_MS = 7 * 3600000;
const AGENT_CAND = ['createdbyname', 'createdby', 'agentname', 'agent', 'namaagent'];
const DATE_CAND = ['dateorigininteraction', 'dateorigin', 'dateorigininteraksi'];
const NO_AGENT = '(tanpa nama)';

const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
const clean = (s) => String(s == null ? '' : s).trim();
const dateOk = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z'));
const pad = (n) => String(n).padStart(2, '0');
const monthIdx = (day) => Number(day.slice(0, 4)) * 12 + (Number(day.slice(5, 7)) - 1);

function dayOf(v) {
  const ts = parseTs(v);
  if (ts === null) return null;
  return new Date(dateMode(v) === 'iso' ? ts + WIB_MS : ts).toISOString().slice(0, 10);
}

async function handleGet(context) {
  const { env, request } = context;
  try {
    const q = new URL(request.url).searchParams;
    const periods = (await env.DB.prepare('SELECT id, year, month FROM periods ORDER BY year, month').all()).results || [];
    if (!periods.length) return Response.json({ bounds: null, from: null, to: null, agentColumn: null, dateColumn: null, rows: [], noDate: 0, noAgent: 0 });

    const first = periods[0], last = periods[periods.length - 1];
    const bounds = {
      min: first.year + '-' + pad(first.month + 1) + '-01',
      max: new Date(Date.UTC(last.year, last.month + 1, 0)).toISOString().slice(0, 10)
    };
    let from = dateOk(q.get('from')) ? q.get('from') : last.year + '-' + pad(last.month + 1) + '-01';
    let to = dateOk(q.get('to')) ? q.get('to') : bounds.max;
    if (from > to) { const x = from; from = to; to = x; }

    // bulan periode yang mungkin memuat tanggal di rentang (dengan toleransi 1 bulan karena beda zona/kolom tanggal)
    const lo = monthIdx(from) - 1, hi = monthIdx(to) + 1;
    const ids = periods.filter(p => { const m = p.year * 12 + p.month; return m >= lo && m <= hi; }).map(p => p.id);

    const cfgRows = (await env.DB.prepare("SELECT key, value FROM column_config WHERE key IN ('productivity_agent', 'productivity_date')").all()).results || [];
    const cfg = {}; cfgRows.forEach(r => { cfg[r.key] = norm(r.value); });
    const agentCand = cfg.productivity_agent ? [cfg.productivity_agent] : AGENT_CAND;
    const dateCand = cfg.productivity_date ? [cfg.productivity_date] : DATE_CAND;

    let agentKey = null, dateKey = null, agentHdr = null, dateHdr = null, noDate = 0, noAgent = 0;
    const agg = new Map(); // 'd\u0001agent\u0001channel' -> n

    for (let i = 0; i < ids.length; i += 80) {
      const part = ids.slice(i, i + 80);
      const { results } = await env.DB.prepare(
        'SELECT channel, date_start, date_open, raw_json FROM tickets WHERE period_id IN (' + part.map(() => '?').join(',') + ')'
      ).bind(...part).all();
      for (const t of (results || [])) {
        let raw = {};
        try { raw = t.raw_json ? JSON.parse(t.raw_json) : {}; } catch (e) { raw = {}; }
        if (agentKey === null || dateKey === null) {
          for (const k of Object.keys(raw)) {
            const nk = norm(k);
            if (agentKey === null && agentCand.indexOf(nk) !== -1) { agentKey = k; agentHdr = k; }
            if (dateKey === null && dateCand.indexOf(nk) !== -1) { dateKey = k; dateHdr = k; }
          }
        }
        let day = dateKey !== null ? dayOf(raw[dateKey]) : null;
        if (!day) day = dayOf(t.date_start) || dayOf(t.date_open);
        if (!day) { noDate++; continue; }
        if (day < from || day > to) continue;
        let agent = agentKey !== null ? clean(raw[agentKey]) : '';
        if (!agent || agent === '-') { agent = NO_AGENT; noAgent++; }
        const channel = clean(t.channel).toLowerCase() || 'lainnya';
        const k = day + '\u0001' + agent + '\u0001' + channel;
        agg.set(k, (agg.get(k) || 0) + 1);
      }
    }

    const rows = Array.from(agg, ([k, n]) => { const [d, agent, channel] = k.split('\u0001'); return { d, agent, channel, n }; })
      .sort((a, b) => a.d.localeCompare(b.d) || a.agent.localeCompare(b.agent));
    return Response.json({ bounds, from, to, agentColumn: agentHdr, dateColumn: dateHdr, rows, noDate, noAgent });
  } catch (err) {
    return Response.json({ error: err.message || String(err) }, { status: 500 });
  }
}

export async function onRequestGet(context) {
  return cachedJson(context, () => handleGet(context), REV);
}
