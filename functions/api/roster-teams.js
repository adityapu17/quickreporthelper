// POST   /api/roster-teams        { name } -> tim baru
// DELETE /api/roster-teams?name=X -> hapus tim (hanya kalau kosong dan bukan tim bawaan)
import { ensureRosterEmployees, DEFAULT_TEAMS, EXTRA_COLORS, clean } from '../_lib/roster-emp.js';

export async function onRequestPost({ request, env }) {
  try {
    await ensureRosterEmployees(env.DB);
    const name = clean((await request.json()).name);
    if (!name) return Response.json({ error: 'Nama tim wajib diisi' }, { status: 400 });
    if (name.length > 50) return Response.json({ error: 'Nama tim terlalu panjang (maks 50 karakter)' }, { status: 400 });
    const dup = await env.DB.prepare('SELECT id FROM roster_teams WHERE name = ?').bind(name).first();
    if (dup) return Response.json({ error: 'Tim "' + name + '" sudah ada' }, { status: 409 });
    const agg = await env.DB.prepare('SELECT COUNT(*) AS n, COALESCE(MAX(sort_order), 0) AS mx FROM roster_teams').first();
    const color = EXTRA_COLORS[(agg.n - DEFAULT_TEAMS.length + EXTRA_COLORS.length * 10) % EXTRA_COLORS.length];
    await env.DB.prepare('INSERT INTO roster_teams (name, color, sort_order) VALUES (?, ?, ?)').bind(name, color, agg.mx + 1).run();
    return Response.json({ name, color }, { status: 201 });
  } catch (e) {
    return Response.json({ error: e.message || String(e) }, { status: 500 });
  }
}

export async function onRequestDelete({ request, env }) {
  try {
    await ensureRosterEmployees(env.DB);
    const name = clean(new URL(request.url).searchParams.get('name'));
    if (DEFAULT_TEAMS.some(t => t.name.toLowerCase() === name.toLowerCase())) return Response.json({ error: 'Tim bawaan tidak bisa dihapus' }, { status: 400 });
    const used = await env.DB.prepare('SELECT COUNT(*) AS n FROM roster_employees WHERE team = ?').bind(name).first();
    if (used.n > 0) return Response.json({ error: 'Tim masih punya ' + used.n + ' karyawan, pindahkan dulu' }, { status: 409 });
    await env.DB.prepare('DELETE FROM roster_teams WHERE name = ?').bind(name).run();
    return Response.json({ success: true });
  } catch (e) {
    return Response.json({ error: e.message || String(e) }, { status: 500 });
  }
}
