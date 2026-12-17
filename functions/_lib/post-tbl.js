// Tabel detail_posts: jumlah pesan masuk (IN) dari customer per channel per hari, diambil dari file Detail Interaction.
// Dipakai tabel "Daily Traffic Report" (baris Total Post from Customer). Dibuat otomatis saat pertama dibutuhkan,
// jadi tidak perlu migrasi manual di produksi.
let ensured = null;
export function ensurePostTable(env) {
  if (!ensured) {
    ensured = (async () => {
      await env.DB.prepare('CREATE TABLE IF NOT EXISTS detail_posts (period_id INTEGER NOT NULL, channel TEXT, day TEXT, n INTEGER)').run();
      await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_detail_posts_period ON detail_posts(period_id)').run();
    })().catch(e => { ensured = null; throw e; });
  }
  return ensured;
}
