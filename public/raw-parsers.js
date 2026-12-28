// Parser file raw (Ticket, Detail Interaction non-voice, Detail Interaction Voice) + konfigurasi nama kolom.
// Dipakai bersama oleh index.html (Monthly/Weekly) dan casn.html (opsi upload 3 raw). Butuh SheetJS (global XLSX).
function normCategory(sub){
  const key = (sub || '').trim().toLowerCase();
  if (key === 'e-meterai') return 'E-Meterai';
  if (key === 'lain-lain' || key === 'lain_lain' || key === '') return 'Lain-lain';
  return 'Digital Sign';
}
function hmsToMinutes(v){
  if (v === null || v === undefined) return 0;
  if (typeof v === 'number') return v * 1440; // day-fraction fallback
  const m = String(v).match(/^(\d+):(\d+):(\d+)/);
  if (m) return (+m[1])*60 + (+m[2]) + (+m[3])/60;
  return 0;
}
function readSheet(arrayBuffer){
  const wb = XLSX.read(arrayBuffer, { type: 'array', cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
  if (!rows.length) throw new Error('Sheet kosong.');
  const headers = rows[0].map(h => (h || '').toString().trim());
  // Excel's leading apostrophe (its "force this cell to be text" marker) can
  // end up as a literal character in the parsed value - strip it so a value
  // like "'Pemungut" matches cleanly instead of silently failing comparisons.
  const dataRows = rows.slice(1).map(row => row.map(cell =>
    typeof cell === 'string' && cell.charAt(0) === "'" ? cell.slice(1) : cell
  ));
  return { headers, rows: dataRows };
}
// ---- Column-name configuration: lets the header names each parser looks
// for be remapped from a settings page, in case a source file's column
// layout changes. FIELD_DEFAULTS/FIELD_GROUPS are also read by config.html.
const FIELD_DEFAULTS = {
  ticket_id: 'ticket_id',
  ticket_channel_name: 'channel_name',
  ticket_subCategory: 'subCategory',
  ticket_mainCategory: 'mainCategory',
  ticket_is_escalated: 'is_escalated',
  ticket_source_name: 'source_name',
  ticket_date_start: 'date_start_interaction',
  ticket_date_open: 'date_open',
  ticket_date_end: 'date_end_interaction',
  ticket_detailSubCategory: 'detailSubCategory',
  ticket_customer_hp: 'customer_hp',
  ticket_customer_email: 'customer_email',
  ticket_customer_category: 'ticket_Customer_Category',
  ticket_company: '',
  detail_id_interaction: 'id_interaction',
  detail_session_id: 'session_id',
  detail_channel_name: 'channel_name',
  detail_action_type: 'action_type',
  detail_date_received: 'date_received',
  voice_event: 'event',
  voice_talktime: 'talktime',
  voice_datetime: 'datetime'
};
let columnConfig = {};
const configReadyPromise = fetch('/api/column-config')
  .then(r => r.ok ? r.json() : {})
  .then(cfg => { columnConfig = cfg || {}; })
  .catch(() => { columnConfig = {}; });
function getCol(key){
  const override = columnConfig[key];
  return (override !== undefined && override !== '') ? override : FIELD_DEFAULTS[key];
}

function colIdx(headers, name, required){
  let i = headers.indexOf(name);
  if (i === -1){
    // Fallback: case-insensitive match, since exported headers sometimes
    // differ in casing from one report to the next.
    const lower = name.toLowerCase();
    i = headers.findIndex(h => (h || '').toString().toLowerCase() === lower);
  }
  if (i === -1){
    // Fallback terakhir: abaikan spasi/underscore/simbol dan awalan "ticket", mis. customer_category = ticket_Customer_Category.
    const norm = x => (x || '').toString().toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^ticket/, '');
    const n = norm(name);
    if (n) i = headers.findIndex(h => norm(h) === n);
  }
  if (i === -1 && required) throw new Error('Kolom "' + name + '" tidak ditemukan.');
  return i;
}
// Some exports store date/time cells as plain text (e.g. "2026-09-01 08:04:32")
// instead of a real Excel date value, so `instanceof Date` alone misses them.
// This accepts a genuine Date, or a parseable date-like string; returns null
// for blanks/dashes ("-") or anything else that isn't a real timestamp.
function toDateSafe(v){
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  if (typeof v === 'string'){
    const t = v.trim();
    if (!t || t === '-') return null;
    const d = new Date(t.replace(' ', 'T'));
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

// ---- TICKET FILE: volume, N-FCR, Kategori Produk, per channel ----
function parseTicketFile(buf, forced){
  const { headers, rows } = readSheet(buf);
  // Company column: uses the configured header name if set (Konfigurasi
  // Kolom tab), otherwise auto-detects any header containing "company".
  const companyOverride = getCol('ticket_company');
  const companyHeaderIdx = companyOverride ? colIdx(headers, companyOverride, false) : headers.findIndex(h => /company/i.test(h));
  const idx = {
    ticket_id: colIdx(headers, getCol('ticket_id'), true),
    channel_name: colIdx(headers, getCol('ticket_channel_name'), true),
    subCategory: colIdx(headers, getCol('ticket_subCategory'), true),
    mainCategory: colIdx(headers, getCol('ticket_mainCategory'), false),
    is_escalated: colIdx(headers, getCol('ticket_is_escalated'), true),
    source_name: colIdx(headers, getCol('ticket_source_name'), false),
    date_start: colIdx(headers, getCol('ticket_date_start'), false),
    date_open: colIdx(headers, getCol('ticket_date_open'), false),
    date_end: colIdx(headers, getCol('ticket_date_end'), false),
    detailSubCategory: colIdx(headers, getCol('ticket_detailSubCategory'), false),
    customer_hp: colIdx(headers, getCol('ticket_customer_hp'), false),
    customer_email: colIdx(headers, getCol('ticket_customer_email'), false),
    customer_category: colIdx(headers, getCol('ticket_customer_category'), false),
    company: companyHeaderIdx
  };
  const byChannel = {};
  const monthCounts = {};
  rows.forEach(row => {
    if (!row || row[idx.ticket_id] === null || row[idx.ticket_id] === undefined || row[idx.ticket_id] === '') return;
    if (idx.source_name !== -1 && row[idx.source_name] === 'EOS Monitoring') return; // exclude synthetic monitoring rows
    const chan = (row[idx.channel_name] || '').toString().trim().toLowerCase();
    if (!chan) return;
    if (!byChannel[chan]) byChannel[chan] = [];
    // Manual/Group tickets don't carry a reliable date_start_interaction
    // for daily grouping - use date_open for that channel specifically.
    const dateField = chan === 'manual' ? idx.date_open : idx.date_start;
    const rawObj = {};
    headers.forEach((h, hi) => {
      if (!h) return;
      const v = row[hi];
      rawObj[h] = v instanceof Date ? v.toISOString() : (v === undefined ? null : v);
    });
    byChannel[chan].push({
      category: normCategory(row[idx.subCategory]),
      escalated: (row[idx.is_escalated] || '').toString().trim().toLowerCase() === 'escalated',
      date: dateField !== -1 ? toDateSafe(row[dateField]) : null,
      dateStart: idx.date_start !== -1 ? toDateSafe(row[idx.date_start]) : null,
      dateOpen: idx.date_open !== -1 ? toDateSafe(row[idx.date_open]) : null,
      dateEnd: idx.date_end !== -1 ? toDateSafe(row[idx.date_end]) : null,
      detailSubCategory: idx.detailSubCategory !== -1 ? (row[idx.detailSubCategory] || '') : '',
      subCategoryRaw: (row[idx.subCategory] || '').toString().trim(),
      phone: idx.customer_hp !== -1 ? cleanContactCell(row[idx.customer_hp]) : '',
      customerEmail: idx.customer_email !== -1 ? cleanContactCell(row[idx.customer_email]) : '',
      mainCategory: idx.mainCategory !== -1 ? (row[idx.mainCategory] || '').toString().trim() : '',
      customerCategory: idx.customer_category !== -1 ? (row[idx.customer_category] || '').toString().trim() : '',
      company: idx.company !== -1 ? (row[idx.company] || '').toString().trim() : '',
      channel: chan,
      ticketId: idx.ticket_id !== -1 && row[idx.ticket_id] != null ? String(row[idx.ticket_id]).trim() : '',
      raw: rawObj
    });
    if (idx.date_start !== -1 && toDateSafe(row[idx.date_start])){
      const ds = toDateSafe(row[idx.date_start]);
      const key = ds.getFullYear() + '-' + ds.getMonth();
      monthCounts[key] = (monthCounts[key] || 0) + 1;
    }
  });
  let periodLabel = null, periodYear = null, periodMonth = null;
  const modeKey = Object.keys(monthCounts).sort((a,b) => monthCounts[b]-monthCounts[a])[0];
  let detected = null;
  if (modeKey){ const [dy, dm] = modeKey.split('-').map(Number); detected = { year: dy, month: dm }; }
  // Bulan laporan: pilihan user (forced) kalau ada, kalau tidak bulan terbanyak di file.
  const useP = (forced && Number.isInteger(forced.year) && Number.isInteger(forced.month)) ? forced : detected;
  if (useP){
    const MONTHS = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
    periodLabel = MONTHS[useP.month] + ' ' + useP.year;
    periodYear = useP.year; periodMonth = useP.month;
  }
  // Keep only rows whose relevant date actually falls in the report month -
  // drops spillover records (e.g. a Manual ticket opened just after month-end).
  if (periodYear !== null && !(forced && forced.all)){ // forced.all = jangan buang baris di luar bulan (dipakai halaman CASN yang melintasi 2 bulan)
    Object.keys(byChannel).forEach(chan => {
      byChannel[chan] = byChannel[chan].filter(r => {
        if (!(r.date instanceof Date)) return true; // no date to check against, keep
        return r.date.getFullYear() === periodYear && r.date.getMonth() === periodMonth;
      });
    });
  }
  return { byChannel, periodLabel, periodYear, periodMonth, detected, ticketIdHeader: idx.ticket_id !== -1 ? headers[idx.ticket_id] : '' };
}

// ---- DETAIL INTERACTION FILE: session-based response time gap, per channel (email/whatsapp only) ----
function parseDetailFile(buf){
  const { headers, rows } = readSheet(buf);
  const idx = {
    id: colIdx(headers, getCol('detail_id_interaction'), true),
    session: colIdx(headers, getCol('detail_session_id'), true),
    channel: colIdx(headers, getCol('detail_channel_name'), true),
    action: colIdx(headers, getCol('detail_action_type'), true),
    dreceived: colIdx(headers, getCol('detail_date_received'), true)
  };
  const bySession = {};
  rows.forEach(row => {
    if (!row || row[idx.id] === null || row[idx.id] === undefined || row[idx.id] === '') return;
    const sess = row[idx.session];
    if (!bySession[sess]) bySession[sess] = [];
    bySession[sess].push({
      channel: (row[idx.channel] || '').toString().trim().toLowerCase(),
      action: (row[idx.action] || '').toString().trim().toUpperCase(),
      t: row[idx.dreceived] instanceof Date ? row[idx.dreceived].getTime() : null,
      iid: row[idx.id], sess
    });
  });
  const gapsByChannel = {};
  const postsIn = {}; // { channel: { 'YYYY-MM-DD': jumlah pesan IN } } untuk tabel Daily Traffic Report
  Object.values(bySession).forEach(msgs => {
    const sorted = msgs.filter(m => m.t !== null).sort((a,b) => a.t - b.t);
    sorted.forEach(m => {
      if (m.action !== 'IN') return;
      const d = new Date(m.t), k = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
      (postsIn[m.channel] = postsIn[m.channel] || {})[k] = ((postsIn[m.channel] || {})[k] || 0) + 1;
    });
    for (let i = 1; i < sorted.length; i++){
      const cur = sorted[i], prv = sorted[i-1];
      // Strict IN -> OUT only: a genuine reply to a customer message.
      // OUT -> OUT (agent sending multiple bubbles) and any IN with no
      // following OUT in the session are skipped entirely, per spec.
      if (cur.action === 'OUT' && prv.action === 'IN'){
        const gapMin = (cur.t - prv.t) / 60000;
        if (gapMin >= 0){
          if (!gapsByChannel[cur.channel]) gapsByChannel[cur.channel] = [];
          // inDate/session/iid: dipakai untuk daftar balasan terlambat di halaman CASN (waktu pesan masuk, session, ID interaksi balasan)
          gapsByChannel[cur.channel].push({ gapMin, date: new Date(cur.t), inDate: new Date(prv.t), session: cur.sess, iid: cur.iid });
        }
      }
    }
  });
  Object.defineProperty(gapsByChannel, 'posts', { value: postsIn, enumerable: false, writable: true });
  return gapsByChannel; // raw gaps per channel; averaged + month-filtered at render time
}
function avgResponseTimeForMonth(gapsByChannel, chan, year, month){
  const gaps = (gapsByChannel && gapsByChannel[chan]) || [];
  const filtered = year === null ? gaps : gaps.filter(g => g.date.getFullYear() === year && g.date.getMonth() === month);
  if (!filtered.length) return undefined;
  return filtered.reduce((a,b) => a + b.gapMin, 0) / filtered.length;
}

// ---- VOICE CDR FILE: Call Offered, Abandoned, Successful Call Ratio, AHT ----
function parseVoiceFile(buf){
  const { headers, rows } = readSheet(buf);
  const idx = {
    event: colIdx(headers, getCol('voice_event'), true),
    talktime: colIdx(headers, getCol('voice_talktime'), true),
    datetime: colIdx(headers, getCol('voice_datetime'), false)
  };
  const records = [];
  rows.forEach(row => {
    if (!row || row[idx.event] === null || row[idx.event] === undefined || row[idx.event] === '') return;
    records.push({
      event: (row[idx.event] || '').toString().trim().toUpperCase(),
      talktimeMin: hmsToMinutes(row[idx.talktime]),
      date: idx.datetime !== -1 && row[idx.datetime] instanceof Date ? row[idx.datetime] : null
    });
  });
  return records; // raw per-call records; aggregated + month-filtered at render time
}
function cleanContactCell(v){
  const t = (v == null ? '' : v).toString().trim();
  return /^[\s\-\u2013\u2014'\u2018\u2019`"]*$/.test(t) ? '' : t;
}
