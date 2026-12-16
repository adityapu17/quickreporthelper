// Kolom tambahan response_gaps (waktu pesan masuk, session, ID interaksi) untuk daftar balasan terlambat.
// Tabel di produksi dibuat sebelum kolom ini ada, jadi ditambahkan sekali secara otomatis (ALTER TABLE) saat
// pertama dibutuhkan. Hasil dicek disimpan di memori worker supaya PRAGMA tidak diulang tiap request.
const EXTRA = ['in_date', 'session_id', 'interaction_id'];
let ensured = null;
export function ensureGapExtraCols(env) {
  if (!ensured) {
    ensured = (async () => {
      const info = (await env.DB.prepare('PRAGMA table_info(response_gaps)').all()).results || [];
      const have = new Set(info.map(c => c.name));
      for (const c of EXTRA) if (!have.has(c)) await env.DB.prepare('ALTER TABLE response_gaps ADD COLUMN ' + c + ' TEXT').run();
    })().catch(e => { ensured = null; throw e; });
  }
  return ensured;
}
