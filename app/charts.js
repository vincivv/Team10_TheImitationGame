// Small hand-rolled SVG charts (no dependencies).
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); parent?.appendChild(e); return e; };

function niceTicks(lo, hi, n = 4) {
  const span = hi - lo || 1;
  const step0 = span / n, mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) || step0;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}

/**
 * fan(container, { x: [labels], bands: [{p10,p50,p90,color,label}], lines: [{values,color,dash,label}], fmt, ref, yMin, yMax, xLabel })
 */
export function fan(container, o) {
  container.innerHTML = '';
  const W = 520, H = 210, L = 52, R = 12, T = 12, B = 26;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img' }, container);
  const all = [];
  for (const b of o.bands || []) all.push(...b.p10, ...b.p90);
  for (const l of o.lines || []) all.push(...l.values.filter((v) => v != null));
  if (o.ref != null) all.push(o.ref);
  let lo = o.yMin ?? Math.min(...all), hi = o.yMax ?? Math.max(...all);
  if (lo === hi) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.08; lo -= o.yMin != null ? 0 : pad; hi += pad;
  const n = o.x.length;
  const X = (i) => L + (i * (W - L - R)) / Math.max(1, n - 1);
  const Y = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  for (const v of niceTicks(lo, hi)) {
    el('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), class: 'grid' }, svg);
    el('text', { x: L - 6, y: Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, svg).textContent = o.fmt ? o.fmt(v) : v;
  }
  o.x.forEach((lab, i) => { if (n <= 14 || i % Math.ceil(n / 12) === 0) el('text', { x: X(i), y: H - 8, class: 'tick', 'text-anchor': 'middle' }, svg).textContent = lab; });
  if (o.ref != null) {
    el('line', { x1: L, x2: W - R, y1: Y(o.ref), y2: Y(o.ref), class: 'ref' }, svg);
    if (o.refLabel) el('text', { x: W - R - 2, y: Y(o.ref) - 4, class: 'tick', 'text-anchor': 'end' }, svg).textContent = o.refLabel;
  }
  for (const b of o.bands || []) {
    const top = b.p90.map((v, i) => `${X(i)},${Y(v)}`), bot = b.p10.map((v, i) => `${X(i)},${Y(v)}`).reverse();
    el('polygon', { points: [...top, ...bot].join(' '), fill: b.color, opacity: 0.18 }, svg);
    el('polyline', { points: b.p50.map((v, i) => `${X(i)},${Y(v)}`).join(' '), fill: 'none', stroke: b.color, 'stroke-width': 2.2 }, svg);
  }
  for (const l of o.lines || []) {
    const pts = l.values.map((v, i) => (v == null ? null : `${X(i)},${Y(v)}`)).filter(Boolean);
    if (l.dots) l.values.forEach((v, i) => v != null && el('circle', { cx: X(i), cy: Y(v), r: 4.5, fill: l.color, stroke: 'var(--bg)', 'stroke-width': 1.5 }, svg));
    else el('polyline', { points: pts.join(' '), fill: 'none', stroke: l.color, 'stroke-width': l.width || 1.6, 'stroke-dasharray': l.dash || '' }, svg);
  }
  const leg = document.createElement('div');
  leg.className = 'legend';
  for (const b of o.bands || []) leg.insertAdjacentHTML('beforeend', `<span><i style="background:${b.color}"></i>${b.label}</span>`);
  for (const l of o.lines || []) if (l.label) leg.insertAdjacentHTML('beforeend', `<span><i class="${l.dots ? 'dot' : l.dash ? 'dash' : ''}" style="background:${l.color}"></i>${l.label}</span>`);
  container.appendChild(leg);
}

/** Quantile dotplot: each dot is an equal share of simulated futures. series: [{label, color, values}] */
export function dotplot(container, { series, ref, refLabel, fmt = (v) => v }) {
  container.innerHTML = '';
  const W = 520, L = 12, R = 12, r = 3.2, step = 2 * r + 0.8;
  const all = series.flatMap((s) => s.values).concat(ref ?? []);
  let lo = Math.min(...all), hi = Math.max(...all);
  if (lo === hi) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.05; lo -= pad; hi += pad;
  const X = (v) => L + ((v - lo) / (hi - lo)) * (W - L - R);
  const lanes = series.map((s) => {
    const stacks = new Map();
    const dots = s.values.map((v) => { const bin = Math.round(X(v) / step), y = stacks.get(bin) || 0; stacks.set(bin, y + 1); return { x: bin * step, y }; });
    return { ...s, dots, height: Math.max(...stacks.values()) * step + 26 };
  });
  const H = lanes.reduce((a, l) => a + l.height, 0) + 28;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': 'Distribution of net gain across simulated futures' }, container);
  let top = 0;
  for (const lane of lanes) {
    el('text', { x: L, y: top + 13, class: 'dot-label' }, svg).textContent = lane.label;
    const base = top + lane.height - 5;
    for (const d of lane.dots) el('circle', { cx: d.x, cy: base - d.y * step - r, r, fill: lane.color }, svg);
    el('line', { x1: L, x2: W - R, y1: base + 1, y2: base + 1, class: 'grid' }, svg);
    top += lane.height;
  }
  for (const v of niceTicks(lo, hi)) el('text', { x: X(v), y: H - 8, class: 'tick', 'text-anchor': 'middle' }, svg).textContent = fmt(v);
  if (ref != null) {
    el('line', { x1: X(ref), x2: X(ref), y1: 16, y2: top + 2, class: 'ref' }, svg);
    if (refLabel) el('text', { x: X(ref) + 4, y: 28, class: 'tick' }, svg).textContent = refLabel;
  }
}

/** Horizontal paired bars: rows [{label, a, b}] with a = scenario, b = baseline (0..1). */
export function bars(container, rows, { fmt = (v) => `${(v * 100).toFixed(1)}%`, aLabel = 'With plan', bLabel = 'No change' } = {}) {
  const max = Math.max(...rows.map((r) => Math.max(r.a, r.b)), 1e-6);
  container.innerHTML = rows.map((r) => `
    <div class="bar-row"><div class="bar-label">${r.label}</div>
      <div class="bar-track"><div class="bar b" style="width:${(100 * r.b) / max}%"></div><div class="bar a" style="width:${(100 * r.a) / max}%"></div></div>
      <div class="bar-val">${fmt(r.a)} <span class="muted">vs ${fmt(r.b)}</span></div></div>`).join('') +
    `<div class="legend"><span><i style="background:var(--accent)"></i>${aLabel}</span><span><i style="background:var(--line-strong)"></i>${bLabel}</span></div>`;
}
