// GET  /api/roster-employees  -> { teams, employees }
// POST /api/roster-employees  { name, team } -> tambah karyawan
import { ensureRosterEmployees, listRosterEmployees, clean } from '../../_lib/roster-emp.js';

export async function onRequestGet({ env }) {
  try {
    await ensureRosterEmployees(env.DB);
    return Response.json(await listRosterEmployees(env.DB));
  } catch (e) {
    return Response.json({ error: e.message || String(e) }, { status: 500 });
  }
}

export async function onRequestPost({ request, env }) {
  try {
    await ensureRosterEmployees(env.DB);
    const b = await request.json();
    const name = clean(b.name), team = clean(b.team);
    if (!name) return Response.json({ error: 'Nama wajib diisi' }, { status: 400 });
    if (name.length > 80) return Response.json({ error: 'Nama terlalu panjang (maks 80 karakter)' }, { status: 400 });
    const t = await env.DB.prepare('SELECT name FROM roster_teams WHERE name = ?').bind(team).first();
    if (!t) return Response.json({ error: 'Tim tidak ditemukan, buat tim dulu' }, { status: 400 });
    const dup = await env.DB.prepare('SELECT id FROM roster_employees WHERE name = ?').bind(name).first();
    if (dup) return Response.json({ error: 'Nama "' + name + '" sudah ada' }, { status: 409 });
    const r = await env.DB.prepare('INSERT INTO roster_employees (name, team) VALUES (?, ?)').bind(name, t.name).run();
    return Response.json({ id: r.meta.last_row_id, name, team: t.name }, { status: 201 });
  } catch (e) {
    return Response.json({ error: e.message || String(e) }, { status: 500 });
  }
}
