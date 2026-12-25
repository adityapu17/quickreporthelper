// Pengaturan API key AI (menu Setting > API Key). Hanya admin.
// GET  -> { provider, model, hasKey, keyHint, source, providers }   (key tidak pernah dikirim balik)
// POST -> { provider?, model?, key?, clear?, test? }
import { PROVIDERS, getAiConfig, getSetting, setSetting, callAi, addUsage, getUsage, getProviderQuota } from '../_lib/ai-config.js';

const adminOnly = (context) => context.data && context.data.role === 'admin'
  ? null : Response.json({ error: 'Hanya admin yang boleh membuka pengaturan API key.' }, { status: 403 });

async function status(env) {
  const cfg = await getAiConfig(env);
  return {
    provider: cfg ? cfg.provider : null, model: cfg ? cfg.model : null, hasKey: !!cfg,
    keyHint: cfg ? '••••' + cfg.key.slice(-4) : '', source: cfg ? cfg.source : null,
    usage: await getUsage(env).catch(() => null), quota: await getProviderQuota(cfg),
    dailyLimit: Number(await getSetting(env, 'ai_daily_limit').catch(() => 0)) || 0,
    providers: Object.keys(PROVIDERS).map(k => ({ id: k, label: PROVIDERS[k].label, model: PROVIDERS[k].model }))
  };
}

export async function onRequestGet(context) {
  const deny = adminOnly(context); if (deny) return deny;
  try { return Response.json(await status(context.env)); }
  catch (e) { return Response.json({ error: e.message || String(e) }, { status: 500 }); }
}

export async function onRequestPost(context) {
  const deny = adminOnly(context); if (deny) return deny;
  const { env, request } = context;
  try {
    const b = await request.json().catch(() => ({}));
    if (b.test) {
      const cfg = await getAiConfig(env);
      if (!cfg) return Response.json({ ok: false, error: 'Belum ada API key.' });
      try {
        const r = await callAi(cfg, 'Balas singkat.', 'Balas dengan satu kata: OK', 4096);
        await addUsage(env, r.usage);
        return Response.json({ ok: true, model: r.model, reply: String(r.text).trim().slice(0, 60) });
      } catch (e) { return Response.json({ ok: false, error: e.message }); }
    }
    if (b.clear) { await setSetting(env, 'ai_key', null); await setSetting(env, 'ai_provider', null); await setSetting(env, 'ai_model', null); return Response.json(await status(env)); }
    if (b.provider !== undefined) {
      if (b.provider && !PROVIDERS[b.provider]) return Response.json({ error: 'Penyedia tidak dikenal.' }, { status: 400 });
      await setSetting(env, 'ai_provider', b.provider || null);
    }
    if (b.dailyLimit !== undefined) await setSetting(env, 'ai_daily_limit', Math.max(0, Math.floor(Number(b.dailyLimit) || 0)) || null);
    if (b.model !== undefined) await setSetting(env, 'ai_model', String(b.model || '').trim().slice(0, 120) || null);
    if (b.key !== undefined && String(b.key).trim()) {
      const key = String(b.key).trim();
      if (key.length < 20 || /\s/.test(key)) return Response.json({ error: 'Format API key tidak valid.' }, { status: 400 });
      await setSetting(env, 'ai_key', key);
    }
    return Response.json(await status(env));
  } catch (e) { return Response.json({ error: e.message || String(e) }, { status: 500 }); }
}
