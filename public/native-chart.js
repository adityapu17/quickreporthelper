/* Export grafik NATIVE (objek chart PowerPoint sungguhan, bukan gambar).
   Browser tidak bisa menaruh chart native Office ke clipboard, jadi jalurnya:
   klik "Grafik Native (PPTX)" -> terunduh 1 slide berisi chart asli (bisa Edit Data, resize tidak pecah)
   -> di PowerPoint klik chart, Ctrl+C, lalu Ctrl+V di deck tujuan.

   Sumber data chart:
   - Chart.js (Summary, Daily): dibaca langsung dari instance Chart.getChart(canvas).
   - SVG buatan sendiri (Monthly, CASN): halaman mendaftarkan spec lewat QR_CHARTS[id] = spec
     dan memberi atribut data-qr-chart="id" pada <svg>.

   Bentuk spec:
   { title, labels:[..], series:[{ name, values:[..|null], color:'RRGGBB', type:'bar'|'line',
       secondary:bool, labels:bool }], stacked:bool, overlap:bool, horizontal:bool,
     pie:'percent'|'value', numFmt:'#,##0', axisFmt:'#,##0', secMax:120, secFmt:'0"%"' } */
(function () {
  window.QR_CHARTS = window.QR_CHARTS || {};
  var LIB = '/vendor/pptxgen.bundle.js';

  function loadLib() {
    if (window.PptxGenJS) return Promise.resolve();
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = LIB; s.onload = res; s.onerror = rej;
      document.head.appendChild(s);
    });
  }
  function hex(c, fallback) {
    if (!c || typeof c !== 'string') return fallback || '5D86D4';
    var m = c.match(/^#([0-9a-f]{6}|[0-9a-f]{3})/i);
    if (m) { var h = m[1]; if (h.length === 3) h = h.replace(/./g, '$&$&'); return h.toUpperCase(); }
    m = c.match(/rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i);
    if (m) return [m[1], m[2], m[3]].map(function (n) { return ('0' + (+n).toString(16)).slice(-2); }).join('').toUpperCase();
    return fallback || '5D86D4';
  }
  function num(v) { return (v === null || v === undefined || v === '' || isNaN(v)) ? null : Number(v); }
  function lab(l) { return Array.isArray(l) ? l.join('\n') : String(l == null ? '' : l); }

  // ---------- Chart.js -> spec ----------
  function fromChartJs(chart, title) {
    var cfg = chart.config, baseType = cfg.type, opts = chart.options || {};
    var labels = (chart.data.labels || []).map(lab);
    var spec = { title: title || ((opts.plugins && opts.plugins.title && opts.plugins.title.text) || ''), labels: labels, series: [] };
    var decimals = opts.plugins && opts.plugins.valueLabels && opts.plugins.valueLabels.decimals;

    if (baseType === 'pie' || baseType === 'doughnut') {
      var ds0 = chart.data.datasets[0];
      var bg = Array.isArray(ds0.backgroundColor) ? ds0.backgroundColor : [];
      spec.pie = 'percent';
      spec.doughnut = baseType === 'doughnut';
      spec.series.push({ name: ds0.label || spec.title || 'Data', values: ds0.data.map(num), colors: labels.map(function (_, i) { return hex(bg[i]); }) });
      spec.numFmt = '#,##0';
      return spec;
    }
    var any = false, allInt = true;
    chart.data.datasets.forEach(function (ds, i) {
      if (chart.isDatasetVisible && !chart.isDatasetVisible(i)) return;
      var type = ds.type || baseType;
      var vals = (ds.data || []).map(num);
      vals.forEach(function (v) { if (v !== null && Math.abs(v - Math.round(v)) > 1e-9) allInt = false; });
      var color = type === 'line' ? (ds.borderColor || ds.backgroundColor) : ds.backgroundColor;
      if (Array.isArray(color)) color = color[0];
      spec.series.push({ name: ds.label || ('Seri ' + (i + 1)), values: vals, color: hex(color), type: type === 'line' ? 'line' : 'bar', secondary: ds.yAxisID === 'y1' });
      any = true;
    });
    if (!any) return null;
    var x = opts.scales && opts.scales.x, y = opts.scales && opts.scales.y;
    spec.stacked = !!(x && x.stacked) || !!(y && y.stacked);
    spec.horizontal = opts.indexAxis === 'y';
    spec.numFmt = allInt ? '#,##0' : (decimals ? '0.' + new Array(decimals + 1).join('0') : '0.00');
    return spec;
  }

  // label "Tue\n1" -> dua level kategori (baris atas = hari, baris bawah = tanggal); level luar yang
  // sama dengan sebelumnya dikosongkan supaya jadi satu grup (mis. tahun "2026" muncul sekali).
  function levelsOf(labels) {
    if (!labels.some(function (l) { return l.indexOf('\n') !== -1; })) return labels;
    var parts = labels.map(function (l) { return l.split('\n'); });
    var n = Math.max.apply(null, parts.map(function (p) { return p.length; }));
    var out = [];
    for (var k = 0; k < n; k++) {
      var prev = null;
      out.push(parts.map(function (p) {
        var v = p[k] == null ? '' : p[k];
        if (k > 0 && v === prev) return '';
        prev = v; return v;
      }));
    }
    return out;
  }
  // spec.flat = label satu tingkat (boleh berisi baris baru), tidak dipecah jadi kategori bertingkat
  function lvOf(spec) { return spec.flat ? spec.labels : levelsOf(spec.labels); }
  var WEEKDAY = ['mon', 'tue', 'wed', 'thu', 'fri', 'sen', 'sel', 'rab', 'kam', 'jum'];
  var WEEKEND = ['sat', 'sun', 'sab', 'min'];
  function fmtAvg(v) { return v.toLocaleString('id-ID', { maximumFractionDigits: 1 }); }
  // Rata-rata per hari kerja vs weekend, hanya untuk grafik batang yang kategorinya hari (Tue/Sen/...).
  function weekAvgSeries(spec, bars) {
    if (!bars.length || spec.pie) return [];
    var days = spec.labels.map(function (l) { return l.split('\n')[0].trim().toLowerCase().slice(0, 3); });
    if (!days.length || !days.every(function (d) { return WEEKDAY.indexOf(d) !== -1 || WEEKEND.indexOf(d) !== -1; })) return [];
    var wd = [], we = [];
    days.forEach(function (d, i) {
      var v = spec.stacked
        ? bars.reduce(function (a, s) { return a + (s.values[i] || 0); }, 0)
        : bars[0].values[i];
      if (v === null || v === undefined) return;
      (WEEKEND.indexOf(d) !== -1 ? we : wd).push(v);
    });
    var avg = function (a) { return a.reduce(function (x, y) { return x + y; }, 0) / a.length; };
    var out = [];
    if (wd.length) { var a1 = avg(wd); out.push({ name: 'Avg Weekday: ' + fmtAvg(a1), type: 'line', dash: true, labels: false, noMarker: true, color: '2E7D32', values: spec.labels.map(function () { return a1; }) }); }
    if (we.length) { var a2 = avg(we); out.push({ name: 'Avg Weekend: ' + fmtAvg(a2), type: 'line', dash: true, labels: false, noMarker: true, color: 'C0392B', values: spec.labels.map(function () { return a2; }) }); }
    return out;
  }

  // ---------- spec -> PPTX ----------
  function newDeck() {
    var pptx = new window.PptxGenJS();
    pptx.layout = 'LAYOUT_WIDE'; // 13.33 x 7.5 in
    return pptx;
  }
  function build(spec) {
    var pptx = newDeck();
    addChartSlide(pptx, spec);
    return pptx;
  }
  // satu slide = satu chart native
  function addChartSlide(pptx, spec) {
    var slide = pptx.addSlide();
    var FONT = 'Calibri';
    var area = { x: 0.4, y: 0.35, w: 12.53, h: 6.8 };
    var base = {
      x: area.x, y: area.y, w: area.w, h: area.h,
      showTitle: !!spec.title, title: spec.title || '', titleFontFace: FONT, titleFontSize: 16, titleColor: '1B2430', titleBold: true,
      showLegend: spec.series.length > 1 || !!spec.pie, legendPos: 'b', legendFontFace: FONT, legendFontSize: 11, legendColor: '425066',
      catAxisLabelFontFace: FONT, catAxisLabelFontSize: 10, catAxisLabelColor: '6B7A8F',
      valAxisLabelFontFace: FONT, valAxisLabelFontSize: 10, valAxisLabelColor: '6B7A8F',
      valGridLine: { color: 'EEF1F4', size: 0.75 }, catGridLine: { style: 'none' },
      dataLabelFontFace: FONT, dataLabelFontSize: 9, dataLabelColor: '2B3A4A',
      valAxisLabelFormatCode: spec.axisFmt || spec.numFmt || '#,##0',
      displayBlanksAs: 'gap',
      catAxisMultiLevelLabels: Array.isArray(lvOf(spec)[0])
    };

    if (spec.pie) {
      var s = spec.series[0];
      var data = [{ name: s.name, labels: spec.labels, values: s.values.map(function (v) { return v == null ? 0 : v; }) }];
      var o = Object.assign({}, base, {
        chartColors: s.colors, holeSize: spec.doughnut ? 55 : undefined,
        showPercent: spec.pie === 'percent', showValue: spec.pie === 'value', showLabel: false, showLegend: true,
        dataLabelColor: 'FFFFFF', dataLabelFontSize: 11, dataLabelFontBold: true,
        dataLabelFormatCode: spec.pie === 'value' ? (spec.numFmt || '0.00"%"') : '0.0%',
        dataBorder: { pt: 2, color: 'FFFFFF' }
      });
      slide.addChart(spec.doughnut ? pptx.charts.DOUGHNUT : pptx.charts.PIE, data, o);
      return;
    }

    function dataOf(list) { return list.map(function (s) { return { name: s.name, labels: lvOf(spec), values: s.values }; }); }
    var bars = spec.series.filter(function (s) { return s.type !== 'line'; });
    var linesP = spec.series.filter(function (s) { return s.type === 'line' && !s.secondary; });
    var linesS = spec.series.filter(function (s) { return s.type === 'line' && s.secondary; });
    weekAvgSeries(spec, bars).forEach(function (a) { linesP.push(a); });
    var fmt = spec.numFmt || '#,##0';
    var hideZero = fmt + ';-' + fmt + ';;';
    var groups = [];

    if (bars.length) groups.push({ type: pptx.charts.BAR, data: dataOf(bars), options: {
      barDir: spec.horizontal ? 'bar' : 'col',
      barGrouping: spec.stacked ? 'stacked' : 'clustered',
      barGapWidthPct: spec.overlap ? 40 : 60,
      barOverlapPct: spec.overlap ? 100 : (spec.stacked ? 100 : 0),
      chartColors: bars.map(function (s) { return s.color; }),
      showValue: bars.some(function (s) { return s.labels !== false; }),
      dataLabelFormatCode: hideZero, dataLabelPosition: spec.stacked ? 'ctr' : 'outEnd',
      dataLabelColor: spec.stacked ? 'FFFFFF' : '2B3A4A'
    } });
    function lineGroup(list, secondary) {
      // satu grup per seri, supaya label per seri bisa dihidupkan/dimatikan sendiri
      list.forEach(function (s) {
        groups.push({ type: pptx.charts.LINE, data: dataOf([s]), options: Object.assign({
          chartColors: [s.color], lineSize: s.dash ? 1.5 : 2.25, lineDash: s.dash ? ['dash'] : ['solid'],
          lineDataSymbol: (s.dash || s.noMarker) ? 'none' : 'circle', lineDataSymbolSize: 6, lineSmooth: false,
          showValue: s.labels !== false, dataLabelFormatCode: secondary ? (spec.secFmt || fmt) : fmt, dataLabelPosition: 't',
          dataLabelColor: s.color
        }, secondary ? { secondaryValAxis: true, secondaryCatAxis: true } : {}) });
      });
    }
    lineGroup(linesP, false);
    lineGroup(linesS, true);

    if (groups.length === 1) {
      slide.addChart(groups[0].type, groups[0].data, Object.assign({}, base, groups[0].options));
    } else {
      var o2 = Object.assign({}, base);
      if (linesS.length) {
        o2.valAxes = [
          { showValAxisTitle: false, valAxisLabelFormatCode: spec.axisFmt || spec.numFmt || '#,##0' },
          { showValAxisTitle: false, valAxisMinVal: 0, valAxisMaxVal: spec.secMax || 100, valAxisLabelFormatCode: spec.secAxisFmt || '0"%"', valGridLine: { style: 'none' } }
        ];
        o2.catAxes = [{ catAxisLabelFontFace: FONT }, { catAxisHidden: true }];
      }
      slide.addChart(groups, o2);
    }
  }

  function fileName(spec) {
    var t = (spec.title || 'grafik').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 60);
    return (t || 'grafik') + '_native.pptx';
  }
  function download(spec) {
    return loadLib().then(function () { return build(spec).writeFile({ fileName: fileName(spec) }); });
  }

  // banyak grafik -> satu file, satu slide per grafik (urutan sesuai array)
  function downloadAll(specs, name) {
    return loadLib().then(function () {
      var pptx = newDeck();
      specs.forEach(function (sp) { addChartSlide(pptx, sp); });
      return pptx.writeFile({ fileName: name || 'grafik_full_native.pptx' });
    });
  }

  window.QRNative = { fromChartJs: fromChartJs, build: build, download: download, downloadAll: downloadAll, hex: hex };
})();
