// POST /api/qc-evaluate  body: { template, data }
// QC Tapping: menilai satu interaksi (data + transkrip percakapan) memakai AI sesuai template QA.
// Penyedia & API key diatur di menu Setting > API Key (functions/_lib/ai-config.js); fallback ke secret env
// NVIDIA_API_KEY / ANTHROPIC_API_KEY. JANGAN menulis API key di kode / repo.
// Isi percakapan HANYA dikirim ke penyedia AI untuk penilaian ini; tidak disimpan di database Intan.
import { getAiConfig, callAi, addUsage } from '../_lib/ai-config.js';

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
    const cfg = await getAiConfig(env);
    if (!cfg) {
      return Response.json({ error: 'API key AI belum diisi (menu Setting > API Key).', code: 'no_key' }, { status: 503 });
    }
    let body;
    try { body = await request.json(); } catch (e) { return Response.json({ error: 'Body bukan JSON.' }, { status: 400 }); }
    const template = String(body.template || '').slice(0, MAX_TEMPLATE);
    const data = String(body.data || '');
    if (!data.trim()) return Response.json({ error: 'Data interaksi kosong.' }, { status: 400 });
    if (data.length > MAX_DATA) return Response.json({ error: 'Percakapan terlalu panjang untuk dinilai (' + data.length + ' karakter).' }, { status: 413 });

    const ai = await callAi(cfg, template + FORMAT, data + '\n\nd', 3000);
    await addUsage(env, ai.usage);
    const text = ai.text, model = ai.model;
    const result = parseJson(text);
    const byKey = {}; (result.criteria || []).forEach(c => { if (c && c.key) byKey[c.key] = c; });
    const missing = KEYS.filter(k => !byKey[k]);
    if (missing.length) throw new Error('Kriteria tidak lengkap: ' + missing.join(', '));
    result.criteria = KEYS.map(k => ({ key: k, verdict: String(byKey[k].verdict || ''), analysis: String(byKey[k].analysis || '') }));
    result.recommendations = Array.isArray(result.recommendations) ? result.recommendations.map(String) : [];
    return Response.json({ result, model });
  } catch (err) {
    return Response.json({ error: err.message || String(err), code: err.code }, { status: err.status || 500 });
  }
}
