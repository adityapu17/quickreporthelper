// Konfigurasi penyedia AI untuk penilaian QC.
// Sumber (urutan): pengaturan di menu Setting > API Key (tabel app_settings), lalu secret env
// NVIDIA_API_KEY / ANTHROPIC_API_KEY. Key TIDAK PERNAH dikirim balik ke browser (hanya 4 karakter terakhir).
export const PROVIDERS = {
  nvidia: { label: 'NVIDIA NIM', model: 'openai/gpt-oss-120b' },
  openrouter: { label: 'OpenRouter', model: 'openrouter/free' },
  google: { label: 'Google AI Studio (Gemini)', model: 'gemini-flash-latest' },
  anthropic: { label: 'Anthropic', model: 'claude-sonnet-5-5' }
};
// Model cadangan NVIDIA: dicoba berurutan kalau model yang dipilih sudah dihentikan / tidak ada (katalog NIM sering berganti).
export const OPENROUTER_FALLBACKS = [];
const NVIDIA_FALLBACKS = ['openai/gpt-oss-20b', 'nvidia/nemotron-3-ultra-550b-a55b', 'nvidia/nemotron-3.5-lightning-30b-a3b'];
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
    if (!PROVIDERS[provider]) provider = /^nvapi-/.test(key) ? 'nvidia' : /^sk-or-/.test(key) ? 'openrouter' : /^AIza/.test(key) ? 'google' : 'anthropic';
    return { provider, key, model: model || env.QC_MODEL || PROVIDERS[provider].model, source: 'setting' };
  }
  if (env.NVIDIA_API_KEY) return { provider: 'nvidia', key: env.NVIDIA_API_KEY, model: env.QC_MODEL || PROVIDERS.nvidia.model, source: 'env' };
  if (env.OPENROUTER_API_KEY) return { provider: 'openrouter', key: env.OPENROUTER_API_KEY, model: env.QC_MODEL || PROVIDERS.openrouter.model, source: 'env' };
  if (env.GEMINI_API_KEY) return { provider: 'google', key: env.GEMINI_API_KEY, model: env.QC_MODEL || PROVIDERS.google.model, source: 'env' };
  if (env.ANTHROPIC_API_KEY) return { provider: 'anthropic', key: env.ANTHROPIC_API_KEY, model: env.QC_MODEL || PROVIDERS.anthropic.model, source: 'env' };
  return null;
}
// Panggil model. Lempar Error dengan .status / .code kalau gagal.
export async function callAi(cfg, system, user, maxTokens) {
  const fail = (provider, msg) => { const e = new Error(provider + ': ' + msg); e.code = 'api_error'; e.status = 502; return e; };
  if (cfg.provider === 'google') {
    const G = 'https://generativelanguage.googleapis.com/v1beta';
    const tried = []; const seen = new Set(); let lastErr = null;
    const attempt = async (model) => {
      seen.add(model);
      const ac = new AbortController(); const to = setTimeout(() => ac.abort(), 40000);
      let res, out;
      try {
        res = await fetch(G + '/models/' + encodeURIComponent(model.replace(/^models\//, '')) + ':generateContent', {
          method: 'POST', signal: ac.signal,
          headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.key },
          body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig: { temperature: 0.2, maxOutputTokens: Math.max(maxTokens || 3000, 8192) } })
        });
        out = await res.json().catch(() => ({}));
      } catch (e) {
        tried.push(model + ': ' + (e && e.name === 'AbortError' ? 'timeout (>40 detik)' : 'gagal terhubung'));
        lastErr = fail('Google API', tried.join(' | ')); return null;
      } finally { clearTimeout(to); }
      if (res.ok) {
        const c = (out.candidates || [])[0] || {};
        const text = ((c.content && c.content.parts) || []).filter(p => !p.thought).map(p => p.text || '').join('').trim();
        if (text) { const um = out.usageMetadata || {}; return { text, model, usage: { req: 1, in: um.promptTokenCount || 0, out: (um.candidatesTokenCount || 0) + (um.thoughtsTokenCount || 0) } }; }
        tried.push(model + ': jawaban kosong' + (c.finishReason ? ' (' + c.finishReason + ')' : (out.promptFeedback && out.promptFeedback.blockReason ? ' (diblokir: ' + out.promptFeedback.blockReason + ')' : '')));
        lastErr = fail('Google API', tried.join(' | ')); return null;
      }
      const msg = (out.error && out.error.message) || res.status;
      tried.push(model + ': ' + res.status + ' ' + String(msg).slice(0, 140));
      lastErr = fail('Google API', tried.join(' | '));
      if (res.status === 400 && /api key|API_KEY/i.test(String(msg)) || res.status === 401 || res.status === 403) throw lastErr;
      return null;
    };
    for (const model of [cfg.model, 'gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.5-flash-lite']) {
      if (seen.has(model)) continue;
      const r = await attempt(model); if (r) return r;
    }
    try {
      const lr = await fetch(G + '/models?pageSize=200', { headers: { 'x-goog-api-key': cfg.key } });
      const ms = ((await lr.json().catch(() => ({}))).models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent'));
      const ids = ms.map(m => String(m.name).replace(/^models\//, '')).filter(id => /^gemini/.test(id) && !/embed|image|tts|live|audio|vision|robotics|computer|thinking-exp|exp/.test(id) && !seen.has(id));
      ids.sort((a, b) => (/flash/.test(b) ? 1 : 0) - (/flash/.test(a) ? 1 : 0));
      for (const model of ids.slice(0, 6)) { const r = await attempt(model); if (r) return r; }
    } catch (e) { if (e && e.code === 'api_error') throw e; }
    throw lastErr || fail('Google API', 'tidak ada model yang bisa dipakai');
  }
  if (cfg.provider === 'nvidia' || cfg.provider === 'openrouter') {
    const OR = cfg.provider === 'openrouter';
    const BASE = OR ? 'https://openrouter.ai/api/v1' : 'https://integrate.api.nvidia.com/v1';
    const LABEL = OR ? 'OpenRouter API' : 'NVIDIA API';
    const tried = []; const seen = new Set(); let lastErr = null;
    const attempt = async (model) => {
      seen.add(model);
      const ac = new AbortController(); const to = setTimeout(() => ac.abort(), 40000);
      let res, out;
      try {
        res = await fetch(BASE + '/chat/completions', {
          method: 'POST', signal: ac.signal,
          headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.key, 'x-title': 'Intan QC' },
          body: JSON.stringify({ model, temperature: 0.2, max_tokens: Math.max(maxTokens || 3000, 4096), stream: false, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] })
        });
        out = await res.json().catch(() => ({}));
      } catch (e) {
        tried.push(model + ': ' + (e && e.name === 'AbortError' ? 'timeout (>40 detik)' : 'gagal terhubung'));
        lastErr = fail(LABEL, tried.join(' | '));
        return null;
      } finally { clearTimeout(to); }
      if (res.ok) {
        const ch = (out.choices || [])[0] || {}; const msg = ch.message;
        const text = String(msg && msg.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
        if (text) return { text, model: out.model || model, usage: { req: 1, in: (out.usage || {}).prompt_tokens || 0, out: (out.usage || {}).completion_tokens || 0 } };
        tried.push(model + ': jawaban kosong' + (ch.finish_reason ? ' (finish_reason=' + ch.finish_reason + (msg && msg.reasoning_content ? ', model sempat "berpikir" tapi kehabisan token' : '') + ')' : ''));
        lastErr = fail(LABEL, tried.join(' | '));
        return null;
      }
      const msg = (out.error && out.error.message) || out.detail || out.title || res.status;
      tried.push(model + ': ' + res.status + ' ' + String(msg).slice(0, 140));
      lastErr = fail(LABEL, tried.join(' | '));
      // key salah / rate limit / akses ditolak: jangan ganti model
      if (res.status === 401 || res.status === 403 || (res.status === 429 && !OR)) throw lastErr; // OpenRouter: limit per model gratis, coba model lain
      return null; // 404/410/5xx/524/dll: model bermasalah, lanjut ke berikutnya
    };
    for (const model of [cfg.model].concat(OR ? OPENROUTER_FALLBACKS : NVIDIA_FALLBACKS)) {
      if (seen.has(model)) continue;
      const r = await attempt(model); if (r) return r;
    }
    // Semua model bawaan gagal: ambil daftar model yang SEDANG tersedia dari NVIDIA dan coba beberapa.
    try {
      const lr = await fetch(BASE + '/models', { headers: { authorization: 'Bearer ' + cfg.key } });
      const ids = ((await lr.json().catch(() => ({}))).data || []).map(m => m.id).filter(Boolean);
      const bad = /embed|guard|reward|rerank|safety|clip|parse|retriev|cosmos|riva|image|video|ocr|calib|vl\b|-vl|vision|nv-|bge|arctic|nemoretriever|translate|asr|tts|detect|code-?llama|starcoder|gliner|pii/i;
      const rank = id => { const t = [/gpt-oss/, /glm/, /minimax/, /nemotron.*(super|ultra|lightning)/, /deepseek/, /qwen/, /llama/, /mistral/, /laguna/]; const i = t.findIndex(r => r.test(id)); return i < 0 ? 99 : i; };
      const cands = ids.filter(id => !seen.has(id) && !bad.test(id) && (!OR || /:free$/.test(id))).sort((a, b) => rank(a) - rank(b)).slice(0, OR ? 10 : 5);
      for (const model of cands) { const r = await attempt(model); if (r) return r; }
    } catch (e) { if (e && e.code === 'api_error') throw e; }
    throw lastErr || fail(LABEL, 'tidak ada model yang bisa dipakai');
  }
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': cfg.key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: cfg.model, max_tokens: maxTokens || 3000, system, messages: [{ role: 'user', content: user }] })
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw fail('Anthropic API', (out.error && out.error.message) || res.status);
  return { text: (out.content || []).filter(c => c.type === 'text').map(c => c.text).join(''), model: out.model || cfg.model, usage: { req: 1, in: (out.usage || {}).input_tokens || 0, out: (out.usage || {}).output_tokens || 0 } };
}

// ---- Pemakaian token (dihitung dari respons API; disimpan per hari WIB di app_settings) ----
const wibDay = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
export async function addUsage(env, u) {
  if (!u) return;
  try {
    const k = 'ai_usage_' + wibDay();
    let cur = {}; try { cur = JSON.parse(await getSetting(env, k) || '{}'); } catch (e) {}
    cur.req = (cur.req || 0) + (u.req || 0); cur.in = (cur.in || 0) + (u.in || 0); cur.out = (cur.out || 0) + (u.out || 0);
    await setSetting(env, k, JSON.stringify(cur));
  } catch (e) { /* pencatatan tidak boleh menggagalkan penilaian */ }
}
export async function getUsage(env) {
  await ensureSettings(env);
  const rows = (await env.DB.prepare("SELECT key, value FROM app_settings WHERE key LIKE 'ai_usage_%' ORDER BY key DESC LIMIT 7").all()).results || [];
  const days = rows.map(r => { let v = {}; try { v = JSON.parse(r.value); } catch (e) {} return { day: r.key.slice(9), req: v.req || 0, in: v.in || 0, out: v.out || 0 }; });
  const today = days.find(d => d.day === wibDay()) || { day: wibDay(), req: 0, in: 0, out: 0 };
  return { today, days };
}
// Sisa saldo asli hanya tersedia di OpenRouter (GET /key). Penyedia lain tidak menyediakan API sisa kuota.
export async function getProviderQuota(cfg) {
  if (!cfg || cfg.provider !== 'openrouter') return null;
  try {
    const r = await fetch('https://openrouter.ai/api/v1/key', { headers: { authorization: 'Bearer ' + cfg.key } });
    const d = (await r.json().catch(() => ({}))).data;
    if (!r.ok || !d) return null;
    return { usage: d.usage, limit: d.limit, remaining: d.limit_remaining, free: d.is_free_tier };
  } catch (e) { return null; }
}
