/* Tabel "Daily Traffic Report" (Monthly): Inbound Call + Total Interaksi Non Voice per hari.
   Satu model baris dipakai untuk 3 hal: tampil HTML (inline style, aman di-paste ke Excel / Google Sheets),
   copy ke clipboard, dan export .xlsx berformat (ditulis sendiri, tanpa library tambahan). */
(function (root) {
  'use strict';
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  var DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var NAVY = '002060', PINK = 'FFC7CE', PINKTXT = '9C0006';

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function key(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

  // ---------- model ----------
  function build(curr) {
    if (!curr || !curr.ticket) return null;
    var y = curr.ticket.periodYear, m = curr.ticket.periodMonth;
    if (y == null || m == null) return null;
    var inMonth = function (d) { return d instanceof Date && d.getFullYear() === y && d.getMonth() === m; };
    var last = new Date(y, m + 1, 0).getDate();

    var voice = curr.voice ? curr.voice.filter(function (r) { return inMonth(r.date); }) : null;
    var gapsAll = curr.detail || {};
    var postsAll = (curr.detail && curr.detail.posts) || null;
    var byCh = curr.ticket.byChannel || {};

    var tix = { whatsapp: {}, email: {} };
    ['whatsapp', 'email'].forEach(function (c) {
      (byCh[c] || []).forEach(function (r) { if (inMonth(r.date)) { var k = key(r.date); tix[c][k] = (tix[c][k] || 0) + 1; } });
    });
    var gap = { whatsapp: {}, email: {} };
    ['whatsapp', 'email'].forEach(function (c) {
      (gapsAll[c] || []).forEach(function (g) {
        if (!inMonth(g.date)) return; var k = key(g.date);
        var o = gap[c][k] || (gap[c][k] = { n: 0, sum: 0 }); o.n++; o.sum += g.gapMin;
      });
    });
    var vd = {};
    if (voice) voice.forEach(function (r) {
      var k = key(r.date), o = vd[k] || (vd[k] = { off: 0, ab: 0, ts: 0, tn: 0 });
      o.off++;
      if (r.event === 'ABANDON') o.ab++; else if (r.talktimeMin > 0) { o.ts += r.talktimeMin * 60; o.tn++; }
    });

    // rentang hari: 1 s/d hari terakhir yang punya data
    var maxDay = 0;
    function scan(o) { Object.keys(o).forEach(function (k) { var d = Number(k.slice(8)); if (d > maxDay) maxDay = d; }); }
    scan(vd); scan(tix.whatsapp); scan(tix.email); scan(gap.whatsapp); scan(gap.email);
    if (postsAll && postsAll.whatsapp) scan(postsAll.whatsapp);
    if (!maxDay) return null;
    maxDay = Math.min(maxDay, last);

    var days = [];
    for (var d = 1; d <= maxDay; d++) {
      var dt = new Date(y, m, d);
      days.push({ key: y + '-' + pad(m + 1) + '-' + pad(d), text: d + '-' + MON[m] + '-' + String(y).slice(2), dow: DOW[dt.getDay()], we: dt.getDay() === 0 || dt.getDay() === 6 });
    }
    function series(fn) { return days.map(function (x) { var v = fn(x.key); return v === undefined || v === null || isNaN(v) ? null : v; }); }
    var hasVoice = !!voice && voice.length > 0;
    var vv = function (f) { return function (k) { if (!hasVoice) return null; return f(vd[k] || { off: 0, ab: 0, ts: 0, tn: 0 }); }; };
    var hasPosts = !!(postsAll && postsAll.whatsapp);
    var hasGapWA = !!(gapsAll.whatsapp && gapsAll.whatsapp.length), hasGapEM = !!(gapsAll.email && gapsAll.email.length);

    var rows = [];
    rows.push({ kind: 'title', text: 'Daily Traffic Report - Inbound Call' });
    rows.push({ kind: 'head', label: 'Inbound Call' });
    rows.push({ kind: 'data', label: 'Call Received', ls: 'b', fmt: 'int', bold: true, vals: series(vv(function (o) { return o.off; })) });
    rows.push({ kind: 'data', label: '- Answered', ls: 'i', fmt: 'int', italic: true, vals: series(vv(function (o) { return o.off - o.ab; })) });
    rows.push({ kind: 'data', label: '- Abandoned', ls: 'i', fmt: 'int', italic: true, vals: series(vv(function (o) { return o.ab; })) });
    rows.push({ kind: 'data', label: 'Average Handling Time (Second)', ls: 'b', fmt: 'd1', bold: true, italic: true, vals: series(vv(function (o) { return o.tn ? o.ts / o.tn : null; })) });
    rows.push({ kind: 'data', label: 'Average Waiting Time (Second)', ls: 'b', fmt: 'd1', vals: days.map(function () { return null; }) });
    rows.push({ kind: 'data', label: 'Average Waiting Time (Abandoned Caused) (Second)', ls: 'b', fmt: 'd1', bold: true, italic: true, vals: days.map(function () { return null; }) });
    rows.push({ kind: 'data', label: 'Successful Call Ratio (SCR)', ls: 'b', fmt: 'pct', bold: true, vals: series(vv(function (o) { return o.off > 0 ? (o.off - o.ab) / o.off : 1; })) });
    rows.push({ kind: 'blank' }); rows.push({ kind: 'blank' });
    rows.push({ kind: 'title', text: 'Total Interaksi Non Voice' });
    rows.push({ kind: 'head', label: 'Indicator' });
    var nz = function (has, f) { return series(function (k) { return has ? f(k) : null; }); };
    rows.push({ kind: 'data', label: 'Total Interaksi WhatsApp', ls: 'b', fmt: 'int', italic: true, vals: series(function (k) { return tix.whatsapp[k] || 0; }) });
    rows.push({ kind: 'data', label: 'Total Post from Customer', ls: 'n', fmt: 'int', italic: true, vals: nz(hasPosts, function (k) { return postsAll.whatsapp[k] || 0; }) });
    rows.push({ kind: 'data', label: 'Total Post Replied by Agent', ls: 'n', fmt: 'int', italic: true, vals: nz(hasGapWA, function (k) { return (gap.whatsapp[k] || { n: 0 }).n; }) });
    rows.push({ kind: 'data', label: 'Response Time', ls: 'n', fmt: 'd2', italic: true, vals: nz(hasGapWA, function (k) { var o = gap.whatsapp[k]; return o ? o.sum / o.n : null; }) });
    rows.push({ kind: 'data', label: 'Total Interaksi Email', ls: 'b', fmt: 'int', italic: true, vals: series(function (k) { return tix.email[k] || 0; }) });
    rows.push({ kind: 'data', label: 'Response Time', ls: 'n', fmt: 'd2', italic: true, vals: nz(hasGapEM, function (k) { var o = gap.email[k]; return o ? o.sum / o.n : null; }) });
    return { days: days, rows: rows, label: (curr.ticket.periodLabel || (MON[m] + ' ' + y)), missing: { voice: !hasVoice, posts: !hasPosts, gaps: !hasGapWA && !hasGapEM } };
  }

  function fmtVal(v, fmt) {
    if (v === null || v === undefined) return '';
    if (fmt === 'int') return String(Math.round(v));
    if (fmt === 'd1') return v.toFixed(1);
    if (fmt === 'd2') return v.toFixed(2);
    if (fmt === 'pct') return (v * 100).toFixed(2) + '%';
    return String(v);
  }

  // ---------- HTML (inline style supaya tetap rapi saat di-paste) ----------
  var B = 'border:1px solid #000;';
  function html(model) {
    var n = model.days.length, h = '<table style="border-collapse:collapse;font-family:Calibri,Arial,sans-serif;font-size:11pt;">';
    h += '<colgroup><col style="width:330px">' + model.days.map(function () { return '<col style="width:92px">'; }).join('') + '</colgroup>';
    model.rows.forEach(function (r) {
      if (r.kind === 'blank') { h += '<tr><td colspan="' + (n + 1) + '" style="height:18px;border:none"></td></tr>'; return; }
      if (r.kind === 'title') { h += '<tr><td colspan="' + (n + 1) + '" style="font-size:18pt;font-weight:bold;border:none;height:32px">' + esc(r.text) + '</td></tr>'; return; }
      if (r.kind === 'head') {
        h += '<tr><td rowspan="2" style="' + B + 'background:#' + NAVY + ';color:#fff;font-weight:bold;text-align:center;vertical-align:bottom">' + esc(r.label) + '</td>' +
          model.days.map(function (d) { return '<td style="' + B + 'background:#' + NAVY + ';color:#fff;font-weight:bold;text-align:center">' + esc(d.text) + '</td>'; }).join('') + '</tr>';
        h += '<tr>' + model.days.map(function (d) {
          return '<td style="' + B + 'font-weight:bold;text-align:center;' + (d.we ? 'background:#' + PINK + ';color:#' + PINKTXT : 'background:#' + NAVY + ';color:#fff') + '">' + d.dow + '</td>';
        }).join('') + '</tr>';
        return;
      }
      var ls = (r.ls === 'b' ? 'font-weight:bold;' : r.ls === 'i' ? 'font-style:italic;' : '');
      h += '<tr><td style="' + B + ls + 'text-align:left">' + esc(r.label) + '</td>' +
        r.vals.map(function (v) {
          return '<td style="' + B + 'text-align:center;' + (r.bold ? 'font-weight:bold;' : '') + (r.italic ? 'font-style:italic;' : '') + '">' + esc(fmtVal(v, r.fmt)) + '</td>';
        }).join('') + '</tr>';
    });
    return h + '</table>';
  }

  function tsv(model) {
    var out = [];
    model.rows.forEach(function (r) {
      if (r.kind === 'blank') out.push('');
      else if (r.kind === 'title') out.push(r.text);
      else if (r.kind === 'head') { out.push([r.label].concat(model.days.map(function (d) { return d.text; })).join('\t')); out.push([''].concat(model.days.map(function (d) { return d.dow; })).join('\t')); }
      else out.push([r.label].concat(r.vals.map(function (v) { return fmtVal(v, r.fmt); })).join('\t'));
    });
    return out.join('\n');
  }

  async function copy(model, tableEl) {
    var h = '<meta charset="utf-8">' + html(model), t = tsv(model);
    try {
      if (root.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([h], { type: 'text/html' }), 'text/plain': new Blob([t], { type: 'text/plain' }) })]);
        return true;
      }
    } catch (e) { /* lanjut fallback */ }
    try {
      var box = document.createElement('div');
      box.style.cssText = 'position:fixed;left:-99999px;top:0;background:#fff';
      box.innerHTML = html(model); document.body.appendChild(box);
      var rg = document.createRange(); rg.selectNodeContents(box);
      var sel = root.getSelection(); sel.removeAllRanges(); sel.addRange(rg);
      var ok = document.execCommand('copy'); sel.removeAllRanges(); document.body.removeChild(box);
      return ok;
    } catch (e) { return false; }
  }

  // ---------- XLSX mini writer ----------
  var crcT = null;
  function crc32(b) {
    if (!crcT) { crcT = []; for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; } }
    var x = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) x = crcT[(x ^ b[i]) & 255] ^ (x >>> 8); return (x ^ 0xFFFFFFFF) >>> 0;
  }
  function zip(files) { // files: [{name, data(string)}] , tanpa kompresi
    var enc = new TextEncoder(), parts = [], cen = [], off = 0;
    function u16(v) { return [v & 255, (v >>> 8) & 255]; }
    function u32(v) { return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]; }
    files.forEach(function (f) {
      var nm = enc.encode(f.name), d = enc.encode(f.data), crc = crc32(d);
      var lh = [0x50, 0x4b, 3, 4].concat(u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(d.length), u32(d.length), u16(nm.length), u16(0));
      parts.push(new Uint8Array(lh), nm, d);
      cen.push({ nm: nm, hdr: [0x50, 0x4b, 1, 2].concat(u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(d.length), u32(d.length), u16(nm.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(off)) });
      off += lh.length + nm.length + d.length;
    });
    var cs = off;
    cen.forEach(function (c) { parts.push(new Uint8Array(c.hdr), c.nm); off += c.hdr.length + c.nm.length; });
    parts.push(new Uint8Array([0x50, 0x4b, 5, 6, 0, 0, 0, 0].concat(u16(cen.length), u16(cen.length), u32(off - cs), u32(cs), u16(0))));
    return new Blob(parts, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  function colName(i) { var s = ''; i++; while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  function x(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function xlsx(model) {
    var fonts = [], fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'], xfs = [], reg = {};
    var NUMFMT = { general: 0, int: 1, d1: 164, d2: 165, pct: 166 };
    function idx(arr, s) { var i = arr.indexOf(s); if (i < 0) { arr.push(s); i = arr.length - 1; } return i; }
    function style(o) { // o: {b,i,sz,color,fill,border,align,valign,fmt}
      var k = JSON.stringify(o); if (reg[k] !== undefined) return reg[k];
      var f = '<font>' + (o.b ? '<b/>' : '') + (o.i ? '<i/>' : '') + '<sz val="' + (o.sz || 11) + '"/><color rgb="FF' + (o.color || '000000') + '"/><name val="Calibri"/></font>';
      var fi = o.fill ? idx(fills, '<fill><patternFill patternType="solid"><fgColor rgb="FF' + o.fill + '"/><bgColor indexed="64"/></patternFill></fill>') : 0;
      var xf = '<xf numFmtId="' + (NUMFMT[o.fmt || 'general'] || 0) + '" fontId="' + idx(fonts, f) + '" fillId="' + fi + '" borderId="' + (o.border ? 1 : 0) + '" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="' + (o.align || 'general') + '" vertical="' + (o.valign || 'center') + '"/></xf>';
      xfs.push(xf); reg[k] = xfs.length; return reg[k]; // +1 karena xf 0 = default
    }
    var rowsXml = [], merges = [], r = 0, nc = model.days.length + 1;
    function cs(c, rr, st, v, isNum) {
      var ref = colName(c) + rr;
      if (v === null || v === undefined || v === '') return '<c r="' + ref + '" s="' + st + '"/>';
      if (isNum) return '<c r="' + ref + '" s="' + st + '"><v>' + v + '</v></c>';
      return '<c r="' + ref + '" s="' + st + '" t="inlineStr"><is><t>' + x(v) + '</t></is></c>';
    }
    model.rows.forEach(function (row) {
      r++;
      if (row.kind === 'blank') { rowsXml.push('<row r="' + r + '"/>'); return; }
      if (row.kind === 'title') { rowsXml.push('<row r="' + r + '" ht="26" customHeight="1">' + cs(0, r, style({ b: 1, sz: 18 }), row.text) + '</row>'); return; }
      if (row.kind === 'head') {
        var hs = style({ b: 1, color: 'FFFFFF', fill: NAVY, border: 1, align: 'center', valign: 'bottom' });
        rowsXml.push('<row r="' + r + '">' + cs(0, r, hs, row.label) + model.days.map(function (d, i) { return cs(i + 1, r, style({ b: 1, color: 'FFFFFF', fill: NAVY, border: 1, align: 'center' }), d.text); }).join('') + '</row>');
        r++;
        rowsXml.push('<row r="' + r + '">' + cs(0, r, hs, '') + model.days.map(function (d, i) {
          return cs(i + 1, r, style(d.we ? { b: 1, color: PINKTXT, fill: PINK, border: 1, align: 'center' } : { b: 1, color: 'FFFFFF', fill: NAVY, border: 1, align: 'center' }), d.dow);
        }).join('') + '</row>');
        merges.push('A' + (r - 1) + ':A' + r);
        return;
      }
      var ls = style({ b: row.ls === 'b', i: row.ls === 'i', border: 1, align: 'left' });
      var vs = style({ b: row.bold, i: row.italic, border: 1, align: 'center', fmt: row.fmt });
      rowsXml.push('<row r="' + r + '">' + cs(0, r, ls, row.label) + row.vals.map(function (v, i) { return cs(i + 1, r, vs, v, true); }).join('') + '</row>');
    });
    var cols = '<cols><col min="1" max="1" width="46" customWidth="1"/><col min="2" max="' + nc + '" width="14" customWidth="1"/></cols>';
    var sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/>' + cols +
      '<sheetData>' + rowsXml.join('') + '</sheetData>' + (merges.length ? '<mergeCells count="' + merges.length + '">' + merges.map(function (m) { return '<mergeCell ref="' + m + '"/>'; }).join('') + '</mergeCells>' : '') + '</worksheet>';
    var styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<numFmts count="3"><numFmt numFmtId="164" formatCode="0.0"/><numFmt numFmtId="165" formatCode="0.00"/><numFmt numFmtId="166" formatCode="0.00%"/></numFmts>' +
      '<fonts count="' + (fonts.length + 1) + '"><font><sz val="11"/><name val="Calibri"/></font>' + fonts.join('') + '</fonts>' +
      '<fills count="' + fills.length + '">' + fills.join('') + '</fills>' +
      '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FF000000"/></left><right style="thin"><color rgb="FF000000"/></right><top style="thin"><color rgb="FF000000"/></top><bottom style="thin"><color rgb="FF000000"/></bottom><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="' + (xfs.length + 1) + '"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' + xfs.join('').replace(/fontId="(\d+)"/g, function (_, a) { return 'fontId="' + (Number(a) + 1) + '"'; }) + '</cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
    return zip([
      { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
      { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Daily Traffic" sheetId="1" r:id="rId1"/></sheets></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
      { name: 'xl/styles.xml', data: styles },
      { name: 'xl/worksheets/sheet1.xml', data: sheet }
    ]);
  }

  function download(model, filename) {
    var blob = xlsx(model), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename || 'Daily_Traffic_Report.xlsx';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }

  root.QRTraffic = { build: build, html: html, tsv: tsv, copy: copy, xlsx: xlsx, download: download };
})(typeof window !== 'undefined' ? window : globalThis);
