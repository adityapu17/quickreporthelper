// GET /api/qc-tap?q=<no HP | email>&agent=<nama agent (boleh sebagian)>&months=<3|6|12|0=semua>
// Alat bantu QC "Tapping": cari interaksi (tiket) milik satu customer lalu saring ke agent tertentu, terbaru dulu.
//  - q berisi "@"  -> cocok sebagian pada customer_email
//  - selain itu    -> nomor HP, dibandingkan tanpa spasi/strip/+ dan tanpa awalan 0 / 62
//  - Agent         : kolom Created By Name di raw_json (override column_config `productivity_agent`)
//  - Waktu balasan : response_gaps yang session / ID interaksinya cocok dengan kolom ID di tiket (kalau ada)
// Isi percakapan tidak disimpan di database, jadi yang dikembalikan hanya metadata interaksi.
import { parseTs, dateMode } from '../_lib/ticket-fields.js';
import { ensureGapExtraCols } from '../_lib/gap-cols.js';

const WIB_MS = 7 * 3600000;
const MAX_ROWS = 100;
const AGENT_CAND = ['createdbyname', 'createdby', 'agentname', 'agent', 'namaagent'];
const NAME_CAND = ['customername', 'namacustomer', 'namapelanggan', 'customerfullname', 'customer', 'name'];
const LINK_CAND = ['sessionid', 'idsession', 'idinteraction', 'interactionid', 'idinteraksi'];

const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
const clean = (s) => String(s == null ? '' : s).trim();
const pad = (n) => String(n).padStart(2, '0');
const wibStr = (ms) => { const d = new Date(ms + WIB_MS); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) + ' ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds()); };
function ticketTime(v) { // -> { ms (WIB dianggap UTC), text }
  const ts = parseTs(v);
  if (ts === null) return null;
  const ms = dateMode(v) === 'iso' ? ts + WIB_MS : ts;
  return { ms, text: new Date(ms).toISOString().slice(0, 19).replace('T', ' ') };
}
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

async function handleGet(context) {
  const { env, request } = context;
  try {
    const sp = new URL(request.url).searchParams;
    const q = clean(sp.get('q')).toLowerCase();
    const agentQ = clean(sp.get('agent')).toLowerCase();
    const months = Math.max(0, Math.min(36, parseInt(sp.get('months'), 10) || 0));
    if (!q) return Response.json({ error: 'Isi nomor HP atau email dulu.' }, { status: 400 });

    let cond, bind;
    if (q.indexOf('@') !== -1) {
      cond = 'lower(customer_email) LIKE ?'; bind = ['%' + q.replace(/[%_]/g, '') + '%'];
    } else {
      let digits = q.replace(/\D/g, '');
      digits = digits.replace(/^(62|0)/, '');
      if (digits.length < 6) return Response.json({ error: 'Nomor HP minimal 6 digit (atau isi email).' }, { status: 400 });
      cond = "replace(replace(replace(replace(replace(phone, '-', ''), ' ', ''), '+', ''), '''', ''), '.', '') LIKE ?";
      bind = ['%' + digits];
    }

    const periods = (await env.DB.prepare('SELECT id, year, month FROM periods ORDER BY year DESC, month DESC' + (months ? ' LIMIT ' + months : '')).all()).results || [];
    if (!periods.length) return Response.json({ matches: [], total: 0, agentColumn: null });
    const ids = periods.map(p => p.id);

    const cfgRow = await env.DB.prepare("SELECT value FROM column_config WHERE key = 'productivity_agent'").first();
    const agentCand = cfgRow && cfgRow.value ? [norm(cfgRow.value)] : AGENT_CAND;
    const idCfg = await env.DB.prepare("SELECT value FROM column_config WHERE key = 'ticket_id'").first();
    const idHdr = norm((idCfg && idCfg.value) || 'ticket_id');

    let found = [];
    for (let i = 0; i < ids.length; i += 40) {
      const part = ids.slice(i, i + 40);
      const { results } = await env.DB.prepare(
        'SELECT id, period_id, channel, category, main_category, sub_category_raw, detail_sub_category, date_start, date_open, date_end, phone, customer_email, company, raw_json ' +
        'FROM tickets WHERE period_id IN (' + part.map(() => '?').join(',') + ') AND ' + cond + ' LIMIT 600'
      ).bind(...part, ...bind).all();
      found = found.concat(results || []);
    }

    let agentColumn = null, noAgentCol = false;
    const items = [];
    for (const t of found) {
      let raw = {};
      try { raw = t.raw_json ? JSON.parse(t.raw_json) : {}; } catch (e) { raw = {}; }
      let agent = '', name = '';
      const keys = new Set(); const fields = [];
      for (const k of Object.keys(raw)) {
        const nk = norm(k), v = raw[k];
        if (agentCand.indexOf(nk) !== -1 && !agent) { agent = clean(v); agentColumn = k; }
        if (!name && NAME_CAND.indexOf(nk) !== -1) name = clean(v);
        if ((nk === idHdr || LINK_CAND.indexOf(nk) !== -1) && clean(v)) keys.add(clean(v));
        if (v === null || v === undefined || v === '' || typeof v === 'object') continue;
        let sv = clean(v);
        if (!sv || sv === '-') continue;
        if (ISO_RE.test(sv)) sv = wibStr(Date.parse(sv));
        fields.push([k, sv.slice(0, 300)]);
      }
      if (!agent) noAgentCol = true;
      if (agentQ && agent.toLowerCase().indexOf(agentQ) === -1) continue;
      const ds = ticketTime(t.date_start) || ticketTime(t.date_open);
      items.push({
        rowId: t.id, channel: clean(t.channel).toLowerCase(), agent, customerName: name,
        phone: clean(t.phone).replace(/^['"]+/, ''), email: clean(t.customer_email), company: clean(t.company),
        mainCategory: clean(t.main_category), product: clean(t.sub_category_raw), detail: clean(t.detail_sub_category),
        start: (ticketTime(t.date_start) || {}).text || null, open: (ticketTime(t.date_open) || {}).text || null, end: (ticketTime(t.date_end) || {}).text || null,
        sortMs: ds ? ds.ms : 0, fields, replies: [], _keys: Array.from(keys)
      });
    }
    items.sort((a, b) => b.sortMs - a.sortMs);
    const total = items.length;
    const shown = items.slice(0, MAX_ROWS);

    // waktu pesan masuk / balasan dari response_gaps (kalau session / ID interaksinya cocok)
    const keyMap = new Map();
    shown.forEach(it => it._keys.forEach(k => { if (!keyMap.has(k)) keyMap.set(k, []); keyMap.get(k).push(it); }));
    const allKeys = Array.from(keyMap.keys());
    if (allKeys.length) {
      await ensureGapExtraCols(env);
      const seen = new Set();
      for (let i = 0; i < allKeys.length; i += 40) {
        const part = allKeys.slice(i, i + 40), ph = part.map(() => '?').join(',');
        const { results } = await env.DB.prepare(
          'SELECT rowid AS rid, channel, gap_min, gap_date, in_date, session_id, interaction_id FROM response_gaps WHERE session_id IN (' + ph + ') OR interaction_id IN (' + ph + ')'
        ).bind(...part, ...part).all();
        for (const g of (results || [])) {
          if (seen.has(g.rid)) continue; seen.add(g.rid);
          const tg = keyMap.get(g.session_id) || keyMap.get(g.interaction_id) || [];
          const inMs = g.in_date ? Date.parse(g.in_date) : NaN, outMs = g.gap_date ? Date.parse(g.gap_date) : NaN;
          const rec = { in: isNaN(inMs) ? null : wibStr(inMs), out: isNaN(outMs) ? null : wibStr(outMs), gapMin: g.gap_min == null ? null : Math.round(g.gap_min * 100) / 100 };
          tg.forEach(it => { if (it.replies.length < 30) it.replies.push(rec); });
        }
      }
      shown.forEach(it => it.replies.sort((a, b) => String(a.in || a.out).localeCompare(String(b.in || b.out))));
    }
    shown.forEach(it => { it.linkKeys = it._keys; delete it._keys; delete it.sortMs; });
    return Response.json({ matches: shown, total, scanned: found.length, agentColumn, noAgentCol: !agentColumn, periods: periods.length });
  } catch (err) {
    return Response.json({ error: err.message || String(err) }, { status: 500 });
  }
}

// Sengaja tanpa cache: query berisi nomor HP / email customer, jadi tidak disimpan di cache edge.
export const onRequestGet = (context) => handleGet(context);
