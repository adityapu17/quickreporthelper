// Percakapan Detail Interaction yang disimpan per bulan untuk menu QC > Tapping.
// Hemat kuota D1: 1 baris = 1 session (isi chat dikompres gzip dalam 1 kolom), bukan 1 baris per pesan.
//  - Simpan : 1 tulis per session (+1 indeks). Hanya admin (dijaga middleware untuk non-GET).
//  - Cari   : lookup lewat indeks (ym, contact_key) -> hanya baris yang cocok yang terbaca, tanpa isi chat.
//  - Detail : 1 baris lewat primary key, isi chat baru dibaca saat session diklik.
//  - Daftar bulan: tabel kecil qc_conv_meta (1 baris per bulan).
// GET  ?list=1                  -> { months: [{ym, n, saved_at}] }
// GET  ?ym=2026-12&q=<hp/email> -> { sessions: [...] }
// GET  ?ym=2026-12&id=<session> -> { msgs: [[action, ms, tRaw, text, from, agent, rt]] }
// POST { ym, reset?, sessions?: [...], done? }
let ensured = null;
function ensure(env) {
  if (!ensured) {
    ensured = env.DB.batch([
      env.DB.prepare('CREATE TABLE IF NOT EXISTS qc_conv (ym TEXT NOT NULL, sid TEXT NOT NULL, ck TEXT, ch TEXT, cust TEXT, cname TEXT, ag TEXT, t0 INTEGER, t1 INTEGER, n INTEGER, pv TEXT, msgs TEXT, PRIMARY KEY (ym, sid))'),
      env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_qc_conv_ck ON qc_conv (ym, ck)'),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS qc_conv_meta (ym TEXT PRIMARY KEY, n INTEGER, saved_at TEXT)')
    ]).catch(e => { ensured = null; throw e; });
  }
  return ensured;
}
export function contactKey(v) {
  const s = String(v == null ? '' : v).trim().toLowerCase();
  if (!s) return '';
  if (s.indexOf('@') !== -1) return s;
  const d = s.replace(/\D/g, '').replace(/^(62|0)/, '');
  return d.length >= 6 ? d : '';
}
async function gz(text) {
  const buf = await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  let bin = ''; const u = new Uint8Array(buf);
  for (let i = 0; i < u.length; i += 8192) bin += String.fromCharCode.apply(null, u.subarray(i, i + 8192));
  return btoa(bin);
}
async function gunzip(b64) {
  const bin = atob(b64); const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}
const okYm = s => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s || ''));
const err = (m, status) => Response.json({ error: m }, { status: status || 400 });

export async function onRequestGet(context) {
  const { env, request } = context;
  try {
    await ensure(env);
    const u = new URL(request.url);
    if (u.searchParams.get('list')) {
      const r = await env.DB.prepare('SELECT ym, n, saved_at FROM qc_conv_meta ORDER BY ym DESC LIMIT 36').all();
      return Response.json({ months: r.results || [] });
    }
    const ym = u.searchParams.get('ym'); if (!okYm(ym)) return err('Bulan tidak valid.');
    const id = u.searchParams.get('id');
    if (id) {
      const row = await env.DB.prepare('SELECT msgs FROM qc_conv WHERE ym = ? AND sid = ?').bind(ym, id).first();
      if (!row) return err('Session tidak ditemukan.', 404);
      return Response.json({ msgs: JSON.parse(await gunzip(row.msgs)) });
    }
    const ck = contactKey(u.searchParams.get('q'));
    if (!ck) return err('Isi email atau nomor HP (min 6 digit).');
    const r = await env.DB.prepare('SELECT sid, ch, cust, cname, ag, t0, t1, n, pv FROM qc_conv WHERE ym = ? AND ck = ? ORDER BY t0 DESC LIMIT 200').bind(ym, ck).all();
    return Response.json({ sessions: (r.results || []).map(x => ({ sid: x.sid, ch: x.ch, cust: x.cust, cname: x.cname, ag: JSON.parse(x.ag || '[]'), t0: x.t0, t1: x.t1, n: x.n, pv: x.pv })) });
  } catch (e) { return err(e.message || String(e), 500); }
}

export async function onRequestPost(context) {
  const { env, request } = context;
  try {
    await ensure(env);
    const b = await request.json().catch(() => ({}));
    if (!okYm(b.ym)) return err('Bulan tidak valid.');
    if (b.reset) {
      await env.DB.batch([env.DB.prepare('DELETE FROM qc_conv WHERE ym = ?').bind(b.ym), env.DB.prepare('DELETE FROM qc_conv_meta WHERE ym = ?').bind(b.ym)]);
    }
    const list = Array.isArray(b.sessions) ? b.sessions : [];
    const ins = 'INSERT OR REPLACE INTO qc_conv (ym, sid, ck, ch, cust, cname, ag, t0, t1, n, pv, msgs) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)';
    let saved = 0;
    for (let i = 0; i < list.length; i += 50) {
      const stm = [];
      for (const s of list.slice(i, i + 50)) {
        const m = Array.isArray(s.msgs) ? s.msgs : []; if (!s.sid || !m.length) continue;
        const slim = m.map(x => [x[0], x[1], x[2], String(x[3] || '').slice(0, 6000), x[4], x[5], x[6]]);
        stm.push(env.DB.prepare(ins).bind(b.ym, String(s.sid), contactKey(s.cust), String(s.ch || ''), String(s.cust || ''), String(s.cname || ''), JSON.stringify((s.ag || []).slice(0, 10)),
          m[0][1] || 0, m[m.length - 1][1] || 0, m.length, String(s.pv || '').slice(0, 140), await gz(JSON.stringify(slim))));
      }
      if (stm.length) { await env.DB.batch(stm); saved += stm.length; }
    }
    if (b.done) {
      const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM qc_conv WHERE ym = ?').bind(b.ym).first(); // COUNT lewat indeks, sekali per simpan
      await env.DB.prepare('INSERT INTO qc_conv_meta (ym, n, saved_at) VALUES (?,?,?) ON CONFLICT(ym) DO UPDATE SET n = excluded.n, saved_at = excluded.saved_at').bind(b.ym, c ? c.n : 0, new Date().toISOString()).run();
    }
    return Response.json({ ok: true, saved });
  } catch (e) { return err(e.message || String(e), 500); }
}
