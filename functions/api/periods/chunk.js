// POST /api/periods/chunk  body: { period_id, kind, rows: [...] }
// kind: 'ticket' | 'gap' | 'voice' | 'post' - inserts a batch of rows into the
// matching table (called repeatedly by the client so it can show a %
// progress bar). Internally re-chunks per kind to stay under D1's
// 100-bound-parameter-per-query limit.
const TICKET_COLS = [
  'period_id', 'channel', 'category', 'main_category', 'sub_category_raw',
  'detail_sub_category', 'escalated', 'date_start', 'date_open', 'date_end',
  'phone', 'customer_email', 'customer_category', 'company', 'raw_json', 'ticket_no'
];
import { ensureGapExtraCols } from '../../_lib/gap-cols.js';
import { ensurePostTable } from '../../_lib/post-tbl.js';
import { ensureTicketNo } from '../../_lib/ticket-no.js';
const GAP_COLS = ['period_id', 'channel', 'gap_min', 'gap_date', 'in_date', 'session_id', 'interaction_id'];
const POST_COLS = ['period_id', 'channel', 'day', 'n'];
const VOICE_COLS = ['period_id', 'event', 'talktime_min', 'call_date'];

const CONFIGS = {
  ticket: { table: 'tickets', cols: TICKET_COLS, chunk: 6, toParams: (id, r) => [
    id, r.channel || null, r.category || null, r.mainCategory || null,
    r.subCategoryRaw || null, r.detailSubCategory || null, r.escalated ? 1 : 0,
    r.dateStart || null, r.dateOpen || null, r.dateEnd || null, r.phone || null,
    r.customerEmail || null, r.customerCategory || null, r.company || null,
    JSON.stringify(r.raw || {}), r.ticketNo ? String(r.ticketNo).trim() : null
  ]},
  gap: { table: 'response_gaps', cols: GAP_COLS, chunk: 12, toParams: (id, r) => [ // 7 kolom x 12 baris = 84 parameter (batas D1: 100)
    id, r.channel || null, r.gapMin, r.date || null, r.inDate || null,
    r.session == null ? null : String(r.session), r.iid == null ? null : String(r.iid)
  ]},
  post: { table: 'detail_posts', cols: POST_COLS, chunk: 20, toParams: (id, r) => [
    id, r.channel || null, r.day || null, Number(r.n) || 0
  ]},
  voice: { table: 'voice_records', cols: VOICE_COLS, chunk: 20, toParams: (id, r) => [
    id, r.event || null, r.talktimeMin, r.date || null
  ]}
};

export async function onRequestPost(context) {
  const { request, env } = context;
  try {
    const { period_id, kind, rows, merge } = await request.json();
    const cfg = CONFIGS[kind];
    if (!period_id || !cfg || !Array.isArray(rows)) {
      return Response.json({ error: 'period_id, valid kind, and rows[] are required' }, { status: 400 });
    }
    if (kind === 'gap') await ensureGapExtraCols(env);
    if (kind === 'post') await ensurePostTable(env);
    if (kind === 'ticket') await ensureTicketNo(env);
    if (kind === 'post' && merge) { // mode Tambah data: (channel, day) yang sudah ada hanya dinaikkan kalau jumlah baru lebih besar
      let ins = 0, upd = 0;
      for (const r of rows) {
        const ex = await env.DB.prepare('SELECT n FROM detail_posts WHERE period_id = ? AND channel = ? AND day = ?').bind(period_id, r.channel || null, r.day || null).first();
        if (!ex) { await env.DB.prepare('INSERT INTO detail_posts (period_id, channel, day, n) VALUES (?,?,?,?)').bind(period_id, r.channel || null, r.day || null, Number(r.n) || 0).run(); ins++; }
        else if ((Number(r.n) || 0) > ex.n) { await env.DB.prepare('UPDATE detail_posts SET n = ? WHERE period_id = ? AND channel = ? AND day = ?').bind(Number(r.n) || 0, period_id, r.channel || null, r.day || null).run(); upd++; }
      }
      return Response.json({ ok: true, inserted: ins, updated: upd });
    }
    for (let i = 0; i < rows.length; i += cfg.chunk) {
      const chunk = rows.slice(i, i + cfg.chunk);
      const placeholders = chunk.map(() => '(' + cfg.cols.map(() => '?').join(',') + ')').join(',');
      const sql = `INSERT INTO ${cfg.table} (${cfg.cols.join(',')}) VALUES ${placeholders}`;
      const params = [];
      chunk.forEach(r => params.push(...cfg.toParams(period_id, r)));
      await env.DB.prepare(sql).bind(...params).run();
    }
    // Data tiket berubah: agregat periode ini (ticket_agg, lihat summary/insight.js) harus dibangun ulang.
    if (kind === 'ticket') {
      await env.DB.prepare('DELETE FROM ticket_agg_ver WHERE period_id = ?').bind(period_id).run();
    }
    return Response.json({ ok: true, inserted: rows.length });
  } catch (err) {
    return Response.json({ error: err.message || String(err) }, { status: 500 });
  }
}
