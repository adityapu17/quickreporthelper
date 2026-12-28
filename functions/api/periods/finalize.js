// POST /api/periods/finalize  body: { period_id, row_count }
import { bumpVersion } from '../../_lib/cache.js';

export async function onRequestPost(context) {
  const { request, env } = context;
  try {
    const { period_id, row_count, recount } = await request.json();
    if (!period_id) return Response.json({ error: 'period_id is required' }, { status: 400 });
    let rc = row_count || 0;
    if (recount) { const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM tickets WHERE period_id = ?').bind(period_id).first(); rc = c ? c.n : rc; } // mode Tambah: total = data lama + baru
    await env.DB.prepare("UPDATE periods SET row_count = ?, uploaded_at = datetime('now') WHERE id = ?")
      .bind(rc, period_id).run();
    await bumpVersion(env);
    return Response.json({ ok: true });
  } catch (err) {
    return Response.json({ error: err.message || String(err) }, { status: 500 });
  }
}
