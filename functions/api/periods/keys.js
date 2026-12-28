// GET /api/periods/keys?period_id=1&kind=ticket|gap|voice|post&after=0&limit=3000&header=ticket_id
// Daftar kunci data yang SUDAH ada di periode (untuk mode "Tambah data" di Monthly), per halaman supaya CPU Worker kecil.
// Hanya membaca (tidak menulis). ticket: nomor tiket; gap/voice: hash kunci; post: baris (channel, day, n).
import { ensureGapExtraCols } from '../../_lib/gap-cols.js';
import { ensurePostTable } from '../../_lib/post-tbl.js';
import { ensureTicketNo } from '../../_lib/ticket-no.js';
import { ticketKey, gapKey, voiceKey } from '../../_lib/dedupe.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  try {
    const u = new URL(request.url);
    const pid = Number(u.searchParams.get('period_id'));
    const kind = u.searchParams.get('kind');
    const after = Number(u.searchParams.get('after')) || 0;
    const limit = Math.min(5000, Math.max(100, Number(u.searchParams.get('limit')) || 3000));
    if (!pid) return Response.json({ error: 'period_id wajib' }, { status: 400 });
    if (kind === 'ticket') {
      await ensureTicketNo(env);
      const header = String(u.searchParams.get('header') || '').replace(/["\\]/g, '');
      const path = '$."' + header + '"';
      const { results } = await env.DB.prepare(
        'SELECT id, COALESCE(ticket_no, json_extract(raw_json, ?)) AS no FROM tickets WHERE period_id = ? AND id > ? ORDER BY id LIMIT ?'
      ).bind(path, pid, after, limit).all();
      const rows = results || [];
      return Response.json({ keys: rows.map(r => ticketKey(r.no)).filter(Boolean), last: rows.length ? rows[rows.length - 1].id : after, done: rows.length < limit, scanned: rows.length });
    }
    if (kind === 'gap') {
      await ensureGapExtraCols(env);
      const { results } = await env.DB.prepare(
        'SELECT id, channel, gap_min, gap_date, in_date, session_id, interaction_id FROM response_gaps WHERE period_id = ? AND id > ? ORDER BY id LIMIT ?'
      ).bind(pid, after, limit).all();
      const rows = results || [];
      return Response.json({ keys: rows.map(r => gapKey(r.channel, r.session_id, r.interaction_id, r.in_date, r.gap_date, r.gap_min)), last: rows.length ? rows[rows.length - 1].id : after, done: rows.length < limit, scanned: rows.length });
    }
    if (kind === 'voice') {
      const { results } = await env.DB.prepare(
        'SELECT id, event, talktime_min, call_date FROM voice_records WHERE period_id = ? AND id > ? ORDER BY id LIMIT ?'
      ).bind(pid, after, limit).all();
      const rows = results || [];
      return Response.json({ keys: rows.map(r => voiceKey(r.event, r.call_date, r.talktime_min)), last: rows.length ? rows[rows.length - 1].id : after, done: rows.length < limit, scanned: rows.length });
    }
    if (kind === 'post') {
      await ensurePostTable(env);
      const { results } = await env.DB.prepare('SELECT channel, day, n FROM detail_posts WHERE period_id = ?').bind(pid).all();
      return Response.json({ rows: results || [], done: true });
    }
    return Response.json({ error: 'kind tidak valid' }, { status: 400 });
  } catch (err) {
    return Response.json({ error: err.message || String(err) }, { status: 500 });
  }
}
