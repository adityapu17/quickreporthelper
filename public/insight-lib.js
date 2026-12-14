/* Insight lonjakan interaksi: kenapa total interaksi naik di tanggal tertentu, dan kategori mana yang naik drastis.
   Dipakai Monthly, Weekly, dan CASN.

   Input: days = [{ d:'yyyy-mm-dd', total:N, cats:{ 'nama kategori': n }, dims:{ company:{...}, channel:{...} } }]
   Pembanding sebuah hari = rata-rata sampai 7 hari SEBELUMNYA dengan jenis yang sama (hari kerja vs weekend),
   supaya Sabtu/Minggu tidak dibandingkan dengan Senin. Kalau hari sebelumnya < 3, dipakai hari terdekat lainnya
   (di bulan yang sama) dengan jenis yang sama. Hari tanpa data (total 0) tidak dipakai.

   API: QRInsight.build(days, opts) -> model ; QRInsight.mount(el, model, opts)
   opts: { unit:'interaksi', dims:[{key:'company', title:'Perusahaan'}], title:'...' } */
(function () {
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  var DOW = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  var MAX_BASE = 7, MIN_BASE = 3, SPIKE_RATIO = 1.3, SPIKE_MIN_DELTA = 5, SURGE_MIN_N = 5, SURGE_RATIO = 2, SURGE_MIN_DELTA = 4;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function nf(n) { return Number(n).toLocaleString('id-ID', { maximumFractionDigits: 1 }); }
  function dow(d) { return new Date(d + 'T00:00:00Z').getUTCDay(); }
  function isWE(d) { var w = dow(d); return w === 0 || w === 6; }
  function lbl(d) { var p = d.split('-'); return (+p[2]) + ' ' + MON[+p[1] - 1] + ' (' + DOW[dow(d)] + ')'; }
  function dayNum(d) { return Math.round(new Date(d + 'T00:00:00Z').getTime() / 86400000); }
  function avg(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : 0; }
  function sd(a) { if (a.length < 2) return 0; var m = avg(a); return Math.sqrt(avg(a.map(function (v) { return (v - m) * (v - m); }))); }
  function sgn(n) { return n > 0 ? '+' : (n < 0 ? '-' : ''); }

  function build(daysIn, opts) {
    var days = (daysIn || []).filter(function (x) { return x && x.total > 0; }).sort(function (a, b) { return a.d < b.d ? -1 : 1; });
    var dimKeys = ((opts && opts.dims) || []).map(function (x) { return x.key; });

    function baseOf(i) {
      var D = days[i], we = isWE(D.d), pick = [], j, fb = false;
      for (j = i - 1; j >= 0 && pick.length < MAX_BASE; j--) if (isWE(days[j].d) === we) pick.push(days[j]);
      if (pick.length < MIN_BASE) {
        fb = true;
        pick = days.filter(function (x, k) { return k !== i && isWE(x.d) === we; })
          .sort(function (a, b) { return Math.abs(dayNum(a.d) - dayNum(D.d)) - Math.abs(dayNum(b.d) - dayNum(D.d)); }).slice(0, MAX_BASE);
      }
      // hari yang sendiri sedang lonjakan (>1.5x median) tidak dipakai sebagai pembanding, supaya tidak menggeser rata-rata
      if (pick.length >= MIN_BASE + 1) {
        var srt = pick.map(function (x) { return x.total; }).sort(function (x, y) { return x - y; });
        var med = srt.length % 2 ? srt[(srt.length - 1) / 2] : (srt[srt.length / 2 - 1] + srt[srt.length / 2]) / 2;
        var calm = pick.filter(function (x) { return x.total <= med * 1.5; });
        if (calm.length >= MIN_BASE) pick = calm;
      }
      if (pick.length < 2) return null;
      var tot = pick.map(function (x) { return x.total; });
      return { days: pick, n: pick.length, avg: avg(tot), sd: sd(tot), weekend: we, fallback: fb,
        from: pick.map(function (x) { return x.d; }).sort()[0], to: pick.map(function (x) { return x.d; }).sort().pop() };
    }
    function sumMap(list, get) {
      var m = {}; list.forEach(function (x) { var o = get(x) || {}; for (var k in o) m[k] = (m[k] || 0) + o[k]; }); return m;
    }
    // naik: selisih terbesar dibanding rata-rata baseline
    function drivers(day, base, get, delta) {
      var cur = get(day) || {}, bs = sumMap(base.days, get), names = {}, k, out = [];
      for (k in cur) names[k] = 1; for (k in bs) names[k] = 1;
      Object.keys(names).forEach(function (name) {
        var n = cur[name] || 0, b = (bs[name] || 0) / base.n, diff = n - b;
        out.push({ name: name, n: n, base: b, diff: diff, isNew: b === 0 && n > 0, share: delta > 0 ? (diff / delta) * 100 : null });
      });
      return out;
    }
    function analyze(i) {
      var D = days[i], base = baseOf(i);
      var res = { d: D.d, label: lbl(D.d), total: D.total, prev: i > 0 ? days[i - 1] : null, base: base };
      if (!base) return res;
      res.delta = D.total - base.avg; res.ratio = base.avg > 0 ? D.total / base.avg : null;
      var cd = drivers(D, base, function (x) { return x.cats; }, res.delta);
      res.catUp = cd.filter(function (x) { return x.diff > 0; }).sort(function (a, b) { return b.diff - a.diff; }).slice(0, 5);
      res.catDown = cd.filter(function (x) { return x.diff < 0; }).sort(function (a, b) { return a.diff - b.diff; }).slice(0, 3);
      var bsC = sumMap(base.days, function (x) { return x.cats; }), baseTot = base.days.reduce(function (a, x) { return a + x.total; }, 0);
      res.dominant = cd.slice().sort(function (a, b) { return b.n - a.n; }).slice(0, 3).map(function (x) {
        return { name: x.name, n: x.n, share: (x.n / D.total) * 100, baseShare: baseTot ? ((bsC[x.name] || 0) / baseTot) * 100 : 0 };
      });
      res.dims = {};
      dimKeys.forEach(function (key) {
        var dd = drivers(D, base, function (x) { return x.dims && x.dims[key]; }, res.delta);
        res.dims[key] = dd.filter(function (x) { return x.diff > 0; }).sort(function (a, b) { return b.diff - a.diff; }).slice(0, 5);
      });
      return res;
    }

    var spikes = [], surges = [], index = {};
    days.forEach(function (D, i) {
      index[D.d] = i;
      var base = baseOf(i); if (!base) return;
      var delta = D.total - base.avg, ratio = base.avg > 0 ? D.total / base.avg : 99;
      if (ratio >= SPIKE_RATIO && delta >= SPIKE_MIN_DELTA && D.total > base.avg + base.sd) spikes.push({ d: D.d, total: D.total, base: base.avg, delta: delta, ratio: ratio });
      var bs = sumMap(base.days, function (x) { return x.cats; }), cur = D.cats || {};
      Object.keys(cur).forEach(function (name) {
        var n = cur[name], b = (bs[name] || 0) / base.n, diff = n - b;
        if (n >= SURGE_MIN_N && diff >= SURGE_MIN_DELTA && (b === 0 || n >= SURGE_RATIO * b)) surges.push({ d: D.d, name: name, n: n, base: b, diff: diff, isNew: b === 0 });
      });
    });
    spikes.sort(function (a, b) { return b.delta - a.delta; });
    surges.sort(function (a, b) { return b.diff - a.diff; });
    return { days: days, spikes: spikes, surges: surges, analyze: function (d) { return index[d] == null ? null : analyze(index[d]); } };
  }

  function narrative(a, unit, opts) {
    if (!a.base) return 'Data pembanding belum cukup (minimal 2 hari dengan jenis yang sama) untuk menganalisa ' + esc(a.label) + '.';
    var up = a.delta >= 0, pctv = a.ratio ? Math.abs(Math.round((a.ratio - 1) * 100)) : 0;
    var s = '<b>' + esc(a.label) + '</b>: ' + nf(a.total) + ' ' + esc(unit) + ', ' + (Math.abs(a.delta) < 0.5 ? 'sama dengan' : (up ? 'naik ' : 'turun ') + pctv + '% (' + sgn(a.delta) + nf(Math.abs(a.delta)) + ') dibanding') +
      ' rata-rata ' + a.base.n + ' ' + (a.base.weekend ? 'hari weekend' : 'hari kerja') + (a.base.fallback ? ' terdekat' : ' sebelumnya') + ' (' + nf(a.base.avg) + ').';
    if (up && a.delta >= SPIKE_MIN_DELTA && a.catUp.length) {
      var t = a.catUp.slice(0, 2).map(function (x) {
        return '&ldquo;' + esc(x.name) + '&rdquo; ' + (x.isNew ? 'muncul ' + nf(x.n) + ' (biasanya tidak ada)' : nf(x.base) + ' &rarr; ' + nf(x.n)) + ' (+' + nf(x.diff) + (x.share != null ? ', ' + Math.round(x.share) + '% dari kenaikan' : '') + ')';
      }).join('; ');
      s += ' Penyebab utama: ' + t + '.';
      var cats = a.catUp.length;
      if (cats >= 1 && a.catUp[0].share != null && a.catUp[0].share >= 60) s += ' Kenaikan didominasi satu kategori.';
      else if (a.catUp.length > 1) s += ' Kenaikan menyebar ke beberapa kategori.';
    } else if (up && a.delta < SPIKE_MIN_DELTA) s += ' Selisihnya masih di bawah ambang lonjakan (' + SPIKE_MIN_DELTA + ' ' + esc(unit) + '), jadi belum dianggap lonjakan.';
    if (a.dominant && a.dominant[0]) s += ' Kategori terbanyak hari itu: &ldquo;' + esc(a.dominant[0].name) + '&rdquo; ' + Math.round(a.dominant[0].share) + '% dari total (biasanya ' + Math.round(a.dominant[0].baseShare) + '%).';
    return s;
  }

  function driverTable(list, unit, title) {
    if (!list || !list.length) return '';
    return '<div class="qi-t">' + esc(title) + '</div><div class="qi-scroll"><table class="qi-tbl"><thead><tr><th>Nama</th><th class="n">Hari ini</th><th class="n">Rata-rata pembanding</th><th class="n">Selisih</th><th class="n">Naik</th><th class="n">% dari kenaikan</th></tr></thead><tbody>' +
      list.map(function (x) {
        return '<tr><td>' + esc(x.name) + (x.isNew ? ' <span class="qi-new">baru</span>' : '') + '</td><td class="n">' + nf(x.n) + '</td><td class="n">' + nf(x.base) + '</td><td class="n qi-up">+' + nf(x.diff) + '</td><td class="n">' + (x.isNew ? '-' : nf(x.n / x.base) + 'x') + '</td><td class="n">' + (x.share != null ? Math.round(x.share) + '%' : '-') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  var styled = false;
  function addStyle() {
    if (styled) return; styled = true;
    var st = document.createElement('style');
    st.textContent = '.qi-wrap{padding:6px 20px 20px;font-size:13px;color:var(--ink,#1b2430)}' +
      '.qi-sub{color:var(--slate-soft,#6b7a8f);font-size:12px;margin:2px 0 12px}' +
      '.qi-row{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:0 0 12px}' +
      '.qi-row label{font-size:12px;color:var(--slate-soft,#6b7a8f)}' +
      '.qi-row select{margin-left:6px;padding:5px 8px;border:1px solid var(--line,#d9e0e8);border-radius:6px;background:#fff;font:inherit}' +
      '.qi-chip{border:1px solid var(--line,#d9e0e8);background:#fff;border-radius:999px;padding:4px 10px;font:inherit;font-size:12px;cursor:pointer}' +
      '.qi-chip:hover,.qi-chip.on{background:var(--teal-soft,#e4f2ef);border-color:var(--teal,#0f7a6b);color:var(--teal,#0f7a6b)}' +
      '.qi-box{background:var(--teal-soft,#eef6f4);border-left:3px solid var(--teal,#0f7a6b);border-radius:6px;padding:10px 14px;line-height:1.55;margin:0 0 14px}' +
      '.qi-t{font-weight:600;font-size:12.5px;margin:14px 0 6px}' +
      '.qi-scroll{overflow-x:auto}.qi-tbl{border-collapse:collapse;width:100%;font-size:12.5px}' +
      '.qi-tbl th{font-size:11px;text-transform:uppercase;letter-spacing:.03em;color:var(--slate-soft,#6b7a8f);text-align:left;padding:6px 8px;border-bottom:1px solid var(--line,#d9e0e8)}' +
      '.qi-tbl td{padding:6px 8px;border-bottom:1px solid #eef1f4;vertical-align:top}.qi-tbl .n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}' +
      '.qi-up{color:#b3261e;font-weight:600}.qi-new{background:#fde8e6;color:#b3261e;border-radius:4px;font-size:10px;padding:1px 5px;font-weight:600}' +
      '.qi-link{cursor:pointer;color:var(--teal,#0f7a6b);text-decoration:underline;white-space:nowrap}' +
      '.qi-empty{color:var(--slate-soft,#6b7a8f);padding:8px 0}';
    document.head.appendChild(st);
  }

  function mount(el, model, opts) {
    addStyle();
    opts = opts || {};
    var unit = opts.unit || 'interaksi';
    if (!model || !model.days.length) { el.innerHTML = '<div class="qi-wrap"><div class="qi-empty">Belum ada data untuk dianalisa.</div></div>'; return; }
    var cur = el._qiDay && model.analyze(el._qiDay) ? el._qiDay : (model.spikes[0] ? model.spikes[0].d : model.days.slice().sort(function (a, b) { return b.total - a.total; })[0].d);
    el._qiDay = cur;
    var a = model.analyze(cur);
    var h = '<div class="qi-wrap"><div class="qi-sub">Pembanding tiap tanggal: rata-rata sampai ' + MAX_BASE + ' hari sebelumnya dengan jenis yang sama (hari kerja dengan hari kerja, weekend dengan weekend). Lonjakan = naik ≥' + Math.round((SPIKE_RATIO - 1) * 100) + '% dan ≥' + SPIKE_MIN_DELTA + ' ' + esc(unit) + ' di atas pembanding.</div>';
    h += '<div class="qi-row"><label>Analisa tanggal<select data-qi-sel>' + model.days.map(function (x) {
      return '<option value="' + esc(x.d) + '"' + (x.d === cur ? ' selected' : '') + '>' + esc(lbl(x.d)) + ' — ' + nf(x.total) + '</option>';
    }).join('') + '</select></label></div>';
    if (model.spikes.length) {
      h += '<div class="qi-row"><span style="font-size:12px;color:var(--slate-soft,#6b7a8f)">Lonjakan terdeteksi:</span>' + model.spikes.slice(0, 6).map(function (x) {
        return '<button type="button" class="qi-chip' + (x.d === cur ? ' on' : '') + '" data-qi-day="' + esc(x.d) + '">' + esc(lbl(x.d)) + ' · ' + nf(x.total) + ' (+' + Math.round((x.ratio - 1) * 100) + '%)</button>';
      }).join('') + '</div>';
    } else h += '<div class="qi-sub">Tidak ada lonjakan yang melewati ambang di periode ini.</div>';
    h += '<div class="qi-box">' + narrative(a, unit, opts) + '</div>';
    if (a.base && a.delta >= SPIKE_MIN_DELTA) {
      h += driverTable(a.catUp, unit, 'Kategori yang naik di ' + a.label);
      (opts.dims || []).forEach(function (dm) { h += driverTable(a.dims[dm.key], unit, dm.title + ' yang naik di ' + a.label); });
      if (a.catDown && a.catDown.length) h += '<div class="qi-t">Kategori yang turun</div><div class="qi-sub">' + a.catDown.map(function (x) { return esc(x.name) + ' (' + nf(x.base) + ' &rarr; ' + nf(x.n) + ')'; }).join('; ') + '</div>';
    }
    h += '<div class="qi-t">Kategori yang naik drastis (semua tanggal)</div>';
    if (model.surges.length) {
      h += '<div class="qi-sub">Kategori dengan ≥' + SURGE_MIN_N + ' ' + esc(unit) + ' dan ≥' + SURGE_RATIO + 'x rata-rata pembanding. Klik tanggal untuk analisa lengkap.</div><div class="qi-scroll"><table class="qi-tbl"><thead><tr><th>Tanggal</th><th>Kategori</th><th class="n">Hari ini</th><th class="n">Rata-rata pembanding</th><th class="n">Naik</th></tr></thead><tbody>' +
        model.surges.slice(0, 12).map(function (x) {
          return '<tr><td><span class="qi-link" data-qi-day="' + esc(x.d) + '">' + esc(lbl(x.d)) + '</span></td><td>' + esc(x.name) + (x.isNew ? ' <span class="qi-new">baru</span>' : '') + '</td><td class="n">' + nf(x.n) + '</td><td class="n">' + nf(x.base) + '</td><td class="n qi-up">' + (x.isNew ? '+' + nf(x.diff) : nf(x.n / x.base) + 'x') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    } else h += '<div class="qi-empty">Tidak ada kategori yang naik drastis.</div>';
    h += '</div>';
    el.innerHTML = h;
    var sel = el.querySelector('[data-qi-sel]');
    if (sel) sel.onchange = function () { el._qiDay = sel.value; mount(el, model, opts); };
    [].forEach.call(el.querySelectorAll('[data-qi-day]'), function (b) { b.onclick = function () { el._qiDay = b.getAttribute('data-qi-day'); mount(el, model, opts); }; });
  }

  window.QRInsight = { build: build, mount: mount };
})();
