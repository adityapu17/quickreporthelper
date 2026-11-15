// GET /api/summary/insight?year=2026|all&month=all|0..11&produk=all|emeterai|perisai|shield&channel=all|<Source Name>|__none__
// Agregasi dari tabel `tickets` (Report Ticket yang tersimpan di DB), lewat tabel
// cache `ticket_agg` (satu GROUP BY per periode, dibangun ulang hanya kalau periodenya berubah):
//   kategori = detail_sub_category, jenis = main_category (Informasi/Keluhan/Permintaan),
//   customer category = customer_category (kolom ticket_customer_category),
//   produk = sub_category_raw, company = company, interaksi = jumlah baris tiket.
// Hasil berupa pohon siap tampil (maks 10 per level, sisanya diringkas di `more`).
import { cachedJson } from '../../_lib/cache.js';

const PRODUK_MATCH = { emeterai: 'emeterai', perisai: 'perisai', shield: 'perurishield' };
const NO_SRC = '__none__'; // nilai filter untuk tiket tanpa Source Name
const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
const clean = (s) => String(s == null ? '' : s).trim();

function productLabel(raw) {
  const n = norm(raw);
  if (n.includes('emeterai')) return 'E-Meterai';
  if (n.includes('perisai')) return 'Perisai';
  if (n.includes('perurishield')) return 'Peruri Shield';
  return clean(raw) || '(Tanpa produk)';
}
function typeLabel(raw) {
  const n = norm(raw);
  if (n.includes('informasi')) return 'Informasi';
  if (n.includes('keluhan')) return 'Keluhan';
  if (n.includes('permintaan')) return 'Permintaan';
  return clean(raw) || 'Lainnya';
}

// levels: urutan field, mis. ['cat', 'company']. Mengembalikan { nodes, more }.
function build(rows, levels, limit) {
  const [lv, ...rest] = levels;
  const groups = new Map();
  for (const r of rows) {
    const key = String(r[lv]).toLowerCase();
    let g = groups.get(key);
    if (!g) { g = { name: r[lv], count: 0, rows: [] }; groups.set(key, g); }
    g.count += r.n;
    g.rows.push(r);
  }
  const sorted = Array.from(groups.values()).sort((a, b) => b.count - a.count || String(a.name).localeCompare(String(b.name)));
  const top = sorted.slice(0, limit);
  const rem = sorted.slice(limit);
  return {
    nodes: top.map(g => {
      const node = { name: g.name, count: g.count };
      if (rest.length) node.children = build(g.rows, rest, 10);
      return node;
    }),
    more: rem.length ? { distinct: rem.length, count: rem.reduce((n, g) => n + g.count, 0) } : null
  };
}

// Header Source Name di raw_json: override dari Konfigurasi Kolom (ticket_source_name), default 'source_name'.
function findSrcHeader(rawJson, cfgName) {
  let keys = [];
  try { keys = Object.keys(JSON.parse(rawJson) || {}); } catch (e) { return null; }
  const want = norm(cfgName);
  return keys.find(k => norm(k) === want) || keys.find(k => norm(k) === 'sourcename') || null;
}

// Bangun ulang agregat periode yang belum punya penanda versi atau versinya beda.
// Versi = row_count|uploaded_at|header source; chunk.js juga menghapus penanda tiap batch tiket masuk.
async function ensureAgg(db) {
  // Migrasi otomatis: kolom `src` (Source Name) ditambahkan belakangan ke ticket_agg.
  try { await db.prepare('SELECT src FROM ticket_agg LIMIT 1').first(); }
  catch (e) {
    await db.batch([db.prepare('ALTER TABLE ticket_agg ADD COLUMN src TEXT'), db.prepare('DELETE FROM ticket_agg_ver')]);
  }
  const cfg = await db.prepare("SELECT value FROM column_config WHERE key = 'ticket_source_name'").first();
  const cfgName = clean(cfg && cfg.value) || 'source_name';
  const ps = (await db.prepare('SELECT id, row_count, uploaded_at FROM periods').all()).results || [];
  const vs = (await db.prepare('SELECT period_id, ver FROM ticket_agg_ver').all()).results || [];
  const have = new Map(vs.map(v => [v.period_id, v.ver]));
  for (const p of ps) {
    const ver = p.row_count + '|' + p.uploaded_at + '|' + cfgName;
    if (have.get(p.id) === ver) continue;
    const sample = await db.prepare('SELECT raw_json FROM tickets WHERE period_id = ? AND raw_json IS NOT NULL LIMIT 1').bind(p.id).first();
    const header = sample ? findSrcHeader(sample.raw_json, cfgName) : null;
    const srcExpr = header ? "COALESCE(TRIM(CAST(json_extract(raw_json, ?) AS TEXT)), '')" : "''";
    const insBinds = header ? ['$."' + header.replace(/["\\]/g, '') + '"', p.id] : [p.id];
    await db.batch([
      db.prepare('DELETE FROM ticket_agg WHERE period_id = ?').bind(p.id),
      // GROUP BY 2..7 = sub, type, cat, company, custcat, src (period_id konstan karena WHERE)
      db.prepare('INSERT INTO ticket_agg (period_id, sub, type, cat, company, custcat, src, n) SELECT period_id, sub_category_raw, main_category, detail_sub_category, company, customer_category, ' + srcExpr + ', COUNT(*) FROM tickets WHERE period_id = ? GROUP BY 2, 3, 4, 5, 6, 7').bind(...insBinds),
      db.prepare('INSERT OR REPLACE INTO ticket_agg_ver (period_id, ver) VALUES (?, ?)').bind(p.id, ver)
    ]);
  }
}

async function handleGet(context) {
  const { request, env } = context;
  try {
    const url = new URL(request.url);
    const year = url.searchParams.get('year') || 'all';
    const month = url.searchParams.get('month') || 'all';
    const produk = url.searchParams.get('produk') || 'all';
    const channel = url.searchParams.get('channel') || 'all'; // 'all' | NO_SRC | nilai Source Name
    if (produk !== 'all' && !PRODUK_MATCH[produk]) return Response.json({ error: 'produk tidak valid' }, { status: 400 });

    await ensureAgg(env.DB);

    const where = [], binds = [];
    if (year !== 'all') { const y = Number(year); if (!Number.isInteger(y)) return Response.json({ error: 'year tidak valid' }, { status: 400 }); where.push('p.year = ?'); binds.push(y); }
    if (month !== 'all') { const m = Number(month); if (!Number.isInteger(m) || m < 0 || m > 11) return Response.json({ error: 'month tidak valid' }, { status: 400 }); where.push('p.month = ?'); binds.push(m); }
    if (produk !== 'all') {
      where.push("replace(replace(replace(lower(COALESCE(a.sub,'')),'-',''),' ',''),'_','') LIKE ?");
      binds.push('%' + PRODUK_MATCH[produk] + '%');
    }
    // Daftar Channel (Source Name) yang tersedia untuk tahun/bulan/produk terpilih, dihitung sebelum filter channel.
    const srcSql = "SELECT MIN(COALESCE(a.src, '')) AS src, SUM(a.n) AS n FROM ticket_agg a JOIN periods p ON p.id = a.period_id" +
                   (where.length ? ' WHERE ' + where.join(' AND ') : '') + " GROUP BY lower(COALESCE(a.src, '')) ORDER BY n DESC";
    const srcRes = (await env.DB.prepare(srcSql).bind(...binds).all()).results || [];
    const sources = srcRes.map(r => ({ value: clean(r.src) || NO_SRC, label: clean(r.src) || '(Tanpa source)', n: Number(r.n) || 0 }));

    if (channel !== 'all') {
      if (channel === NO_SRC) where.push("COALESCE(a.src, '') = ''");
      else { where.push("lower(COALESCE(a.src, '')) = lower(?)"); binds.push(channel); }
    }
    const sql = 'SELECT a.sub AS sub, a.type AS type, a.cat AS cat, a.company AS company, a.custcat AS custcat, SUM(a.n) AS n ' +
                'FROM ticket_agg a JOIN periods p ON p.id = a.period_id' + (where.length ? ' WHERE ' + where.join(' AND ') : '') +
                ' GROUP BY a.sub, a.type, a.cat, a.company, a.custcat';
    const { results } = await env.DB.prepare(sql).bind(...binds).all();

    const rows = (results || []).map(r => ({
      product: productLabel(r.sub), type: typeLabel(r.type),
      cat: clean(r.cat) || '(Tanpa kategori)', company: clean(r.company) || '(Tanpa company)',
      custcat: clean(r.custcat) || '(Tanpa customer category)', n: Number(r.n) || 0
    }));
    const total = rows.reduce((n, r) => n + r.n, 0);

    let availableMonths = [];
    if (year !== 'all') {
      const mr = await env.DB.prepare('SELECT DISTINCT month FROM periods WHERE year = ? ORDER BY month').bind(Number(year)).all();
      availableMonths = (mr.results || []).map(x => Number(x.month));
    }

    return Response.json({
      total, filters: { year, month, produk, channel }, availableMonths, sources,
      views: {
        cat: build(rows, ['cat', 'company'], 10),
        comp: build(rows, ['company', 'cat'], 10),
        type: build(rows, ['type', 'cat', 'company'], 10),
        custCat: build(rows, ['custcat', 'company', 'cat'], 10),
        treeCat: build(rows, ['product', 'cat', 'company'], 8),
        treeComp: build(rows, ['product', 'company', 'cat'], 8)
      }
    });
  } catch (err) {
    return Response.json({ error: err.message || String(err) }, { status: 500 });
  }
}

export const onRequestGet = (context) => cachedJson(context, () => handleGet(context));
