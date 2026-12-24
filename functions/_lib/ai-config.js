// Konfigurasi penyedia AI untuk penilaian QC.
// Sumber (urutan): pengaturan di menu Setting > API Key (tabel app_settings), lalu secret env
// NVIDIA_API_KEY / ANTHROPIC_API_KEY. Key TIDAK PERNAH dikirim balik ke browser (hanya 4 karakter terakhir).
export const PROVIDERS = {
  nvidia: { label: 'NVIDIA NIM', model: 'deepseek-ai/deepseek-v4.1-flash' },
  anthropic: { label: 'Anthropic', model: 'claude-sonnet-5-5' }
};
// Model cadangan NVIDIA: dicoba berurutan kalau model yang dipilih sudah dihentikan / tidak ada (katalog NIM sering berganti).
export const NVIDIA_FALLBACKS = ['deepseek-ai/deepseek-v4.1-flash', 'nvidia/nemotron-3-ultra-550b-a55b', 'nvidia/nemotron-3.5-lightning-30b-a3b'];
const MODEL_GONE = /end of life|no longer available|not found|does not exist|unknown model|deprecated|not supported|404/i;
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
    const models = [cfg.model].concat(NVIDIA_FALLBACKS.filter(m => m !== cfg.model));
    let lastErr = null; const tried = [];
    for (const model of models) {
      const res = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.key },
        body: JSON.stringify({ model, temperature: 0.2, max_tokens: Math.max(maxTokens || 3000, 4096), stream: false, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] })
      });
      const out = await res.json().catch(() => ({}));
      if (res.ok) {
        const msg = ((out.choices || [])[0] || {}).message;
        const text = String(msg && msg.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
        if (text) return { text, model: out.model || model };
        const ch = (out.choices || [])[0] || {};
        tried.push(model + ': jawaban kosong' + (ch.finish_reason ? ' (finish_reason=' + ch.finish_reason + (msg && msg.reasoning_content ? ', model sempat "berpikir" tapi kehabisan token' : '') + ')' : ''));
        lastErr = fail('NVIDIA API', tried.join(' | '));
        continue;
      }
      const msg = (out.error && out.error.message) || out.detail || out.title || res.status;
      tried.push(model + ': ' + String(msg).slice(0, 160));
      lastErr = fail('NVIDIA API', tried.join(' | '));
      if (!(res.status === 404 || MODEL_GONE.test(String(msg)))) throw lastErr; // masalah lain (key salah, rate limit): jangan ganti model
    }
    throw lastErr;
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
