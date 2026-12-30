// Perhitungan halaman CASN di browser (mode upload 3 raw). BAGIAN ATAS = salinan functions/_lib/ticket-fields.js (tanpa 'export').
// Helper bersama untuk pencarian tiket (membaca kolom dari raw_json).
const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');

function parseTs(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return (!isFinite(v) || v < 20000) ? null : Math.round((v - 25569) * 86400000);
  const s = String(v).trim();
  if (!s || s === '-') return null;
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  const t = Date.parse(s);
  return isNaN(t) ? null : t;
}

// 'plain' = teks tanpa zona waktu (tampil apa adanya), 'iso' = UTC (tampil lokal)
function dateMode(v) {
  if (typeof v === 'number') return 'plain';
  if (typeof v === 'string') return /(Z|[+-]\d{2}:?\d{2})$/.test(v.trim()) ? 'iso' : 'plain';
  return 'iso';
}

const DETAIL_CANDIDATES = {
  ticket_id:             ['ticketid', 'idticket', 'noticket', 'ticketno', 'ticketnumber', 'id'],
  ticket_subject:        ['subject', 'ticketsubject', 'title', 'judul', 'summary'],
  ticket_detail_subcategory: ['detailsubcategory', 'detailsubcat', 'subcategorydetail'],
  ticket_status:         ['status', 'ticketstatus', 'statusticket'],
  ticket_severity:       ['severity', 'ticketseverity', 'severitylevel', 'priority', 'prioritas'],
  ticket_unit:           ['unit', 'posisi', 'position', 'currentunit', 'currentposition', 'unitposisi', 'posisiunit', 'posisitiket', 'assignedunit', 'unitkerja', 'unitname'],
  ticket_channel_name:   ['channelname', 'channel', 'sumber', 'source', 'sourcename'],
  ticket_created_by:     ['createdby', 'createby', 'openby', 'openedby', 'creator', 'reporter', 'dibuatoleh', 'pembuat', 'requester', 'createdname', 'createduser'],
  ticket_remarks:        ['remarks', 'remark', 'catatan', 'keterangan', 'notes', 'note', 'resolution', 'solusi'],
  ticket_feedback:       ['feedback', 'feedbackcustomer', 'customerfeedback', 'feedbackuser', 'feedbackpelanggan'],
  ticket_date_open:      ['dateopen'],
  ticket_date_onprogress:['dateonprogress', 'onprogressdate', 'dateprogress', 'dateinprogress', 'tglonprogress'],
  ticket_date_pending:   ['datepending', 'pendingdate', 'datependingticket', 'tglpending'],
  ticket_date_resolved:  ['dateresolved', 'resolveddate', 'dateresolve', 'tglresolved'],
  ticket_date_reopen:    ['datereopen', 'reopendate', 'datereopened', 'tglreopen'],
  ticket_date_closed:    ['dateclosed', 'dateclose', 'closeddate', 'tglclosed'],
  ticket_date_lastupdate:['datelastupdate', 'lastupdate', 'lastupdated', 'dateupdate', 'dateupdated', 'updatedat', 'tglupdate']
};

function resolveColumns(keys, config) {
  const byNorm = {};
  keys.forEach(k => { if (!(norm(k) in byNorm)) byNorm[norm(k)] = k; });
  const out = {};
  Object.keys(DETAIL_CANDIDATES).forEach(cfgKey => {
    let found = null;
    const override = config[cfgKey] || (cfgKey === 'ticket_detail_subcategory' ? config.ticket_detailSubCategory : '');
    if (override && byNorm[norm(override)]) found = byNorm[norm(override)];
    if (!found) for (const c of DETAIL_CANDIDATES[cfgKey]) { if (byNorm[c]) { found = byNorm[c]; break; } }
    out[cfgKey] = found;
  });
  return out;
}

// ======================= Perhitungan CASN di browser (mode "Upload 3 raw") =======================
// Isi di bawah ini adalah terjemahan functions/api/casn.js dan functions/api/casn-sla.js: filter yang di server
// dikerjakan SQL di sini dikerjakan di JavaScript, hasilnya berbentuk sama. Dites dengan membandingkan keluaran keduanya
// (lihat tes di sesi pengembangan); kalau logika server berubah, ubah juga di sini.
var CasnCalc = (function () {
  var CASN_START = '2026-11-27';
  var WIB_MS = 7 * 3600000;
  var clean = function (s) { return String(s == null ? '' : s).trim(); };
  function normCust(v) {
    return String(v == null ? '' : v)
      .replace(/['‘’‚‛`´"“”]/g, '')
      .replace(/[ ​-‍﻿]/g, ' ')
      .replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function isCasn(v) { var n = normCust(v); return /\bcasn\b/.test(n) && !/\b(non|bukan|bkn|tidak)\b/.test(n); }
  function wibDay(v) {
    var ts = parseTs(v);
    if (ts === null) return null;
    return new Date(dateMode(v) === 'iso' ? ts + WIB_MS : ts).toISOString().slice(0, 10);
  }
  function rowDay(t) {
    return t.channel && String(t.channel).toLowerCase() === 'manual'
      ? (wibDay(t.date_open) || wibDay(t.date_start))
      : (wibDay(t.date_start) || wibDay(t.date_open));
  }
  function typeLabel(raw) {
    var n = norm(raw);
    if (n.includes('informasi')) return 'Informasi';
    if (n.includes('keluhan')) return 'Keluhan';
    if (n.includes('permintaan')) return 'Permintaan';
    return 'Lainnya';
  }
  function catLabel(t) {
    return (clean(t.main_category) || '-') + ' - ' + (clean(t.sub_category_raw) || '-') + ' - ' + (clean(t.detail_sub_category) || '-');
  }
  var r1 = function (n) { return (n == null || !isFinite(n)) ? null : Math.round(n * 10) / 10; };
  var r2 = function (n) { return (n == null || !isFinite(n)) ? null : Math.round(n * 100) / 100; };
  function addDayCat(map, day, cat) { var k = day + '\u0001' + cat; map.set(k, (map.get(k) || 0) + 1); }
  function flattenDayCat(map) {
    var out = [];
    map.forEach(function (n, k) { var p = k.split('\u0001'); out.push({ d: p[0], cat: p[1], n: n }); });
    return out.sort(function (a, b) { return a.d.localeCompare(b.d) || b.n - a.n; });
  }
  var iso = function (d) { return d instanceof Date && !isNaN(d.getTime()) ? d.toISOString() : null; };
  // hari WIB dari teks tanggal (sama dengan ekspresi SQL di casn.js): berakhiran Z digeser +7 jam, selain itu 10 karakter pertama
  function sqlDay(x) {
    if (x == null) return null;
    x = String(x);
    if (/Z$/.test(x)) { var t = Date.parse(x); return isNaN(t) ? null : new Date(t + WIB_MS).toISOString().slice(0, 10); }
    return x.slice(0, 10);
  }
  function wibParts(isoStr) { // untuk date(datetime(x,'+7 hours')) dan jamnya
    var t = Date.parse(isoStr); if (isNaN(t)) return null;
    var d = new Date(t + WIB_MS);
    return { day: d.toISOString().slice(0, 10), hour: d.getUTCHours() };
  }

  // rows: baris tiket datar (aggregateAllChannels) dengan field raw; gaps/voice: hasil flattenGaps / flattenVoice.
  function build(input) {
    var config = input.config || {};
    var tix = (input.tickets || []).map(function (r, i) {
      return {
        id: i + 1, channel: r.channel || null, main_category: r.mainCategory || null, sub_category_raw: r.subCategoryRaw || null,
        detail_sub_category: r.detailSubCategory || null, escalated: r.escalated ? 1 : 0,
        date_start: iso(r.dateStart), date_open: iso(r.dateOpen), company: r.company || null,
        customer_category: r.customerCategory || null, raw: r.raw || {}
      };
    });
    var base = {
      start: CASN_START, end: null, periods: 1, source: 'upload', // periods: 1 supaya halaman tidak menampilkan pesan "belum ada data database"
      allInteractions: { total: 0, byChannel: {}, daily: [] },
      interactions: { total: 0, byChannel: {}, types: {}, companies: [], otherCompanies: null, catByDay: [], daily: [] },
      tickets: { total: 0, buckets: { lt24: 0, d1to3: 0, gt3: 0, outstanding: 0, unknown: 0 }, excluded: 0, catByDay: [], companies: [], otherCompanies: null, list: [] },
      responseTime: { whatsapp: { avgMin: null, n: 0 }, email: { avgMin: null, n: 0 } },
      voice: { offered: 0, answered: 0, abandoned: 0, scr: null, ahtSec: null },
      mismatch: { interactions: 0, tickets: 0, byCategory: [], byAgent: [], agentColumn: null, rows: [], rowsShown: 0 },
      generatedAt: Date.now()
    };
    var escHeader = clean(config.ticketing_escalated || config.ticket_is_escalated || 'is_escalated');
    var excludeValue = norm(config.ticketing_exclude_unit || 'supervisor');
    var notManual = function () { return true; }; // channel manual ikut dihitung (sama dengan server)
    var keySet = new Set();

    var parsed = [];
    tix.forEach(function (t) {
      if (!(String(t.customer_category || '').toLowerCase().indexOf('casn') !== -1 && notManual(t))) return;
      if (!isCasn(t.customer_category)) return;
      var day = rowDay(t);
      if (!day || day < CASN_START) return;
      if (keySet.size < 400) Object.keys(t.raw).forEach(function (k) { keySet.add(k); });
      parsed.push({ t: t, raw: t.raw, day: day });
    });

    var allByChannel = {}, allTotal = 0, allByDay = {};
    tix.forEach(function (t) {
      var man = String(clean(t.channel) || '').toLowerCase() === 'manual';
      var v = man ? (t.date_open != null ? t.date_open : t.date_start) : (t.date_start != null ? t.date_start : t.date_open);
      if (v == null) return;
      var d = sqlDay(v); if (!d || d < CASN_START) return;
      var ch = String(clean(t.channel) || 'lainnya').toLowerCase();
      allByChannel[ch] = (allByChannel[ch] || 0) + 1; allTotal++; allByDay[d] = (allByDay[d] || 0) + 1;
    });

    var mmParsed = [];
    tix.forEach(function (t) {
      if (!(String(t.detail_sub_category || '').toLowerCase().indexOf('casn') !== -1 && notManual(t))) return;
      if (isCasn(t.customer_category)) return;
      var day = rowDay(t);
      if (!day || day < CASN_START) return;
      if (keySet.size < 400) Object.keys(t.raw).forEach(function (k) { keySet.add(k); });
      mmParsed.push({ t: t, raw: t.raw, day: day });
    });

    var cols = resolveColumns(Array.from(keySet), config);
    var escKey = Array.from(keySet).find(function (k) { return norm(k) === norm(escHeader); }) || null;

    var mmCat = new Map(), mmList = [], mmAgent = new Map(), mmTickets = 0;
    mmParsed.forEach(function (x) {
      var t = x.t, raw = x.raw, day = x.day;
      var cat = clean(t.customer_category) || '(Kosong)';
      mmCat.set(cat, (mmCat.get(cat) || 0) + 1);
      var escVal = escKey ? clean(raw[escKey]).toLowerCase() : '';
      var isTix = escVal === 'escalated' || t.escalated === 1;
      if (isTix && cols.ticket_unit && excludeValue && norm(raw[cols.ticket_unit]).includes(excludeValue)) isTix = false;
      if (isTix) mmTickets++;
      var agent = (cols.ticket_created_by ? clean(raw[cols.ticket_created_by]) : '') || '(Tanpa nama agent)';
      var ak = agent.toLowerCase();
      if (!mmAgent.has(ak)) mmAgent.set(ak, { name: agent, n: 0, tickets: 0 });
      var ag = mmAgent.get(ak); ag.n++; if (isTix) ag.tickets++;
      mmList.push({
        agent: agent, id: clean(cols.ticket_id ? raw[cols.ticket_id] : '') || String(t.id),
        rowId: t.id, day: day, channel: clean(t.channel).toLowerCase(), isTicket: isTix,
        detail: clean(t.detail_sub_category), customer: cat, company: clean(t.company)
      });
    });
    mmList.sort(function (a, b) { return b.day.localeCompare(a.day) || b.rowId - a.rowId; });
    var MM_MAX = 200;
    var mismatch = {
      interactions: mmParsed.length, tickets: mmTickets,
      byCategory: Array.from(mmCat, function (e) { return { cat: e[0], n: e[1] }; }).sort(function (a, b) { return b.n - a.n || a.cat.localeCompare(b.cat); }),
      agentColumn: cols.ticket_created_by || null,
      byAgent: Array.from(mmAgent.values()).sort(function (a, b) { return b.n - a.n || a.name.localeCompare(b.name); }).slice(0, 20),
      rows: mmList.slice(0, MM_MAX), rowsShown: Math.min(mmList.length, MM_MAX)
    };

    var chanCount = {}, typeCount = {}, compMap = new Map(), dailyMap = new Map(), intCat = new Map(), tixCat = new Map(), tixComp = new Map();
    var buckets = base.tickets.buckets, tixList = [], tixTotal = 0, excluded = 0, maxDay = null;
    parsed.forEach(function (x) {
      var t = x.t, raw = x.raw, day = x.day;
      if (!maxDay || day > maxDay) maxDay = day;
      var chan = clean(t.channel).toLowerCase() || 'lainnya';
      chanCount[chan] = (chanCount[chan] || 0) + 1;
      { var dk = day + '\u0001' + chan; dailyMap.set(dk, (dailyMap.get(dk) || 0) + 1); }
      var type = typeLabel(t.main_category);
      typeCount[type] = (typeCount[type] || 0) + 1;
      var comp = clean(t.company) || '(Tanpa company)';
      var ck = comp.toLowerCase();
      if (!compMap.has(ck)) compMap.set(ck, { name: comp, count: 0 });
      compMap.get(ck).count++;
      var cat = catLabel(t);
      addDayCat(intCat, day, cat);

      var escVal = escKey ? clean(raw[escKey]).toLowerCase() : '';
      if (!(escVal === 'escalated' || t.escalated === 1)) return;
      if (cols.ticket_unit && excludeValue && norm(raw[cols.ticket_unit]).includes(excludeValue)) { excluded++; return; }
      tixTotal++;
      addDayCat(tixCat, day, cat);
      (function () { var cn = clean(t.company) || '(Tanpa company)', k2 = cn.toLowerCase(); var e = tixComp.get(k2) || { name: cn, count: 0 }; e.count++; tixComp.set(k2, e); })();

      var rawOf = function (k) { return cols[k] ? raw[cols[k]] : null; };
      var nn = function (a, b) { return a !== null && a !== undefined ? a : b; };
      var openTs = nn(parseTs(rawOf('ticket_date_open')), parseTs(t.date_open));
      var resTs = parseTs(rawOf('ticket_date_resolved'));
      var cloTs = parseTs(rawOf('ticket_date_closed'));
      var lastTs = parseTs(rawOf('ticket_date_lastupdate'));
      var statusTxt = clean(rawOf('ticket_status')).toLowerCase();
      var done;
      if (cols.ticket_status && statusTxt) done = statusTxt.includes('closed') || statusTxt === 'close' || statusTxt.includes('resolve');
      else done = !!(cloTs || resTs);

      var rawOpen = nn(rawOf('ticket_date_open'), t.date_open);
      var item = {
        rowId: t.id, id: clean(rawOf('ticket_id')) || String(t.id), day: day, channel: clean(t.channel).toLowerCase() || 'lainnya',
        company: clean(t.company), cat: catLabel(t), subject: clean(rawOf('ticket_subject')),
        status: clean(rawOf('ticket_status')), openTs: openTs, dateMode: dateMode(rawOpen),
        bucket: 'outstanding', hours: null, endTs: null, endSource: null, reason: null, editable: false
      };
      tixList.push(item);
      if (!done) { buckets.outstanding++; return; }
      var endTs = nn(nn(resTs, cloTs), lastTs);
      var hours = (openTs !== null && endTs !== null) ? (endTs - openTs) / 3600000 : null;
      item.endTs = endTs;
      item.endSource = resTs !== null ? 'date resolved' : cloTs !== null ? 'date closed' : lastTs !== null ? 'date last update' : null;
      item.hours = hours === null ? null : r1(hours);
      if (hours === null || hours < 0) {
        buckets.unknown++; item.bucket = 'unknown';
        if (openTs === null) item.reason = 'Date open kosong / tidak terbaca';
        else if (endTs === null) item.reason = 'Status selesai, tapi date resolved, date closed dan date last update kosong / tidak terbaca';
        else item.reason = 'Date selesai (' + item.endSource + ') lebih awal ' + r1(Math.abs(hours)) + ' jam dari date open';
        item.editable = false; // di mode upload tidak ada baris di database yang bisa dikoreksi
      }
      else if (hours < 24) { buckets.lt24++; item.bucket = 'lt24'; }
      else if (hours <= 72) { buckets.d1to3++; item.bucket = 'd1to3'; }
      else { buckets.gt3++; item.bucket = 'gt3'; }
    });

    var comps = Array.from(compMap.values()).sort(function (a, b) { return b.count - a.count || a.name.localeCompare(b.name); });
    var topComps = comps.slice(0, 30), restComps = comps.slice(30);

    // response time & voice (semua interaksi sejak CASN_START)
    var rt = base.responseTime, acc = {};
    (input.gaps || []).forEach(function (g) {
      if (!g.date || g.gapMin == null) return;
      var p = wibParts(g.date); if (!p || p.day < CASN_START) return;
      var ch = String(g.channel || '').toLowerCase();
      var a = acc[ch] || (acc[ch] = { n: 0, sum: 0 }); a.n++; a.sum += g.gapMin;
    });
    ['whatsapp', 'email'].forEach(function (c) { if (acc[c]) rt[c] = { avgMin: r2(acc[c].sum / acc[c].n), n: acc[c].n }; });
    var offered = 0, abandoned = 0, talkSum = 0, talkN = 0;
    (input.voice || []).forEach(function (v) {
      if (!v.date) return;
      var p = wibParts(v.date); if (!p || p.day < CASN_START) return;
      offered++;
      if (v.event === 'ABANDON') { abandoned++; return; }
      if (v.talktimeMin > 0) { talkSum += v.talktimeMin; talkN++; }
    });

    var tcomps = Array.from(tixComp.values()).sort(function (a, b) { return b.count - a.count || a.name.localeCompare(b.name); });
    var tl = tixList.sort(function (a, b) { return b.day.localeCompare(a.day) || b.rowId - a.rowId; }).slice(0, 3000);
    return Object.assign({}, base, {
      end: maxDay,
      allInteractions: { total: allTotal, byChannel: allByChannel, daily: Object.keys(allByDay).sort().map(function (d) { return { d: d, n: allByDay[d] }; }) },
      interactions: {
        total: parsed.length, byChannel: chanCount, types: typeCount, companies: topComps,
        otherCompanies: restComps.length ? { distinct: restComps.length, count: restComps.reduce(function (n, c) { return n + c.count; }, 0) } : null,
        catByDay: flattenDayCat(intCat),
        daily: Array.from(dailyMap, function (e) { var p = e[0].split('\u0001'); return { d: p[0], channel: p[1], n: e[1] }; }).sort(function (a, b) { return a.d.localeCompare(b.d); })
      },
      tickets: { total: tixTotal, buckets: buckets, excluded: excluded, catByDay: flattenDayCat(tixCat), companies: tcomps.slice(0, 40), otherCompanies: tcomps.length > 40 ? { distinct: tcomps.length - 40, count: tcomps.slice(40).reduce(function (n, c) { return n + c.count; }, 0) } : null, list: tl },
      mismatch: mismatch, responseTime: rt,
      voice: {
        offered: offered, abandoned: abandoned, answered: offered - abandoned,
        scr: offered > 0 ? r2(((offered - abandoned) / offered) * 100) : null,
        ahtSec: talkN > 0 ? r1(talkSum / talkN * 60) : null
      },
      generatedAt: Date.now()
    });
  }

  // SL balasan (sama dengan casn-sla.js). p: {channel, from, to, h1, h2, limit, late, day}
  function sla(gaps, p) {
    var channel = ['email', 'whatsapp', 'nonvoice'].indexOf(p.channel) !== -1 ? p.channel : 'email';
    var chans = channel === 'nonvoice' ? ['email', 'whatsapp'] : [channel];
    var dateOk = function (s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || ''); };
    var from = dateOk(p.from) ? p.from : CASN_START; if (from < CASN_START) from = CASN_START;
    var to = dateOk(p.to) ? p.to : '9999-12-31';
    var h1 = Math.min(23, Math.max(0, parseInt(p.h1, 10) || 0));
    var h2 = parseInt(p.h2, 10); h2 = isNaN(h2) ? 23 : Math.min(23, Math.max(h1, h2));
    var limit = Math.max(0.1, parseFloat(p.limit) || 15);
    var dayQ = dateOk(p.day) ? p.day : null;
    var out = { channel: channel, from: from, to: to === '9999-12-31' ? null : to, h1: h1, h2: h2, limit: limit, periods: 0, total: null, days: [] };
    var sel = [];
    (gaps || []).forEach(function (g) {
      if (!g.date || g.gapMin == null || chans.indexOf(String(g.channel || '').toLowerCase()) === -1) return;
      var w = wibParts(g.date); if (!w) return;
      if (w.day < from || w.day > to || w.hour < h1 || w.hour > h2) return;
      sel.push({ g: g, day: w.day });
    });
    if (p.late) {
      var late = sel.filter(function (x) { return x.g.gapMin > limit && (!dayQ || x.day === dayQ); });
      late.sort(function (a, b) { return b.g.gapMin - a.g.gapMin; });
      var MAX = 2000;
      out.late = {
        day: dayQ, total: late.length, withDetail: late.filter(function (x) { return x.g.session != null; }).length, shown: Math.min(late.length, MAX),
        rows: late.slice(0, MAX).map(function (x) { return { channel: x.g.channel, gapMin: r2(x.g.gapMin), replyAt: x.g.date, inAt: x.g.inDate || null, session: x.g.session || null, interactionId: x.g.iid || null }; })
      };
      return out;
    }
    var dm = new Map(), tot = { n: 0, ok: 0, sum: 0 };
    sel.forEach(function (x) {
      var a = dm.get(x.day); if (!a) { a = { n: 0, ok: 0, sum: 0 }; dm.set(x.day, a); }
      a.n++; a.sum += x.g.gapMin; if (x.g.gapMin <= limit) a.ok++;
      tot.n++; tot.sum += x.g.gapMin; if (x.g.gapMin <= limit) tot.ok++;
    });
    var fin = function (a) { return { n: a.n, ok: a.ok, late: a.n - a.ok, sla: a.n ? r2(a.ok / a.n * 100) : null, avgMin: a.n ? r2(a.sum / a.n) : null }; };
    out.total = fin(tot);
    out.days = Array.from(dm, function (e) { var o = fin(e[1]); return { d: e[0], n: o.n, ok: o.ok, late: o.late, sla: o.sla, avgMin: o.avgMin }; }).sort(function (x, y) { return x.d.localeCompare(y.d); });
    return out;
  }
  return { build: build, sla: sla };
})();
