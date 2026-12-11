// Password hashing (PBKDF2-SHA256, 100k iterations) using the Web Crypto
// API available natively in the Workers/Pages runtime — no external deps.
function bytesToHex(bytes) {
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
}
function hexToBytes(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
  return bytes;
}

export async function hashPassword(password, saltHex) {
  const salt = saltHex ? hexToBytes(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, keyMaterial, 256
  );
  return { hash: bytesToHex(new Uint8Array(bits)), salt: bytesToHex(salt) };
}

export async function verifyPassword(password, saltHex, expectedHashHex) {
  const { hash } = await hashPassword(password, saltHex);
  // Constant-time-ish compare
  if (hash.length !== expectedHashHex.length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i++) diff |= hash.charCodeAt(i) ^ expectedHashHex.charCodeAt(i);
  return diff === 0;
}

// Token sesi tidak disimpan polos di database, hanya hash SHA-256-nya (prefix "h1:").
// Cookie di browser tetap berisi token asli. SESSION_LEGACY_PLAINTEXT: sesi lama (token polos)
// masih diterima sementara supaya user yang sedang login tidak terlempar; hapus fallback ini
// setelah semua sesi lama kedaluwarsa (maks 12 jam setelah deploy).
export const SESSION_LEGACY_PLAINTEXT = true;
export async function hashSessionToken(token) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(token)));
  return 'h1:' + bytesToHex(new Uint8Array(buf));
}
// Nilai `token` yang mungkin tersimpan untuk cookie ini: [hash, (token polos untuk sesi lama)]
export async function sessionLookupKeys(token) {
  const keys = [await hashSessionToken(token)];
  if (SESSION_LEGACY_PLAINTEXT) keys.push(String(token));
  return keys;
}
