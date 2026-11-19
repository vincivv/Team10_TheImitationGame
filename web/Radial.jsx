import React, { useEffect, useRef } from 'react';

// Radial crowd flow. Left arcs: the plan each twin starts on. Right arcs: where they are at week 12.
// Every twin is a glowing point on both rings; a line crosses the circle for each twin who changed,
// drawn at the week they moved and coloured by that week (early = yellow, late = violet).
const START_COL = ['#ffd166', '#ff8a3d', '#ff5d73'];
const END_COL = ['#ffd166', '#ff8a3d', '#ff5d73', '#ff2e1f', '#b07cff'];
const WEEK_COL = (f) => { const stops = [[255, 214, 102], [255, 138, 61], [255, 46, 31], [214, 64, 160], [150, 110, 255]]; const x = Math.min(0.999, Math.max(0, f)) * (stops.length - 1), i = Math.floor(x), t = x - i, a = stops[i], b = stops[i + 1]; return `rgb(${a.map((v, j) => Math.round(v + (b[j] - v) * t)).join(',')})`; };
const rnd = (i) => { const x = Math.sin(i * 91.3458 + 47.123) * 43758.5453; return x - Math.floor(x); };

export default function Radial({ frames, nDisp, weeks, labels, playKey, turning = true, pointSize = 1, links = true, onWeek }) {
  const cv = useRef(null);
  const opts = useRef({});
  opts.current = { turning, pointSize, links, onWeek };

  useEffect(() => {
    const c = cv.current, ctx = c.getContext('2d');
    let raf = 0, alive = true, rot = 0, last = performance.now(), lastWeek = -1;
    const t0 = performance.now();
    let model = null;
    if (frames) {
      const start = new Int8Array(nDisp), end = new Int8Array(nDisp), moved = new Int16Array(nDisp).fill(-1);
      for (let i = 0; i < nDisp; i++) {
        start[i] = Math.min(2, frames[i]); end[i] = frames[weeks * nDisp + i];
        for (let w = 1; w <= weeks; w++) if (frames[w * nDisp + i] !== frames[(w - 1) * nDisp + i]) { moved[i] = w; break; }
      }
      const sCount = [0, 0, 0], eCount = [0, 0, 0, 0, 0];
      for (let i = 0; i < nDisp; i++) { sCount[start[i]]++; eCount[end[i]]++; }
      // arc spans (radians, 0 = right, clockwise): starts on the left half, ends on the right half
      const span = (counts, from, to) => {
        const gap = 0.035, total = counts.reduce((a, b) => a + b, 0) || 1, usable = (to - from) - gap * (counts.length - 1);
        let a = from; return counts.map((n) => { const s = a, e = a + usable * (n / total); a = e + gap; return [s, e]; });
      };
      const sArcs = span(sCount, Math.PI * 0.62, Math.PI * 1.38);
      // end arcs, top to bottom: the losses first (cancelled, rival) where there is room for their labels, then the kept plans
      const EORDER = [3, 4, 0, 1, 2], ord = span(EORDER.map((k) => eCount[k]), -Math.PI * 0.42, Math.PI * 0.4), eArcs = [];
      EORDER.forEach((k, j) => { eArcs[k] = ord[j]; });
      const sRank = [0, 0, 0], eRank = [0, 0, 0, 0, 0];
      const pts = new Float32Array(nDisp * 4);
      for (let i = 0; i < nDisp; i++) {
        const s = start[i], e = end[i];
        const [s0, s1] = sArcs[s], [e0, e1] = eArcs[e];
        pts[4 * i] = s0 + (s1 - s0) * ((sRank[s]++ + 0.5) / Math.max(1, sCount[s]));
        pts[4 * i + 1] = e0 + (e1 - e0) * ((eRank[e]++ + 0.5) / Math.max(1, eCount[e]));
        pts[4 * i + 2] = rnd(i); pts[4 * i + 3] = rnd(i + 7e4);
      }
      const movers = []; for (let i = 0; i < nDisp; i++) if (moved[i] > 0) movers.push(i);
      const lineSet = movers.filter((_, j) => j % Math.max(1, Math.ceil(movers.length / 420)) === 0);
      model = { start, end, moved, sArcs, eArcs, sCount, eCount, pts, lineSet, movers };
    }

    const draw = (now) => {
      if (!alive) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1), W = c.clientWidth, H = c.clientHeight;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
      const O = opts.current;
      if (O.turning) rot += (now - last) * 0.000018; last = now;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#07090a'; ctx.fillRect(0, 0, W, H);
      const narrow = W < 700, free = narrow ? W : Math.max(320, W - 340), cx = narrow ? W / 2 : free / 2 + 10, cy = H * (narrow ? 0.5 : 0.45), R = Math.min(free * (narrow ? 0.19 : 0.32), H * 0.31);
      // faint guides
      ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.lineWidth = 1;
      for (const f of [0.35, 0.6, 0.85, 1.12]) { ctx.beginPath(); ctx.arc(cx, cy, R * f, 0, 6.2832); ctx.stroke(); }
      if (!model) {
        const a = (now / 900) % 6.2832;
        ctx.strokeStyle = 'rgba(255,138,61,0.6)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, R * 0.6, a, a + 1.2); ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = '500 12px "JetBrains Mono", monospace'; ctx.textAlign = 'center';
        ctx.fillText('IMITATING 12,000 TWINS…', cx, cy + 4);
        raf = requestAnimationFrame(draw); return;
      }
      const tw = Math.min(weeks, (now - t0) / 650); // weeks elapsed in the replay
      const wk = Math.floor(tw);
      if (wk !== lastWeek) { lastWeek = wk; O.onWeek && O.onWeek(wk); }
      const { pts, start, end, moved, sArcs, eArcs, sCount, eCount, lineSet } = model;
      const pos = (ang, ring, jitter) => { const r = R * (ring + (jitter - 0.5) * 0.11); return [cx + Math.cos(ang + rot) * r, cy + Math.sin(ang + rot) * r]; };
      ctx.globalCompositeOperation = 'lighter';
      // links
      if (O.links) {
        for (const i of lineSet) {
          const w = moved[i]; if (tw < w - 1) continue;
          const prog = Math.min(1, (tw - (w - 1)) / 1.1);
          const [x0, y0] = pos(pts[4 * i], 0.9, pts[4 * i + 2]), [x1, y1] = pos(pts[4 * i + 1], 0.9, pts[4 * i + 3]);
          const mx = cx + (rnd(i + 3) - 0.5) * R * 0.5, my = cy + (rnd(i + 5) - 0.5) * R * 0.5;
          ctx.strokeStyle = WEEK_COL((w - 1) / Math.max(1, weeks - 1)); ctx.globalAlpha = 0.3; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(x0, y0);
          const steps = 18, n = Math.max(1, Math.round(steps * prog));
          for (let s = 1; s <= n; s++) { const t = s / steps, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, d = t * t; ctx.lineTo(a * x0 + b * mx + d * x1, a * y0 + b * my + d * y1); }
          ctx.stroke();
        }
      }
      // points: start ring (dim once a person has left it) and end ring (lit once they arrive)
      const ps = 1.25 * O.pointSize;
      const sPaths = START_COL.map(() => new Path2D()), sDim = START_COL.map(() => new Path2D()), ePaths = END_COL.map(() => new Path2D());
      for (let i = 0; i < pts.length / 4; i++) {
        const gone = moved[i] > 0 && tw >= moved[i];
        const [x0, y0] = pos(pts[4 * i], 1, pts[4 * i + 2]);
        (gone ? sDim : sPaths)[start[i]].rect(x0, y0, ps, ps);
        const arrived = moved[i] < 0 || tw >= moved[i];
        if (arrived) { const [x1, y1] = pos(pts[4 * i + 1], 1, pts[4 * i + 3]); ePaths[end[i]].rect(x1, y1, ps, ps); }
      }
      ctx.globalAlpha = 0.85; sPaths.forEach((p, k) => { ctx.fillStyle = START_COL[k]; ctx.fill(p); });
      ctx.globalAlpha = 0.18; sDim.forEach((p, k) => { ctx.fillStyle = START_COL[k]; ctx.fill(p); });
      ctx.globalAlpha = 0.9; ePaths.forEach((p, k) => { ctx.fillStyle = END_COL[k]; ctx.fill(p); });
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      // boxed labels
      const label = (ang, text, col, far = 1.2, dx = 0) => {
        const x = cx + Math.cos(ang + rot) * R * far + dx, y = cy + Math.sin(ang + rot) * R * far;
        ctx.font = '600 11px "JetBrains Mono", monospace'; const w = ctx.measureText(text).width + 14;
        ctx.fillStyle = 'rgba(7,9,10,0.9)'; ctx.fillRect(x - w / 2, y - 10, w, 20);
        ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.strokeRect(x - w / 2 + 0.5, y - 9.5, w - 1, 19);
        ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y + 0.5); ctx.textBaseline = 'alphabetic';
      };
      sArcs.forEach(([a, b], k) => sCount[k] && label((a + b) / 2, `${labels[k].toUpperCase()} · ${sCount[k].toLocaleString()}`, 'rgba(255,255,255,0.55)'));
      eArcs.forEach(([a, b], k) => {
        if (!eCount[k]) return;
        let n = 0; for (let i = 0; i < pts.length / 4; i++) if (end[i] === k && (moved[i] < 0 || tw >= moved[i])) n++;
        label((a + b) / 2, `${(k < 3 ? 'KEPT ' : '') + labels[k].toUpperCase()} · ${n.toLocaleString()}`, k >= 3 ? END_COL[k] : 'rgba(255,255,255,0.55)', 1.2, k === 3 ? -70 : k === 4 ? 70 : 0);
      });
      // centre readout
      let movedNow = 0; for (const i of model.movers) if (tw >= moved[i]) movedNow++;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.32); g.addColorStop(0, 'rgba(7,9,10,0.92)'); g.addColorStop(1, 'rgba(7,9,10,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R * 0.32, 0, 6.2832); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = '900 46px "Doto", monospace';
      ctx.fillText(`W${String(wk).padStart(2, '0')}`, cx, cy - 4);
      ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = '500 11px "JetBrains Mono", monospace';
      ctx.fillText(`${movedNow.toLocaleString()} TWINS MOVED`, cx, cy + 22);
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { alive = false; cancelAnimationFrame(raf); };
  }, [frames, nDisp, weeks, labels, playKey]);

  return <canvas ref={cv} style={{ width: '100%', height: '100%', display: 'block' }} aria-label="Radial flow of 10,000 synthetic customers from their starting plan to where they end up" />;
}
