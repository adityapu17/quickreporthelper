// POST /api/qc-evaluate  body: { template, data }
// QC Tapping: menilai satu interaksi (data + transkrip percakapan) memakai Claude sesuai template QA.
// Penyedia AI (pilih salah satu, simpan sebagai Secret di Cloudflare Pages > Settings > Environment variables):
//   NVIDIA_API_KEY     -> NVIDIA NIM (OpenAI-compatible), default model meta/llama-3.3-70b-instruct
//   ANTHROPIC_API_KEY  -> Anthropic, default model claude-sonnet-5-5
// Kalau dua-duanya ada, NVIDIA yang dipakai. Opsional: QC_MODEL untuk mengganti model penyedia yang aktif.
// JANGAN menulis API key di kode / repo.
// Isi percakapan HANYA dikirim ke Anthropic untuk penilaian ini; tidak disimpan di database Intan.
const MAX_DATA = 60000, MAX_TEMPLATE = 12000;
const KEYS = ['greeting', 'nama_pelanggan', 'bahasa', 'probing', 'listening', 'empati', 'closing_rt'];

const FORMAT = `

=== ATURAN OUTPUT UNTUK APLIKASI (menggantikan format teks di atas) ===
Balas HANYA dengan satu objek JSON valid, tanpa markdown, tanpa teks lain, dengan bentuk:
{
  "agent_system_name": "nama akun sistem agent",
  "agent_signature": "nama signature agent di akhir pesan (atau '-' jika tidak ada)",
  "customer": "nama pelanggan (atau '-')",
  "contact": "email / nomor kontak pelanggan",
  "channel": "channel",
  "date": "tanggal interaksi",
  "criteria": [
    {"key":"greeting","verdict":"Sesuai | Tidak Sesuai","analysis":"..."},
    {"key":"nama_pelanggan","verdict":"Sesuai | Tidak Sesuai","analysis":"..."},
    {"key":"bahasa","verdict":"Sesuai | Tidak Sesuai","analysis":"..."},
    {"key":"probing","verdict":"Sangat Baik & Solutif | Tidak Sesuai","analysis":"..."},
    {"key":"listening","verdict":"Sangat Baik | Tidak Sesuai","analysis":"..."},
    {"key":"empati","verdict":"Sesuai | Tidak Sesuai | Tidak Berlaku (N/A)","analysis":"..."},
    {"key":"closing_rt","verdict":"Sangat Cepat & Responsif | Tidak Sesuai","analysis":"..."}
  ],
  "recommendations": ["Poin evaluasi kritis / wajib perbaikan ...", "Poin apresiasi / keunggulan ..."]
}
Ketujuh kriteria wajib ada, urut seperti di atas, nilai "verdict" persis salah satu pilihan yang tertulis. "analysis" ditulis dalam Bahasa Indonesia, ringkas dan spesifik (sebut jam, kutipan kalimat, dan jeda waktu bila relevan). Gunakan hanya fakta dari data yang diberikan; jangan mengarang isi percakapan.`;

function parseJson(t) {
  const s = String(t || '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a === -1 || b <= a) throw new Error('Respons AI bukan JSON.');
  return JSON.parse(s.slice(a, b + 1));
}

export async function onRequestPost(context) {
  const { env, request } = context;
  try {
    if (!env.NVIDIA_API_KEY && !env.ANTHROPIC_API_KEY) {
      return Response.json({ error: 'API key AI belum di-set di Cloudflare Pages (NVIDIA_API_KEY atau ANTHROPIC_API_KEY).', code: 'no_key' }, { status: 503 });
    }
    let body;
    try { body = await request.json(); } catch (e) { return Response.json({ error: 'Body bukan JSON.' }, { status: 400 }); }
    const template = String(body.template || '').slice(0, MAX_TEMPLATE);
    const data = String(body.data || '');
    if (!data.trim()) return Response.json({ error: 'Data interaksi kosong.' }, { status: 400 });
    if (data.length > MAX_DATA) return Response.json({ error: 'Percakapan terlalu panjang untuk dinilai (' + data.length + ' karakter).' }, { status: 413 });

    const system = template + FORMAT, user = data + '\n\nd';
    let text, model;
    if (env.NVIDIA_API_KEY) {
      const res = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.NVIDIA_API_KEY },
        body: JSON.stringify({
          model: env.QC_MODEL || 'meta/llama-3.3-70b-instruct',
          temperature: 0.2, max_tokens: 3000, stream: false,
          messages: [{ role: 'system', content: system }, { role: 'user', content: user }]
        })
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = (out.error && out.error.message) || out.detail || out.title || res.status;
        return Response.json({ error: 'NVIDIA API: ' + msg, code: 'api_error' }, { status: 502 });
      }
      model = out.model || null;
      text = String(((out.choices || [])[0] || {}).message ? out.choices[0].message.content : '').replace(/<think>[\s\S]*?<\/think>/g, '');
    } else {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: env.QC_MODEL || 'claude-sonnet-5-5', max_tokens: 3000, system, messages: [{ role: 'user', content: user }] })
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        return Response.json({ error: 'Anthropic API: ' + ((out.error && out.error.message) || res.status), code: 'api_error' }, { status: 502 });
      }
      model = out.model || null;
      text = (out.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
    }
    const result = parseJson(text);
    const byKey = {}; (result.criteria || []).forEach(c => { if (c && c.key) byKey[c.key] = c; });
    const missing = KEYS.filter(k => !byKey[k]);
    if (missing.length) throw new Error('Kriteria tidak lengkap: ' + missing.join(', '));
    result.criteria = KEYS.map(k => ({ key: k, verdict: String(byKey[k].verdict || ''), analysis: String(byKey[k].analysis || '') }));
    result.recommendations = Array.isArray(result.recommendations) ? result.recommendations.map(String) : [];
    return Response.json({ result, model });
  } catch (err) {
    return Response.json({ error: err.message || String(err) }, { status: 500 });
  }
}
