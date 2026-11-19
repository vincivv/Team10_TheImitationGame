import React, { useEffect, useRef, useState } from 'react';

// The crowd as a river of dots: one column per week, one dot per person (a sample),
// stacked by what they are on that week. Dots flow from column to column as people change.
const ORDER = [2, 1, 0, 4, 3]; // top to bottom: premium, standard, cheap tier, rival, cancelled
export const STATE_COLORS = ['#8b9396', '#0d1011', '#4b565b', '#ff4d00', '#ffa070'];

export default function River({ frames, nDisp, weeks, labels, height = 460 }) {
  const cv = useRef(null);
  const [t, setT] = useState(weeks);
  const [playing, setPlaying] = useState(true);
  const tRef = useRef(0);

  useEffect(() => {
    if (!frames) return;
    const c = cv.current, ctx = c.getContext('2d');
    const SAMPLE = Math.min(nDisp, 2600), stride = nDisp / SAMPLE;
    const ids = Array.from({ length: SAMPLE }, (_, j) => Math.floor(j * stride));
    const K = labels.length;
    let W = 0, H = 0, dpr = 1, layout = null, raf = 0, alive = true;
    const build = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1); W = c.clientWidth; H = c.clientHeight;
      c.width = W * dpr; c.height = H * dpr;
      const L = 120, R = 70, gapB = 10;
      const colW = (W - L - R) / (weeks + 1);
      const inner = Math.max(6, colW - 10);
      const sp = 3.1, per = Math.max(1, Math.floor(inner / sp));
      const rowsMax = ORDER.reduce((a, k) => a, 0);
      const pos = []; const bands = [];
      // band heights from the largest count each state ever reaches, so bands never jump
      const maxC = new Array(K).fill(0);
      for (let w = 0; w <= weeks; w++) { const cnt = new Array(K).fill(0); ids.forEach((i) => cnt[frames[w * nDisp + i]]++); cnt.forEach((v, k) => (maxC[k] = Math.max(maxC[k], v))); }
      let y = 18; const bandTop = [];
      ORDER.forEach((k) => { bandTop[k] = y; y += Math.ceil(maxC[k] / per) * sp + (maxC[k] ? gapB : 0); });
      const scaleY = Math.min(1, (H - 30) / y);
      for (let w = 0; w <= weeks; w++) {
        const p = new Float32Array(SAMPLE * 2), fill = new Array(K).fill(0);
        ids.forEach((i, j) => {
          const k = frames[w * nDisp + i], n = fill[k]++;
          p[2 * j] = L + w * colW + 5 + (n % per) * sp; p[2 * j + 1] = (bandTop[k] + Math.floor(n / per) * sp) * scaleY + 6;
        });
        pos.push(p);
      }
      ORDER.forEach((k) => bands.push({ k, y: bandTop[k] * scaleY + 6 }));
      layout = { pos, bands, colW, L, rowsMax };
    };
    build();
    const ro = new ResizeObserver(build); ro.observe(c);
    let last = null;
    const draw = (now) => {
      if (!alive) return;
      if (playing) { if (last == null) last = now; tRef.current = Math.min(weeks, tRef.current + (now - last) / 700); last = now; setT((x) => (Math.floor(x) !== Math.floor(tRef.current) || tRef.current === weeks ? tRef.current : x)); if (tRef.current >= weeks) setPlaying(false); }
      else last = null;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      const { pos, bands, colW, L } = layout, tf = tRef.current, w0 = Math.floor(tf), f = tf - w0, e = f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2;
      const paths = STATE_COLORS.map(() => new Path2D());
      for (let w = 0; w <= Math.min(weeks, w0); w++) {
        const A = pos[w];
        for (let j = 0; j < ids.length; j++) { const k = frames[w * nDisp + ids[j]]; paths[k].rect(A[2 * j], A[2 * j + 1], 2.2, 2.2); }
      }
      if (w0 < weeks && f > 0) {
        const A = pos[w0], B = pos[w0 + 1];
        for (let j = 0; j < ids.length; j++) {
          const k = frames[(w0 + 1) * nDisp + ids[j]];
          paths[k].rect(A[2 * j] + (B[2 * j] - A[2 * j]) * e, A[2 * j + 1] + (B[2 * j + 1] - A[2 * j + 1]) * e, 2.2, 2.2);
        }
      }
      paths.forEach((p, k) => { ctx.fillStyle = STATE_COLORS[k]; ctx.fill(p); });
      ctx.font = '500 13px Inter, sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'top';
      bands.forEach(({ k, y }) => { ctx.fillStyle = k >= 3 ? '#ff4d00' : '#0d1011'; ctx.fillText(labels[k], L - 14, y - 2); });
      ctx.textAlign = 'center'; ctx.fillStyle = '#6f777a'; ctx.font = '500 11px Inter, sans-serif'; ctx.textBaseline = 'alphabetic';
      for (let w = 0; w <= weeks; w += 2) ctx.fillText(w === 0 ? 'Start' : `Week ${w}`, L + w * colW + colW / 2, H - 4);
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { alive = false; cancelAnimationFrame(raf); ro.disconnect(); };
  }, [frames, nDisp, weeks, labels, playing]);

  return (
    <div>
      <canvas ref={cv} style={{ width: '100%', height, display: 'block' }} aria-label="Each dot is a person; columns are weeks" />
      <div className="river-ctl">
        <button className="pill-btn" onClick={() => { if (tRef.current >= weeks) tRef.current = 0; setPlaying((p) => !p); }}>{playing ? 'Pause' : tRef.current >= weeks ? 'Replay' : 'Play'}</button>
        <span className="muted">Week {Math.floor(t)} of {weeks}</span>
      </div>
    </div>
  );
}
