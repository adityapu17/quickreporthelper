// Konfigurasi penyedia AI untuk penilaian QC.
// Sumber (urutan): pengaturan di menu Setting > API Key (tabel app_settings), lalu secret env
// NVIDIA_API_KEY / ANTHROPIC_API_KEY. Key TIDAK PERNAH dikirim balik ke browser (hanya 4 karakter terakhir).
export const PROVIDERS = {
  nvidia: { label: 'NVIDIA NIM', model: 'meta/llama-3.3-70b-instruct' },
  anthropic: { label: 'Anthropic', model: 'claude-sonnet-5-5' }
};
let ensured = null;
export function ensureSettings(env) {
  if (!ensured) {
    ensured = env.DB.prepare('CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT)').run()
      .catch(e => { ensured = null; throw e; });
  }
  return ensured;
}
export async function getSetting(env, key) {
  await ensureSettings(env);
  const r = await env.DB.prepare('SELECT value FROM app_settings WHERE key = ?').bind(key).first();
  return r ? r.value : null;
}
export async function setSetting(env, key, value) {
  await ensureSettings(env);
  if (value === null || value === '') await env.DB.prepare('DELETE FROM app_settings WHERE key = ?').bind(key).run();
  else await env.DB.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(key, String(value)).run();
}
// -> { provider, key, model, source: 'setting' | 'env' } atau null
export async function getAiConfig(env) {
  let key = null, provider = null, model = null;
  try { key = await getSetting(env, 'ai_key'); provider = await getSetting(env, 'ai_provider'); model = await getSetting(env, 'ai_model'); } catch (e) { key = null; }
  if (key) {
    if (!PROVIDERS[provider]) provider = /^nvapi-/.test(key) ? 'nvidia' : 'anthropic';
    return { provider, key, model: model || env.QC_MODEL || PROVIDERS[provider].model, source: 'setting' };
  }
  if (env.NVIDIA_API_KEY) return { provider: 'nvidia', key: env.NVIDIA_API_KEY, model: env.QC_MODEL || PROVIDERS.nvidia.model, source: 'env' };
  if (env.ANTHROPIC_API_KEY) return { provider: 'anthropic', key: env.ANTHROPIC_API_KEY, model: env.QC_MODEL || PROVIDERS.anthropic.model, source: 'env' };
  return null;
}
// Panggil model. Lempar Error dengan .status / .code kalau gagal.
export async function callAi(cfg, system, user, maxTokens) {
  const fail = (provider, msg) => { const e = new Error(provider + ': ' + msg); e.code = 'api_error'; e.status = 502; return e; };
  if (cfg.provider === 'nvidia') {
    const res = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.key },
      body: JSON.stringify({ model: cfg.model, temperature: 0.2, max_tokens: maxTokens || 3000, stream: false, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] })
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw fail('NVIDIA API', (out.error && out.error.message) || out.detail || out.title || res.status);
    const msg = ((out.choices || [])[0] || {}).message;
    return { text: String(msg && msg.content || '').replace(/<think>[\s\S]*?<\/think>/g, ''), model: out.model || cfg.model };
  }
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': cfg.key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: cfg.model, max_tokens: maxTokens || 3000, system, messages: [{ role: 'user', content: user }] })
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw fail('Anthropic API', (out.error && out.error.message) || res.status);
  return { text: (out.content || []).filter(c => c.type === 'text').map(c => c.text).join(''), model: out.model || cfg.model };
}
