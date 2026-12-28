// Kolom tickets.ticket_no (nomor tiket, untuk anti-duplikat saat "Tambah data"). Tanpa indeks supaya tidak menambah beban tulis.
// Baris lama (sebelum kolom ini ada) tetap bisa dicek lewat raw_json (lihat api/periods/keys.js).
let ensured = null;
export function ensureTicketNo(env) {
  if (!ensured) {
    ensured = (async () => {
      const info = (await env.DB.prepare('PRAGMA table_info(tickets)').all()).results || [];
      if (!info.some(c => c.name === 'ticket_no')) {
        try { await env.DB.prepare('ALTER TABLE tickets ADD COLUMN ticket_no TEXT').run(); }
        catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
      }
    })().catch(e => { ensured = null; throw e; });
  }
  return ensured;
}
