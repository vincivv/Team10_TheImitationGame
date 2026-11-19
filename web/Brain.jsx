import React, { useEffect, useMemo, useRef, useState } from 'react';

// A rotating brain made of dots. Regions light up with the crowd's weekly state from the engine.
// Where a region sits is a visual metaphor; how bright it is comes from the simulation.
// cool grey at rest → ember → orange → white-hot when a region is active
const STOPS = [[52, 62, 68], [140, 40, 20], [255, 77, 0], [255, 170, 60], [255, 236, 200]];
const ramp = (a) => { const x = Math.min(0.999, a) * (STOPS.length - 1), i = Math.floor(x), t = x - i, A = STOPS[i], B = STOPS[i + 1]; return `rgb(${A.map((v, j) => Math.round(v + (B[j] - v) * t)).join(',')})`; };
const RAMP = Array.from({ length: 9 }, (_, k) => ramp(k / 8));
const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

export const REGIONS = [
  { key: 'notice', name: 'Notice', line: 'Saw the email, the bill, the news' },
  { key: 'fair', name: 'Is this fair?', line: 'Judges the reason for the hike' },
  { key: 'anger', name: 'Anger', line: 'Spikes, then fades week by week' },
  { key: 'pain', name: 'Price pain', line: 'Losses hurt twice as much as gains' },
  { key: 'habit', name: 'Habit', line: 'Holds people in place' },
];

function buildBrain() {
  const pts = [];
  let i = 0;
  // two hemispheres with folds
  while (pts.length < 6200) {
    i++;
    const u = rnd(i), v = rnd(i + 9999), side = rnd(i + 555) < 0.5 ? -1 : 1;
    const th = 2 * Math.PI * u, ph = Math.acos(2 * v - 1);
    let x = Math.sin(ph) * Math.cos(th), y = Math.cos(ph), z = Math.sin(ph) * Math.sin(th);
    const fold = 1 + 0.06 * Math.sin(11 * th + 4 * ph) * Math.cos(9 * ph + 2 * th);
    x = side * 0.36 + x * 0.42 * fold; y = y * 0.5 * fold; z = z * 0.95 * fold;
    if (side * x < 0.02) continue;            // the gap between hemispheres
    if (y < -0.3) y = -0.3 + (y + 0.3) * 0.35;  // flatter underside
    if (y < -0.12 && z < -0.4) continue;        // room for the cerebellum
    pts.push({ x, y: y + 0.08, z, part: 'cortex' });
  }
  // cerebellum with fine stripes
  for (let n = 0; pts.length < 7600 && n < 40000; n++) {
    const u = rnd(n + 7e4), v = rnd(n + 9e4), th = 2 * Math.PI * u, ph = Math.acos(2 * v - 1);
    const x = Math.sin(ph) * Math.cos(th) * 0.4, y = -0.24 + Math.cos(ph) * 0.15, z = -0.6 + Math.sin(ph) * Math.sin(th) * 0.24;
    if (Math.sin(y * 90) < -0.2) continue;
    pts.push({ x, y, z, part: 'cereb' });
  }
  // brainstem
  for (let n = 0; n < 160; n++) { const a = rnd(n + 3e5) * 6.283, h = rnd(n + 4e5); pts.push({ x: Math.cos(a) * 0.09, y: -0.3 - h * 0.24, z: -0.3 + Math.sin(a) * 0.09, part: 'stem' }); }
  // assign regions
  for (const p of pts) {
    if (p.part !== 'cortex') { p.r = p.part === 'cereb' ? 'habit' : null; continue; }
    if (p.z > 0.42 && p.y > -0.12) p.r = 'fair';
    else if (p.z < -0.42) p.r = 'notice';
    else if (p.y < -0.06 && Math.abs(p.x) > 0.42) p.r = 'anger';
    else if (Math.abs(p.y) < 0.2 && Math.abs(p.x) > 0.6) p.r = 'pain';
    else if (p.y > 0.42) p.r = 'habit';
    else p.r = null;
  }
  return pts;
}

export default function Brain({ heat, size = 520 }) {
  const cv = useRef(null);
  const pts = useMemo(buildBrain, []);
  const rot = useRef({ a: 0.6, b: -0.25, drag: null, auto: true });
  const heatRef = useRef(heat);
  heatRef.current = heat;

  useEffect(() => {
    const c = cv.current, ctx = c.getContext('2d');
    let raf = 0, alive = true, last = performance.now();
    const draw = (now) => {
      if (!alive) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1), W = c.clientWidth, H = c.clientHeight;
      if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
      const R = rot.current; if (R.auto && !R.drag) R.a += (now - last) / 6000; last = now;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      const ca = Math.cos(R.a), sa = Math.sin(R.a), cb = Math.cos(R.b), sb = Math.sin(R.b);
      const S = Math.min(W, H) * 0.5, cx = W / 2, cy = H * 0.46, D = 3.2;
      const hv = heatRef.current || {};
      const paths = RAMP.map(() => [new Path2D(), new Path2D(), new Path2D()]);
      const cen = {};
      const pulse = 0.85 + 0.15 * Math.sin(now / 300);
      for (const p of pts) {
        const x1 = p.x * ca - p.z * sa, z1 = p.x * sa + p.z * ca;
        const y2 = p.y * cb - z1 * sb, z2 = p.y * sb + z1 * cb;
        const f = D / (D - z2), X = cx + x1 * S * f, Y = cy - y2 * S * f;
        const h = p.r ? Math.min(1, (hv[p.r] || 0) * (p.r === 'habit' ? 0.35 : pulse)) : 0;
        const depth = z2 > 0.25 ? 0 : z2 > -0.25 ? 1 : 2;
        const r = (p.part === 'stem' ? 1.1 : 1.35) * f;
        const path = paths[Math.round(h * 8)][depth];
        if (p.r) { const acc = (cen[p.r] ||= [0, 0, 0]); acc[0] += X; acc[1] += Y; acc[2]++; }
        path.moveTo(X + r, Y); path.arc(X, Y, r, 0, 6.2832);
      }
      ctx.globalCompositeOperation = 'lighter';
      [2, 1, 0].forEach((d) => { ctx.globalAlpha = [0.95, 0.6, 0.28][d]; paths.forEach((ps, k) => { ctx.fillStyle = RAMP[k]; ctx.fill(ps[d]); }); });
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      // boxed labels with leader lines, pushed outward from the centre of the brain
      const NAMES = { notice: 'NOTICE', fair: 'IS THIS FAIR?', anger: 'ANGER', pain: 'PRICE PAIN', habit: 'HABIT' };
      Object.entries(cen).forEach(([k, [sx, sy, n]]) => {
        const x = sx / n, y = sy / n, dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1;
        const lx = x + (dx / d) * S * 0.42, ly = y + (dy / d) * S * 0.3;
        const val = Math.round(Math.min(1, hv[k] || 0) * 100), text = `${NAMES[k]} · ${val}`;
        ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(lx, ly); ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 2.5, 0, 6.2832); ctx.fill();
        ctx.font = '600 11px "JetBrains Mono", monospace'; const w = ctx.measureText(text).width + 14;
        const bx = lx - w / 2, by = ly - 10;
        ctx.fillStyle = 'rgba(7,9,10,0.92)'; ctx.fillRect(bx, by, w, 20);
        ctx.strokeStyle = k === 'habit' ? 'rgba(255,255,255,0.5)' : `rgba(255,${Math.round(170 - val)},60,0.9)`; ctx.strokeRect(bx + 0.5, by + 0.5, w - 1, 19);
        ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, lx, ly + 0.5); ctx.textBaseline = 'alphabetic';
      });
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { alive = false; cancelAnimationFrame(raf); };
  }, [pts]);

  const down = (e) => { rot.current.drag = { x: e.clientX, y: e.clientY, a: rot.current.a, b: rot.current.b }; rot.current.auto = false; };
  const move = (e) => { const d = rot.current.drag; if (!d) return; rot.current.a = d.a + (e.clientX - d.x) / 160; rot.current.b = Math.max(-1.2, Math.min(1.2, d.b + (e.clientY - d.y) / 200)); };
  const up = () => { rot.current.drag = null; };
  return <canvas ref={cv} style={{ width: '100%', height: size, display: 'block', cursor: 'grab', touchAction: 'none' }}
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} aria-label="A brain made of dots; drag to turn it" />;
}
