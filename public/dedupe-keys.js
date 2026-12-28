// Kunci anti-duplikat untuk mode "Tambah data" di Monthly. SALINAN PERSIS ada di public/dedupe-keys.js (dipakai browser):
// kalau salah satu diubah, ubah keduanya (ada pengecekan di tes). Kunci di-hash 53-bit supaya daftar yang dikirim ke browser kecil.
function cyrb53(str, seed) {
  let h1 = 0xdeadbeef ^ (seed || 0), h2 = 0x41c6ce57 ^ (seed || 0);
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
function ticketKey(v) { return String(v == null ? '' : v).trim().toLowerCase(); }
function gapKey(channel, session, iid, inDate, date, gapMin) {
  return cyrb53([String(channel || '').toLowerCase(), session == null ? '' : session, iid == null ? '' : iid, inDate || '', date || '', Number(gapMin).toFixed(3)].join('|'));
}
function voiceKey(event, date, talktimeMin) {
  return cyrb53([String(event || '').toUpperCase(), date || '', Number(talktimeMin).toFixed(3)].join('|'));
}
const QRDedupe = { cyrb53, ticketKey, gapKey, voiceKey };
