import React, { useEffect, useRef, useState } from 'react';

// 10,000 people, one dot each, grouped by their state each week (layout adapted from app/main.js).
// Dots that change state glow orange while they move: that's the ripple of the decision.
const GA = Math.PI * (3 - Math.sqrt(5));
const H = 440;

export default function Stage({ data, colors, labels, countLabel, onWeek, onPick, selected }) {
  const cv = useRef(null);
  const st = useRef({ t: 0, playing: false, layouts: [], centers: [], counts: [], W: 0, dpr: 1, token: 0 });
  const [week, setWeek] = useState(0);
  const [playing, setPlaying] = useState(false);
  const weeks = data ? data.weeks : 12;

  // build layouts whenever the run or size changes
  useEffect(() => {
    const s = st.current;
    const build = () => {
      const c = cv.current; if (!c) return;
      s.dpr = Math.min(2, window.devicePixelRatio || 1);
      s.W = c.clientWidth; c.width = s.W * s.dpr; c.height = (c.clientHeight || H) * s.dpr; s.H = c.clientHeight || H;
      if (!data) { draw(); return; }
      const { frames, nDisp } = data, K = labels.length;
      s.counts = []; const maxC = new Array(K).fill(1);
      for (let t = 0; t <= data.weeks; t++) {
        const cnt = new Array(K).fill(0);
        for (let i = 0; i < nDisp; i++) cnt[frames[t * nDisp + i]]++;
        s.counts.push(cnt); cnt.forEach((v, k) => (maxC[k] = Math.max(maxC[k], v)));
      }
      let sp = 3.2;
      const fit = () => { const r = maxC.map((v) => sp * Math.sqrt(v) + 4); return { r, w: r.reduce((a, b) => a + 2 * b, 0) + 26 * (K - 1), h: 2 * Math.max(...r) }; };
      while ((fit().w > s.W - 110 || fit().h > s.H - 150) && sp > 0.6) sp -= 0.05;
      const { r, w } = fit();
      let x = (s.W - w) / 2;
      s.centers = r.map((rk) => { const cc = { x: x + rk, y: (s.H - 40) / 2 + 34, r: rk }; x += 2 * rk + 26; return cc; });
      const arrive = new Int16Array(nDisp);
      s.layouts = [];
      for (let t = 0; t <= data.weeks; t++) {
        const pos = new Float32Array(nDisp * 2);
        const members = Array.from({ length: K }, () => []);
        for (let i = 0; i < nDisp; i++) { const v = frames[t * nDisp + i]; if (t > 0 && frames[(t - 1) * nDisp + i] !== v) arrive[i] = t; members[v].push(i); }
        members.forEach((m, k) => {
          m.sort((a, b) => arrive[a] - arrive[b] || a - b);
          m.forEach((i, rank) => { const rr = sp * Math.sqrt(rank + 0.5), th = rank * GA; pos[2 * i] = s.centers[k].x + rr * Math.cos(th); pos[2 * i + 1] = s.centers[k].y + rr * Math.sin(th); });
        });
        s.layouts.push(pos);
      }
      draw();
    };
    build();
    const ro = new ResizeObserver(build);
    ro.observe(cv.current);
    if (data) { s.t = 0; play(); }
    return () => { ro.disconnect(); s.token++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  useEffect(() => { draw(); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps

  function draw() {
    const s = st.current, c = cv.current; if (!c) return;
    const ctx = c.getContext('2d');
    ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
    ctx.clearRect(0, 0, s.W, s.H);
    if (!data || !s.layouts.length) return;
    const { frames, nDisp } = data;
    const tf = s.t, t0 = Math.floor(tf), t1 = Math.min(data.weeks, t0 + 1), a = tf - t0;
    const e = a < 0.5 ? 2 * a * a : 1 - (-2 * a + 2) ** 2 / 2;
    const A = s.layouts[t0], B = s.layouts[t1], cur = Math.round(tf);
    const paths = colors.map(() => new Path2D());
    const halo = new Path2D();
    for (let i = 0; i < nDisp; i++) {
      const k = frames[cur * nDisp + i];
      const x = A[2 * i] + (B[2 * i] - A[2 * i]) * e, y = A[2 * i + 1] + (B[2 * i + 1] - A[2 * i + 1]) * e;
      paths[k].moveTo(x + 1.15, y); paths[k].arc(x, y, 1.15, 0, 6.2832);
      if (t1 !== t0 && frames[t0 * nDisp + i] !== frames[t1 * nDisp + i] && a > 0.02 && a < 0.98) { halo.moveTo(x + 4, y); halo.arc(x, y, 4, 0, 6.2832); }
    }
    ctx.fillStyle = 'rgba(255,77,0,0.22)'; ctx.fill(halo);
    paths.forEach((p, k) => { ctx.fillStyle = colors[k]; ctx.fill(p); });
    if (selected != null) {
      const i = selected, x = A[2 * i] + (B[2 * i] - A[2 * i]) * e, y = A[2 * i + 1] + (B[2 * i + 1] - A[2 * i + 1]) * e;
      ctx.strokeStyle = '#ff4d00'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 8, 0, 6.2832); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + 8, y - 8); ctx.lineTo(x + 26, y - 26); ctx.stroke();
    }
    const cnt = s.counts[cur];
    ctx.textAlign = 'center';
    s.centers.forEach((cn, k) => {
      ctx.fillStyle = '#0d1011'; ctx.font = '600 11px "JetBrains Mono", monospace';
      ctx.fillText(labels[k].toUpperCase(), cn.x, s.H - 26);
      ctx.fillStyle = colors[k] === '#0d1011' ? '#0d1011' : colors[k];
      ctx.font = '700 12px "JetBrains Mono", monospace';
      ctx.fillText(countLabel(k, cur, cnt[k] / nDisp), cn.x, s.H - 10);
    });
  }

  function setT(t) {
    const s = st.current;
    s.t = Math.max(0, Math.min(weeks, t));
    draw();
    const w = Math.round(s.t);
    setWeek((old) => (old !== w ? (onWeek && onWeek(w), w) : old));
  }

  function play() {
    const s = st.current;
    if (s.t >= weeks) s.t = 0;
    const token = ++s.token; s.playing = true; setPlaying(true);
    let last = null;
    const step = (now) => {
      if (token !== s.token) return;
      if (last === null) last = now;
      const t = Math.min(weeks, s.t + (now - last) / 620); last = now;
      setT(t);
      if (t >= weeks) { s.playing = false; setPlaying(false); return; }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function pause() { const s = st.current; s.token++; s.playing = false; setPlaying(false); }

  function pick(ev) {
    const s = st.current; if (!data || !s.layouts.length) return;
    const r = cv.current.getBoundingClientRect(), mx = ev.clientX - r.left, my = ev.clientY - r.top;
    const P = s.layouts[Math.round(s.t)]; let best = -1, bd = 80;
    for (let i = 0; i < data.nDisp; i++) { const dx = P[2 * i] - mx, dy = P[2 * i + 1] - my, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = i; } }
    if (best >= 0) onPick(best);
  }

  return (
    <div className="stage-wrap paper">
      <canvas ref={cv} style={{ height: H }} onClick={pick} aria-label="Simulated population, one dot per person" />
      <div className="stage-hud">
        <div className="week">W{String(week).padStart(2, '0')}<small>WEEK {week} OF {weeks}</small></div>
        <div className="label" style={{ textAlign: 'right' }}>Each dot is one synthetic person<br />click a dot to meet them</div>
      </div>
      {!data && <div className="booting">Booting engine · building 12,000 households…</div>}
      <div className="scrub">
        <button onClick={() => (playing ? pause() : play())} aria-label={playing ? 'Pause' : 'Play'}>{playing ? '❚❚' : week >= weeks ? '↺' : '▶'}</button>
        <input type="range" min="0" max={weeks} step="0.01" value={week} aria-label="Week"
          onChange={(e) => { pause(); setT(+e.target.value); }} />
      </div>
    </div>
  );
}
