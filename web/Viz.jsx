import React, { useEffect, useRef } from 'react';

// Small canvas charts for the dark dashboard. Points glow (additive blending) on near-black.
function useCanvas(draw, deps) {
  const cv = useRef(null);
  useEffect(() => {
    const c = cv.current, ctx = c.getContext('2d');
    let raf = 0, alive = true; const t0 = performance.now();
    const loop = (now) => {
      if (!alive) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1), W = c.clientWidth, H = c.clientHeight;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      const more = draw(ctx, W, H, now - t0);
      if (more !== false) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { alive = false; cancelAnimationFrame(raf); };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return cv;
}
const ease = (t) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;

// Vertical dot columns: one dot = `per` people. items: [{label, value(0..1), color}]
export function DotColumns({ items, height = 210, perDot = 0.0025 }) {
  const cv = useCanvas((ctx, W, H, el) => {
    const n = items.length, gap = 14, colW = (W - gap * (n - 1)) / n, cols = Math.max(3, Math.floor(colW / 7)), s = colW / cols;
    const base = H - 34;
    ctx.globalCompositeOperation = 'lighter';
    items.forEach((it, i) => {
      const dots = Math.round(it.value / perDot), x0 = i * (colW + gap), shown = Math.round(dots * ease(el / 900 - i * 0.06));
      ctx.fillStyle = it.color;
      for (let d = 0; d < shown; d++) { const cx = x0 + (d % cols) * s + s / 2, cy = base - Math.floor(d / cols) * s - s / 2; ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.arc(cx, cy, s * 0.32, 0, 6.2832); ctx.fill(); }
    });
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    items.forEach((it, i) => {
      const x = i * (colW + gap) + colW / 2;
      ctx.fillStyle = '#fff'; ctx.font = '600 12px "JetBrains Mono", monospace'; ctx.fillText(`${Math.round(it.value * 100)}%`, x, base + 16);
      ctx.fillStyle = '#8d979a'; ctx.font = '500 10.5px "JetBrains Mono", monospace'; ctx.fillText(it.label, x, base + 30);
    });
    return el < 1600;
  }, [items]);
  return <canvas ref={cv} style={{ width: '100%', height, display: 'block' }} />;
}

// Horizontal dot bars: rows of glowing dots, length = value.
export function DotRows({ items, rowH = 26 }) {
  const height = items.length * rowH + 4;
  const cv = useCanvas((ctx, W, H, el) => {
    const L = 120, R = 56, max = Math.max(...items.map((i) => i.value), 1e-9), s = 6, cols = Math.floor((W - L - R) / s);
    items.forEach((it, i) => {
      const y = i * rowH + rowH / 2, n = Math.round((it.value / max) * cols * ease(el / 900 - i * 0.05));
      ctx.fillStyle = '#c9cfd0'; ctx.font = '500 12.5px Inter, sans-serif'; ctx.textAlign = 'left'; ctx.fillText(it.label, 0, y + 4);
      ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = it.color || '#ff8a3d';
      for (let d = 0; d < n; d++) { ctx.beginPath(); ctx.arc(L + d * s + s / 2, y, 2.1, 0, 6.2832); ctx.fill(); }
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#fff'; ctx.font = '600 12px "JetBrains Mono", monospace'; ctx.textAlign = 'right'; ctx.fillText(it.text ?? `${Math.round(it.value * 100)}%`, W, y + 4);
    });
    return el < 1500;
  }, [items]);
  return <canvas ref={cv} style={{ width: '100%', height, display: 'block' }} />;
}

// Beeswarm of futures: each dot = one simulated future's gain vs doing nothing.
export function Swarm({ values, height = 230, fmt }) {
  const cv = useCanvas((ctx, W, H, el) => {
    if (!values || !values.length) return false;
    const lo = Math.min(0, ...values), hi = Math.max(0, ...values), pad = (hi - lo) * 0.06 || 1;
    const X = (v) => 30 + ((v - (lo - pad)) / (hi - lo + 2 * pad)) * (W - 60), mid = H * 0.5;
    const r = values.length > 300 ? 2.4 : 4.2, step = r * 2.15;
    const sorted = [...values].sort((a, b) => a - b), median = sorted[Math.floor(sorted.length / 2)];
    // zero line = doing nothing
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.setLineDash([4, 5]); ctx.beginPath(); ctx.moveTo(X(0), 18); ctx.lineTo(X(0), H - 30); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#8d979a'; ctx.font = '500 10.5px "JetBrains Mono", monospace'; ctx.textAlign = 'center'; ctx.fillText('DOING NOTHING', X(0), H - 14);
    // pack dots into columns (bins) stacked from the middle out
    const bins = new Map(), shown = Math.round(values.length * Math.min(1, el / 1400));
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < shown; i++) {
      const v = values[i], b = Math.round(X(v) / step), k = bins.get(b) || 0; bins.set(b, k + 1);
      const y = mid + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * step;
      ctx.fillStyle = v >= 0 ? '#ff8a3d' : '#7f8a8d'; ctx.globalAlpha = 0.9;
      ctx.beginPath(); ctx.arc(b * step, y, r, 0, 6.2832); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(X(median), 18); ctx.lineTo(X(median), H - 30); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '600 11px "JetBrains Mono", monospace'; ctx.fillText(`MEDIAN ${fmt(median)}`, X(median), 12);
    return el < 1700;
  }, [values]);
  return <canvas ref={cv} style={{ width: '100%', height, display: 'block' }} />;
}

// Emotion heatmap: rows = feelings, columns = weeks. Each cell is a cluster of glowing dots;
// more dots and hotter colour = the crowd feels it more that week. The current week is outlined.
const HM = [[40, 48, 52], [140, 40, 20], [255, 77, 0], [255, 170, 60], [255, 236, 200]];
const hm = (a) => { const x = Math.min(0.999, Math.max(0, a)) * (HM.length - 1), i = Math.floor(x), t = x - i, A = HM[i], B = HM[i + 1]; return `rgb(${A.map((v, j) => Math.round(v + (B[j] - v) * t)).join(',')})`; };
export function Heatmap({ rows, weeks, current, height = 360 }) {
  const cv = useCanvas((ctx, W, H) => {
    const L = 130, T = 6, B = 26, cw = (W - L) / weeks, ch = (H - T - B) / rows.length;
    ctx.font = '600 11px "JetBrains Mono", monospace'; ctx.textBaseline = 'middle';
    rows.forEach((row, r) => {
      const y0 = T + r * ch;
      ctx.fillStyle = '#c9cfd0'; ctx.textAlign = 'left'; ctx.fillText(row.name.toUpperCase(), 0, y0 + ch / 2);
      for (let w = 0; w < weeks; w++) {
        const v = Math.min(1, Math.max(0, row.values[w] || 0)), x0 = L + w * cw;
        ctx.fillStyle = 'rgba(255,255,255,0.025)'; ctx.fillRect(x0 + 1, y0 + 1, cw - 2, ch - 2);
        const n = Math.round(6 + v * 70);
        ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = hm(0.15 + v * 0.85);
        for (let d = 0; d < n; d++) {
          const hx = Math.sin((r * 97 + w * 31 + d) * 12.9898) * 43758.5453, hy = Math.sin((r * 53 + w * 17 + d) * 78.233) * 12543.1;
          ctx.fillRect(x0 + 3 + (hx - Math.floor(hx)) * (cw - 7), y0 + 3 + (hy - Math.floor(hy)) * (ch - 7), 1.8, 1.8);
        }
        ctx.globalCompositeOperation = 'source-over';
      }
    });
    ctx.textAlign = 'center'; ctx.fillStyle = '#8d979a'; ctx.font = '500 10.5px "JetBrains Mono", monospace';
    for (let w = 0; w < weeks; w++) ctx.fillText(`W${String(w + 1).padStart(2, '0')}`, L + w * cw + cw / 2, H - 10);
    if (current) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.strokeRect(L + (current - 1) * cw + 0.5, T + 0.5, cw - 1, H - T - B - 1); }
    ctx.textBaseline = 'alphabetic';
    return false;
  }, [rows, weeks, current]);
  return <canvas ref={cv} style={{ width: '100%', height, display: 'block' }} />;
}
