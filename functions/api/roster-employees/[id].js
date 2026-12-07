// PUT    /api/roster-employees/:id  { name?, team? } -> ubah nama / pindah tim
// DELETE /api/roster-employees/:id
import { ensureRosterEmployees, clean } from '../../_lib/roster-emp.js';

export async function onRequestPut({ request, env, params }) {
  try {
    await ensureRosterEmployees(env.DB);
    const cur = await env.DB.prepare('SELECT id, name, team FROM roster_employees WHERE id = ?').bind(params.id).first();
    if (!cur) return Response.json({ error: 'Karyawan tidak ditemukan' }, { status: 404 });
    const b = await request.json();
    const name = b.name !== undefined ? clean(b.name) : cur.name;
    let team = cur.team;
    if (b.team !== undefined) {
      const t = await env.DB.prepare('SELECT name FROM roster_teams WHERE name = ?').bind(clean(b.team)).first();
      if (!t) return Response.json({ error: 'Tim tidak ditemukan' }, { status: 400 });
      team = t.name;
    }
    if (!name || name.length > 80) return Response.json({ error: 'Nama tidak valid' }, { status: 400 });
    const dup = await env.DB.prepare('SELECT id FROM roster_employees WHERE name = ? AND id <> ?').bind(name, cur.id).first();
    if (dup) return Response.json({ error: 'Nama "' + name + '" sudah ada' }, { status: 409 });
    await env.DB.prepare('UPDATE roster_employees SET name = ?, team = ? WHERE id = ?').bind(name, team, cur.id).run();
    return Response.json({ id: cur.id, name, team });
  } catch (e) {
    return Response.json({ error: e.message || String(e) }, { status: 500 });
  }
}

export async function onRequestDelete({ env, params }) {
  try {
    await ensureRosterEmployees(env.DB);
    await env.DB.prepare('DELETE FROM roster_employees WHERE id = ?').bind(params.id).run();
    return Response.json({ success: true });
  } catch (e) {
    return Response.json({ error: e.message || String(e) }, { status: 500 });
  }
}
