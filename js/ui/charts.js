/* =========================================================
   Tonearm — küçük grafik bileşenleri (HTML + SVG, bağımlılıksız)
   Tek seri, tek eksen; her işaret data-tip ile hover etiketi taşır.
   ========================================================= */
(function (TA) {
  'use strict';
  const { esc, num } = TA.u;
  const charts = (TA.charts = {});

  function nice(max, ticks) {
    if (!(max > 0)) return { max: 1, step: 1 };
    const raw = max / (ticks || 4);
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const n = raw / mag;
    const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag;
    return { max: Math.ceil(max / step) * step, step };
  }
  function grid(nm, fmt) {
    let s = '<div class="chart__grid" aria-hidden="true">';
    for (let v = 0; v <= nm.max + 1e-9; v += nm.step)
      s += `<span style="bottom:${((v / nm.max) * 100).toFixed(2)}%"><em>${fmt(v)}</em></span>`;
    return s + '</div>';
  }
  function xAxis(data, every) {
    return `<div class="chart__x" aria-hidden="true">${data
      .map((d, i) => `<span>${i % every === 0 || i === data.length - 1 ? esc(d.label) : ''}</span>`)
      .join('')}</div>`;
  }

  /* Dikey çubuk grafik — [{label, value, tip}] */
  charts.bars = (data, o) => {
    o = o || {};
    const fmt = o.fmt || num;
    const nm = nice(Math.max(0, ...data.map((d) => d.value)));
    const every = o.labelEvery || Math.max(1, Math.ceil(data.length / 12));
    return `<div class="chart" style="--h:${o.height || 220}px" role="img" aria-label="${esc(o.label || 'Bar chart')}">
      <div class="chart__plot">${grid(nm, fmt)}
        <div class="chart__cols">${data
          .map((d) => `<div class="chart__col" data-tip="${esc(d.tip || d.label + ' · ' + fmt(d.value))}"><i style="height:${((d.value / nm.max) * 100).toFixed(2)}%"></i></div>`)
          .join('')}</div>
      </div>${xAxis(data, every)}</div>`;
  };

  /* Çizgi + alan grafiği — [{label, value, tip}] */
  charts.line = (data, o) => {
    o = o || {};
    const fmt = o.fmt || num;
    const nm = nice(Math.max(0, ...data.map((d) => d.value)));
    const n = data.length;
    const W = 1000, H = 100;
    const x = (i) => (i + 0.5) * (W / n);
    const y = (v) => H - (v / nm.max) * H;
    const pts = data.map((d, i) => `${x(i).toFixed(1)},${y(d.value).toFixed(2)}`);
    const line = 'M' + pts.join(' L');
    const area = `M${x(0).toFixed(1)},${H} L${pts.join(' L')} L${x(n - 1).toFixed(1)},${H} Z`;
    const every = o.labelEvery || Math.max(1, Math.ceil(n / 12));
    return `<div class="chart chart--line" style="--h:${o.height || 200}px" role="img" aria-label="${esc(o.label || 'Line chart')}">
      <div class="chart__plot">${grid(nm, fmt)}
        <svg class="chart__svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path class="chart__area" d="${area}"/><path class="chart__line" d="${line}" vector-effect="non-scaling-stroke"/></svg>
        <div class="chart__cols chart__cols--hit">${data
          .map((d) => `<div class="chart__col" data-tip="${esc(d.tip || d.label + ' · ' + fmt(d.value))}"><b style="bottom:${((d.value / nm.max) * 100).toFixed(2)}%"></b></div>`)
          .join('')}</div>
      </div>${xAxis(data, every)}</div>`;
  };

  /* Yatay sıralı çubuklar — [{label, value, href}] */
  charts.hbars = (data, o) => {
    o = o || {};
    const fmt = o.fmt || num;
    if (!data.length) return '<p class="faint mono">No data</p>';
    const max = Math.max(1, ...data.map((d) => d.value));
    return `<div class="hbars">${data
      .map((d, i) => {
        const tag = d.href ? 'a' : 'div';
        return `<${tag} class="hbar"${d.href ? ` href="${d.href}"` : ''} data-tip="${esc(d.label + ' · ' + fmt(d.value) + (o.unit ? ' ' + o.unit : ''))}">
          <span class="hbar__n mono">${TA.u.two(i + 1)}</span>
          <span class="hbar__label">${esc(d.label)}</span>
          <span class="hbar__track"><i style="width:${((d.value / max) * 100).toFixed(2)}%"></i></span>
          <span class="hbar__val mono">${fmt(d.value)}</span>
        </${tag}>`;
      })
      .join('')}</div>`;
  };
})(window.TA);
