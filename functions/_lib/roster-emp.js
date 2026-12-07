// Master data karyawan rostering: tim + nama. Tabel dibuat otomatis saat pertama kali dipakai
// (CREATE TABLE IF NOT EXISTS) supaya tidak perlu migrasi manual di D1.
export const DEFAULT_TEAMS = [
  { name: 'Supervisor', color: '#e8f5e9' },
  { name: 'Engineer on Site (EOS)', color: '#fff3e0' },
  { name: 'Helpdesk', color: '#e3f2fd' },
];
export const EXTRA_COLORS = ['#f3e5f5', '#e0f7fa', '#fce4ec', '#f1f8e9', '#fffde7', '#ede7f6', '#efebe9', '#e8eaf6'];

const SEED = {
  'Supervisor': ['Kelana Fransiscus Sianipar', 'Deki Ahmad Fauzi', 'Dien Darul Dienurillah'],
  'Engineer on Site (EOS)': ['Gusti Frans Gunawan', 'Hasudungan Silaban', 'Ade Bahtiar Soleh', 'Rizki Muhammad', 'Aji Fikrian Akbar'],
  'Helpdesk': ['Yohanes Harryanto', 'Agus Rudiansyah', 'Ahmad Ridwan', 'Pendi Suhendi', 'M. Ilham Saputra', 'Aditya Putra Patria', 'Muhammad Panji Dwi Nugroho'],
};

export async function ensureRosterEmployees(db) {
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS roster_teams (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE, color TEXT, sort_order INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime(\'now\')))'),
    db.prepare('CREATE TABLE IF NOT EXISTS roster_employees (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE, team TEXT NOT NULL, created_at TEXT DEFAULT (datetime(\'now\')))'),
  ]);
  // isi awal (sekali saja) dari daftar nama yang dulu hardcoded di halaman
  const flag = await db.prepare("SELECT value FROM column_config WHERE key = 'roster_employees_seeded'").first().catch(() => null);
  if (flag) return;
  const stmts = [];
  DEFAULT_TEAMS.forEach((t, i) => stmts.push(db.prepare('INSERT OR IGNORE INTO roster_teams (name, color, sort_order) VALUES (?, ?, ?)').bind(t.name, t.color, i + 1)));
  Object.keys(SEED).forEach(team => SEED[team].forEach(n => stmts.push(db.prepare('INSERT OR IGNORE INTO roster_employees (name, team) VALUES (?, ?)').bind(n, team))));
  stmts.push(db.prepare("INSERT OR REPLACE INTO column_config (key, value) VALUES ('roster_employees_seeded', '1')"));
  await db.batch(stmts);
}

export async function listRosterEmployees(db) {
  const teams = (await db.prepare('SELECT id, name, color, sort_order FROM roster_teams ORDER BY sort_order, id').all()).results || [];
  const employees = (await db.prepare('SELECT id, name, team FROM roster_employees ORDER BY name COLLATE NOCASE').all()).results || [];
  return { teams, employees };
}

export const clean = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
