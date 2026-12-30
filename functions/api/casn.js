// GET /api/casn — dashboard CASN (menu "CASN").
//
// Periode CASN dimulai CASN_START (27 Nov 2026, WIB) sampai selesai. Semua periode
// (bulan) yang diupload sejak Nov 2026 digabung, lalu baris dengan tanggal sebelum
// CASN_START dibuang — jadi upload bulan Desember otomatis terakumulasi dari 27 Nov.
//
// Interaksi CASN = baris tabel `tickets` yang kolom customer_category-nya "CASN".
// Channel 'manual' (WhatsApp Group, input manual) IKUT dihitung sebagai interaksi CASN (tidak ada pengecualian channel).
// Tiket CASN     = interaksi CASN yang escalated (sama seperti halaman Ticketing).
// Salah isi = detail_sub_category mengandung "CASN" tapi customer_category bukan CASN (human error agent).
// Tanggal interaksi: date_start (date_open untuk channel manual), dibaca dalam WIB.
//
// Response time (WhatsApp/Email), SCR dan AHT Voice dihitung dari SEMUA interaksi sejak
// CASN_START, bukan hanya CASN: tabel response_gaps / voice_records tidak punya kategori customer.
import { cachedJson } from '../_lib/cache.js';
import { parseTs, dateMode, resolveColumns, norm } from '../_lib/ticket-fields.js';

const CASN_START = '2026-11-27';          // tanggal WIB, inklusif
const START_YEAR = 2026, START_MONTH0 = 10; // periods.month disimpan 0..11 -> 10 = November
const WIB_MS = 7 * 3600000;
const clean = (s) => String(s == null ? '' : s).trim();

// Nilai kolom bisa berbentuk 'CASN', "CASN", ada spasi tak terlihat, dll (sama dengan normCustCat di Monthly).
function normCust(v) {
  return String(v == null ? '' : v)
    .replace(/['‘’‚‛`´"“”]/g, '')
    .replace(/[ ​-‍﻿]/g, ' ')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}
function isCasn(v) {
  const n = normCust(v);
  return /\bcasn\b/.test(n) && !/\b(non|bukan|bkn|tidak)\b/.test(n);
}

// "YYYY-MM-DD" dalam WIB. Nilai berzona waktu (ISO ...Z) digeser +7 jam; teks tanpa zona dianggap sudah WIB.
function wibDay(v) {
  const ts = parseTs(v);
  if (ts === null) return null;
  return new Date(dateMode(v) === 'iso' ? ts + WIB_MS : ts).toISOString().slice(0, 10);
}
function rowDay(t) {
  return t.channel && String(t.channel).toLowerCase() === 'manual'
    ? (wibDay(t.date_open) || wibDay(t.date_start))
    : (wibDay(t.date_start) || wibDay(t.date_open));
}

function typeLabel(raw) {
  const n = norm(raw);
  if (n.includes('informasi')) return 'Informasi';
  if (n.includes('keluhan')) return 'Keluhan';
  if (n.includes('permintaan')) return 'Permintaan';
  return 'Lainnya';
}
// Sama dengan "Top KIP" di Monthly: main category - sub category - detail sub category.
function catLabel(t) {
  return (clean(t.main_category) || '-') + ' - ' + (clean(t.sub_category_raw) || '-') + ' - ' + (clean(t.detail_sub_category) || '-');
}

const r1 = (n) => (n == null || !isFinite(n)) ? null : Math.round(n * 10) / 10;
const r2 = (n) => (n == null || !isFinite(n)) ? null : Math.round(n * 100) / 100;

function addDayCat(map, day, cat) {
  const k = day + '\u0001' + cat;
  map.set(k, (map.get(k) || 0) + 1);
}
function flattenDayCat(map) {
  const out = [];
  map.forEach((n, k) => { const [d, cat] = k.split('\u0001'); out.push({ d, cat, n }); });
  return out.sort((a, b) => a.d.localeCompare(b.d) || b.n - a.n);
}

async function handleGet(context) {
  const { env } = context;
  try {
    const periods = (await env.DB.prepare(
      'SELECT id, year, month FROM periods WHERE year > ? OR (year = ? AND month >= ?) ORDER BY year, month'
    ).bind(START_YEAR, START_YEAR, START_MONTH0).all()).results || [];

    const base = {
      start: CASN_START, end: null, periods: periods.length,
      allInteractions: { total: 0, byChannel: {}, daily: [] },
      interactions: { total: 0, byChannel: {}, types: {}, companies: [], otherCompanies: null, catByDay: [], daily: [] },
      tickets: { total: 0, buckets: { lt24: 0, d1to3: 0, gt3: 0, outstanding: 0, unknown: 0 }, excluded: 0, catByDay: [], companies: [], otherCompanies: null, list: [] },
      responseTime: { whatsapp: { avgMin: null, n: 0 }, email: { avgMin: null, n: 0 } },
      voice: { offered: 0, answered: 0, abandoned: 0, scr: null, ahtSec: null },
      mismatch: { interactions: 0, tickets: 0, byCategory: [], byAgent: [], agentColumn: null, rows: [], rowsShown: 0 },
      generatedAt: Date.now()
    };
    if (!periods.length) return Response.json(base);

    const cfgRows = (await env.DB.prepare('SELECT key, value FROM column_config').all()).results || [];
    const config = {};
    cfgRows.forEach(r => { config[r.key] = r.value; });
    const escHeader = clean(config.ticketing_escalated || config.ticket_is_escalated || 'is_escalated');
    const excludeValue = norm(config.ticketing_exclude_unit || 'supervisor');

    // --- baris CASN dari periode >= Nov 2026 ---
    const ids = periods.map(p => p.id);
    const rows = [];
    for (let i = 0; i < ids.length; i += 80) {
      const part = ids.slice(i, i + 80);
      const sql = 'SELECT id, channel, main_category, sub_category_raw, detail_sub_category, escalated, date_start, date_open, company, customer_category, raw_json ' +
                  'FROM tickets WHERE period_id IN (' + part.map(() => '?').join(',') + ") AND lower(COALESCE(customer_category, '')) LIKE '%casn%'";
      const { results } = await env.DB.prepare(sql).bind(...part).all();
      (results || []).forEach(r => rows.push(r));
    }

    const parsed = [];
    const keySet = new Set();
    for (const t of rows) {
      if (!isCasn(t.customer_category)) continue;
      const day = rowDay(t);
      if (!day || day < CASN_START) continue; // sebelum periode CASN (atau tanpa tanggal)
      let raw = {};
      try { raw = t.raw_json ? JSON.parse(t.raw_json) : {}; } catch (e) { raw = {}; }
      if (keySet.size < 400) Object.keys(raw).forEach(k => keySet.add(k));
      parsed.push({ t, raw, day });
    }

    // --- semua interaksi di periode CASN (tanpa filter customer category CASN), untuk perbandingan porsi CASN ---
    // Aturan sama dengan interaksi CASN: semua channel termasuk manual, hari WIB dari date_start (fallback date_open), mulai CASN_START.
    const allByChannel = {}, allByDay = {};
    let allTotal = 0;
    {
      const srcX = "CASE WHEN lower(trim(COALESCE(channel, ''))) = 'manual' THEN COALESCE(date_open, date_start) ELSE COALESCE(date_start, date_open) END";
      const dayX = "CASE WHEN (" + srcX + ") LIKE '%Z' THEN date(datetime((" + srcX + "), '+7 hours')) ELSE substr((" + srcX + "), 1, 10) END";
      for (let i = 0; i < ids.length; i += 80) {
        const part = ids.slice(i, i + 80);
        const sql = "SELECT lower(COALESCE(NULLIF(trim(channel), ''), 'lainnya')) AS ch, " + dayX + " AS d, COUNT(*) AS n FROM tickets WHERE period_id IN (" + part.map(() => '?').join(',') +
                    ") AND (" + srcX + ") IS NOT NULL AND (" + dayX + ") >= ? GROUP BY ch, d";
        const { results } = await env.DB.prepare(sql).bind(...part, CASN_START).all();
        (results || []).forEach(r => { const n = Number(r.n); allByChannel[r.ch] = (allByChannel[r.ch] || 0) + n; allTotal += n; if (r.d) allByDay[r.d] = (allByDay[r.d] || 0) + n; });
      }
    }

    // --- salah isi: detail sub category mengandung "CASN" tapi customer category bukan CASN ---
    // (human error / agent helpdesk salah mengisi). Rentang tanggal sama dengan periode CASN.
    const mmRows = [];
    for (let i = 0; i < ids.length; i += 80) {
      const part = ids.slice(i, i + 80);
      const sql = 'SELECT id, channel, main_category, sub_category_raw, detail_sub_category, escalated, date_start, date_open, company, customer_category, raw_json ' +
                  'FROM tickets WHERE period_id IN (' + part.map(() => '?').join(',') + ") AND lower(COALESCE(detail_sub_category, '')) LIKE '%casn%'";
      const { results } = await env.DB.prepare(sql).bind(...part).all();
      (results || []).forEach(r => mmRows.push(r));
    }
    const mmParsed = [];
    for (const t of mmRows) {
      if (isCasn(t.customer_category)) continue;
      const day = rowDay(t);
      if (!day || day < CASN_START) continue;
      let raw = {};
      try { raw = t.raw_json ? JSON.parse(t.raw_json) : {}; } catch (e) { raw = {}; }
      if (keySet.size < 400) Object.keys(raw).forEach(k => keySet.add(k));
      mmParsed.push({ t, raw, day });
    }

    const cols = resolveColumns(Array.from(keySet), config);
    const escKey = Array.from(keySet).find(k => norm(k) === norm(escHeader)) || null;

    const mmCat = new Map(), mmList = [], mmAgent = new Map();
    let mmTickets = 0;
    for (const { t, raw, day } of mmParsed) {
      const cat = clean(t.customer_category) || '(Kosong)';
      mmCat.set(cat, (mmCat.get(cat) || 0) + 1);
      const escVal = escKey ? clean(raw[escKey]).toLowerCase() : '';
      let isTix = escVal === 'escalated' || t.escalated === 1;
      if (isTix && cols.ticket_unit && excludeValue && norm(raw[cols.ticket_unit]).includes(excludeValue)) isTix = false; // sama dgn hitungan tiket CASN
      if (isTix) mmTickets++;
      const agent = (cols.ticket_created_by ? clean(raw[cols.ticket_created_by]) : '') || '(Tanpa nama agent)';
      const ak = agent.toLowerCase();
      if (!mmAgent.has(ak)) mmAgent.set(ak, { name: agent, n: 0, tickets: 0 });
      const ag = mmAgent.get(ak); ag.n++; if (isTix) ag.tickets++;
      mmList.push({
        agent,
        id: clean(cols.ticket_id ? raw[cols.ticket_id] : '') || String(t.id),
        rowId: t.id, day, channel: clean(t.channel).toLowerCase(), isTicket: isTix,
        detail: clean(t.detail_sub_category), customer: cat, company: clean(t.company)
      });
    }
    mmList.sort((a, b) => b.day.localeCompare(a.day) || b.rowId - a.rowId);
    const MM_MAX = 200;
    const mismatch = {
      interactions: mmParsed.length, tickets: mmTickets,
      byCategory: Array.from(mmCat, ([cat, n]) => ({ cat, n })).sort((a, b) => b.n - a.n || a.cat.localeCompare(b.cat)),
      agentColumn: cols.ticket_created_by || null,
      byAgent: Array.from(mmAgent.values()).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, 20),
      rows: mmList.slice(0, MM_MAX), rowsShown: Math.min(mmList.length, MM_MAX)
    };

    const chanCount = {}, typeCount = {}, compMap = new Map();
    const dailyMap = new Map(); // 'YYYY-MM-DD\u0001channel' -> jumlah interaksi
    const intCat = new Map(), tixCat = new Map(), tixComp = new Map();
    const buckets = base.tickets.buckets;
    const tixList = []; // detail per tiket CASN (untuk popup detail di kartu tab Tiket)
    let tixTotal = 0, excluded = 0, maxDay = null;

    for (const { t, raw, day } of parsed) {
      if (!maxDay || day > maxDay) maxDay = day;
      const chan = clean(t.channel).toLowerCase() || 'lainnya';
      chanCount[chan] = (chanCount[chan] || 0) + 1;
      { const dk = day + '\u0001' + chan; dailyMap.set(dk, (dailyMap.get(dk) || 0) + 1); }
      const type = typeLabel(t.main_category);
      typeCount[type] = (typeCount[type] || 0) + 1;
      const comp = clean(t.company) || '(Tanpa company)';
      const ck = comp.toLowerCase();
      if (!compMap.has(ck)) compMap.set(ck, { name: comp, count: 0 });
      compMap.get(ck).count++;
      const cat = catLabel(t);
      addDayCat(intCat, day, cat);

      // --- tiket = interaksi CASN yang escalated ---
      const escVal = escKey ? clean(raw[escKey]).toLowerCase() : '';
      if (!(escVal === 'escalated' || t.escalated === 1)) continue;
      // Tiket yang posisinya di unit Supervisor dikecualikan (sama seperti halaman Ticketing).
      if (cols.ticket_unit && excludeValue && norm(raw[cols.ticket_unit]).includes(excludeValue)) { excluded++; continue; }
      tixTotal++;
      addDayCat(tixCat, day, cat);
      { const cn = clean(t.company) || '(Tanpa company)', ck2 = cn.toLowerCase(); const e = tixComp.get(ck2) || { name: cn, count: 0 }; e.count++; tixComp.set(ck2, e); }

      const rawOf = (k) => (cols[k] ? raw[cols[k]] : null);
      const openTs = parseTs(rawOf('ticket_date_open')) ?? parseTs(t.date_open);
      const resTs = parseTs(rawOf('ticket_date_resolved'));
      const cloTs = parseTs(rawOf('ticket_date_closed'));
      const lastTs = parseTs(rawOf('ticket_date_lastupdate'));
      const statusTxt = clean(rawOf('ticket_status')).toLowerCase();
      let done;
      if (cols.ticket_status && statusTxt) done = statusTxt.includes('closed') || statusTxt === 'close' || statusTxt.includes('resolve');
      else done = !!(cloTs || resTs);

      const rawOpen = rawOf('ticket_date_open') ?? t.date_open;
      const item = {
        rowId: t.id, id: clean(rawOf('ticket_id')) || String(t.id), day, channel: clean(t.channel).toLowerCase() || 'lainnya',
        company: clean(t.company), cat: catLabel(t), subject: clean(rawOf('ticket_subject')),
        status: clean(rawOf('ticket_status')), openTs, dateMode: dateMode(rawOpen),
        bucket: 'outstanding', hours: null, endTs: null, endSource: null, reason: null, editable: false
      };
      tixList.push(item);
      if (!done) { buckets.outstanding++; continue; }
      const endTs = resTs ?? cloTs ?? lastTs;
      const hours = (openTs !== null && endTs !== null) ? (endTs - openTs) / 3600000 : null;
      item.endTs = endTs;
      item.endSource = resTs !== null ? 'date resolved' : cloTs !== null ? 'date closed' : lastTs !== null ? 'date last update' : null;
      item.hours = hours === null ? null : r1(hours);
      if (hours === null || hours < 0) {
        buckets.unknown++; item.bucket = 'unknown';
        if (openTs === null) item.reason = 'Date open kosong / tidak terbaca';
        else if (endTs === null) item.reason = 'Status selesai, tapi date resolved, date closed dan date last update kosong / tidak terbaca';
        else item.reason = 'Date selesai (' + item.endSource + ') lebih awal ' + r1(Math.abs(hours)) + ' jam dari date open';
        item.editable = openTs !== null;
      }
      else if (hours < 24) { buckets.lt24++; item.bucket = 'lt24'; }
      else if (hours <= 72) { buckets.d1to3++; item.bucket = 'd1to3'; }
      else { buckets.gt3++; item.bucket = 'gt3'; }
    }

    const comps = Array.from(compMap.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    const topComps = comps.slice(0, 30), restComps = comps.slice(30);

    // --- response time WhatsApp / Email (semua interaksi sejak CASN_START) ---
    const periodSub = 'period_id IN (SELECT id FROM periods WHERE year > ? OR (year = ? AND month >= ?))';
    const [gapRes, voiceRow] = await Promise.all([
      env.DB.prepare(
        `SELECT lower(channel) AS channel, AVG(gap_min) AS avg, COUNT(*) AS n FROM response_gaps
         WHERE ${periodSub} AND gap_date IS NOT NULL AND date(datetime(gap_date, '+7 hours')) >= ?
         GROUP BY lower(channel)`
      ).bind(START_YEAR, START_YEAR, START_MONTH0, CASN_START).all(),
      // --- SCR & AHT Voice (semua call sejak CASN_START, rumus sama dengan Monthly) ---
      env.DB.prepare(
        `SELECT COUNT(*) AS offered,
                SUM(CASE WHEN event = 'ABANDON' THEN 1 ELSE 0 END) AS abandoned,
                AVG(CASE WHEN event <> 'ABANDON' AND talktime_min > 0 THEN talktime_min END) AS aht
         FROM voice_records
         WHERE ${periodSub} AND call_date IS NOT NULL AND date(datetime(call_date, '+7 hours')) >= ?`
      ).bind(START_YEAR, START_YEAR, START_MONTH0, CASN_START).first()
    ]);
    const rt = base.responseTime;
    (gapRes.results || []).forEach(g => {
      if (g.channel === 'whatsapp' || g.channel === 'email') rt[g.channel] = { avgMin: r2(g.avg), n: Number(g.n) || 0 };
    });
    const offered = Number(voiceRow && voiceRow.offered) || 0;
    const abandoned = Number(voiceRow && voiceRow.abandoned) || 0;

    return Response.json({
      ...base,
      end: maxDay,
      allInteractions: { total: allTotal, byChannel: allByChannel, daily: Object.keys(allByDay).sort().map(d => ({ d, n: allByDay[d] })) },
      interactions: {
        total: parsed.length, byChannel: chanCount, types: typeCount,
        companies: topComps,
        otherCompanies: restComps.length ? { distinct: restComps.length, count: restComps.reduce((n, c) => n + c.count, 0) } : null,
        catByDay: flattenDayCat(intCat),
        daily: Array.from(dailyMap, ([k, n]) => { const [d, channel] = k.split('\u0001'); return { d, channel, n }; }).sort((a, b) => a.d.localeCompare(b.d))
      },
      tickets: { total: tixTotal, buckets, excluded, catByDay: flattenDayCat(tixCat), companies: Array.from(tixComp.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 40), otherCompanies: tixComp.size > 40 ? (() => { const r = Array.from(tixComp.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(40); return { distinct: r.length, count: r.reduce((n, c) => n + c.count, 0) }; })() : null, list: tixList.sort((a, b) => b.day.localeCompare(a.day) || b.rowId - a.rowId).slice(0, 3000) },
      mismatch,
      responseTime: rt,
      voice: {
        offered, abandoned, answered: offered - abandoned,
        scr: offered > 0 ? r2(((offered - abandoned) / offered) * 100) : null,
        ahtSec: voiceRow && voiceRow.aht != null ? r1(voiceRow.aht * 60) : null
      },
      generatedAt: Date.now()
    });
  } catch (err) {
    return Response.json({ error: err.message || String(err) }, { status: 500 });
  }
}

// Naikkan CASN_REV setiap kali bentuk respons berubah (field baru dsb.), supaya cache lama tidak terpakai.
const CASN_REV = 8;
export const onRequestGet = (context) => cachedJson(context, () => handleGet(context), CASN_REV);
