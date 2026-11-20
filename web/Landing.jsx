import React, { useEffect, useRef, useState } from 'react';
import { LOGOS } from './logos.js';
import convergeIcon from './assets/converge.png';
import antennaIcon from './assets/antenna.png';
import slideUrl from './assets/slides/Team10-slide.pdf?url';
import deckUrl from './assets/slides/TheImitationGame-Demo.pptx?url';

export function BrandLogo({ name, size = 26 }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true"><path d={LOGOS[name]} /></svg>;
}

// Landing: hero (the name in dots), then problem → how it works → proof → payoff.
// Every section is one animated picture and a few words.
const INK = [13, 16, 17];
const ORANGE = [255, 77, 0];
const mix = (a) => `rgb(${INK.map((v, j) => Math.round(v + (ORANGE[j] - v) * a)).join(',')})`;
const RAMP = Array.from({ length: 6 }, (_, k) => mix(k / 5));
const hash = (i) => { let x = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };
const REDUCE = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function Landing({ onEnter, onPitch }) {
  return (
    <div className="lp paper">
      <header className="land-top">
        <div className="brand"><Mark /> The Imitation Game</div>
        <nav className="land-nav">
          <button className="land-link" onClick={onPitch}>Pitch</button>
          <button className="land-link" onClick={onEnter}>Sign in</button>
        </nav>
      </header>

      <section className="lp-hero">
        <h1 className="sr-only">The Imitation Game</h1>
        <Wordmark />
        <p className="land-line">Test any business decision on 10,000 synthetic customers before you make it.</p>
        <button className="land-cta" onClick={onEnter}>Enter</button>
        <div className="lp-scroll" aria-hidden="true"><i /><i /><i /></div>
      </section>

      <section className="lp-built" aria-label="Built with">
        <span className="lp-built-k">Built with</span>
        <div className="lp-built-row">
          <span className="lp-mark"><span className="lp-logo nv"><BrandLogo name="nvidia" size={30} /><b>NVIDIA</b></span><em>Nemotron-Personas · 12,000 people</em></span>
          <span className="lp-mark"><span className="lp-logo cl"><BrandLogo name="claude" size={28} /><b>Claude</b></span><em>by Anthropic · rivals, headlines, interviews</em></span>
          <span className="lp-mark"><span className="lp-logo"><img src={convergeIcon} alt="" width={26} height={26} /><b>Converge</b></span><em>Enter · built and hosted</em></span>
          <span className="lp-mark"><span className="lp-logo"><img src={antennaIcon} alt="" width={26} height={26} /><b>Antenna</b></span><em>real subscriber churn data</em></span>
        </div>
      </section>

      <section className="lp-sec">
        <div className="lp-copy">
          <span className="lp-tag">The problem</span>
          <h2>Raise prices. Find out who leaves after they’re gone.</h2>
          <p>Surveys say 61% would cancel. Spreadsheets give one number. Neither is right.</p>
        </div>
        <Anim className="lp-vis" height={300} draw={drawProblem} />
      </section>

      <section className="lp-sec lp-mind">
        <Anim className="lp-vis" height={360} draw={drawMind} />
        <div className="lp-copy">
          <span className="lp-tag">Inside one customer</span>
          <h2>Every dot has a mind.</h2>
          <p>Anger spikes, then fades. Losses hurt twice as much as gains. Habit holds them back, until it doesn't.</p>
          <div className="lp-keys"><span><i className="k-anger" />Anger</span><span><i className="k-urge" />Urge to cancel</span><span><i className="k-habit" />Habit</span></div>
        </div>
      </section>

      <section className="lp-sec lp-how">
        <div className="lp-copy center">
          <span className="lp-tag">How it works</span>
          <h2>Imitate the crowd. Then ask it.</h2>
        </div>
        <div className="lp-steps">
          <Step n="1" title="10,000 people" line="Built from NVIDIA’s census-based personas." draw={drawPeople} />
          <Step n="2" title="Real feelings" line="Loss aversion, fairness, anger, habit." draw={drawFeel} />
          <Step n="3" title="1,000 futures" line="Keep the plan that wins in most of them." draw={drawFutures} />
        </div>
      </section>

      <section className="lp-sec">
        <div className="lp-copy">
          <span className="lp-tag">Does it pass?</span>
          <span className="lp-nf"><BrandLogo name="netflix" size={22} /> Netflix price hikes · Jan 2022, Oct 2023, Jan 2025</span>
          <h2>Tested against real Netflix price hikes.</h2>
          <p>Fitted on 2022 and 2023. Then asked to call 2025.</p>
        </div>
        <Proof />
      </section>

      <section className="lp-sec lp-end">
        <span className="lp-tag">What you get</span>
        <Payoff />
        <button className="land-cta" onClick={onEnter}>Run the imitation</button>
      </section>

      <section className="lp-slides" aria-label="Demo Day slides">
        <span className="lp-tag">Demo Day slides</span>
        <div className="lp-slides-row">
          <a className="lp-slide-btn" href={slideUrl} target="_blank" rel="noopener">Business problem · 1 slide (PDF) ↗</a>
          <button className="lp-slide-btn ghost" onClick={onPitch}>Animated pitch ▸</button>
          <a className="lp-slide-btn ghost" href={deckUrl} download="The Imitation Game - Demo.pptx">Backup deck · 10 slides (PowerPoint) ↓</a>
        </div>
      </section>

      <footer className="lp-foot">Team 10 · Converge 30×30 · Personas: NVIDIA Nemotron-Personas-USA (CC BY 4.0)</footer>
    </div>
  );
}

export function Mark() {
  return <span className="brand-mark" aria-hidden="true">{[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => <i key={i} className={i === 5 ? 'o' : ''} />)}</span>;
}

/* ---------- shared: a canvas that animates only while on screen ---------- */
function useInView(ref, threshold = 0.25) {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [ref, threshold]);
  return seen;
}

function Anim({ draw, height, className }) {
  const cv = useRef(null);
  const live = useInView(cv, 0.1);
  useEffect(() => {
    if (!live) return;
    const c = cv.current, ctx = c.getContext('2d');
    let raf = 0, t0 = performance.now(), W = 0;
    const size = () => { const dpr = Math.min(2, window.devicePixelRatio || 1); W = c.clientWidth; c.width = W * dpr; c.height = height * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
    size();
    const ro = new ResizeObserver(size); ro.observe(c);
    const tick = (now) => { ctx.clearRect(0, 0, W, height); draw(ctx, REDUCE ? 4000 : now - t0, W, height); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [live, draw, height]);
  return <canvas ref={cv} className={className} style={{ height }} aria-hidden="true" />;
}

function dot(ctx, x, y, r, color, alpha = 1) {
  ctx.globalAlpha = alpha; ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(x, y, Math.max(0.2, r), 0, 6.2832); ctx.fill(); ctx.globalAlpha = 1;
}

/* ---------- hero wordmark ---------- */
function Wordmark() {
  const canvas = useRef(null);
  useEffect(() => {
    const cv = canvas.current, ctx = cv.getContext('2d');
    let W = 0, H = 0, dpr = 1, dots = [], r = 2, raf = 0, alive = true, t0 = 0, mx = -1e4, my = -1e4;
    function layout() {
      W = cv.clientWidth; H = cv.clientHeight;
      if (!W || !H) return false;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = W * dpr; cv.height = H * dpr;
      const lines = W >= 760 ? ['THE IMITATION', 'GAME'] : ['THE', 'IMITATION', 'GAME'];
      const off = document.createElement('canvas'); off.width = W; off.height = H;
      const o = off.getContext('2d');
      o.font = '700 100px "Space Grotesk", Inter, sans-serif';
      const widest = Math.max(...lines.map((l) => o.measureText(l).width));
      const size = Math.min((W * 0.86) / widest * 100, (H * 0.9) / (lines.length * 0.9));
      o.font = `700 ${size}px "Space Grotesk", Inter, sans-serif`;
      o.textAlign = 'center'; o.textBaseline = 'middle';
      lines.forEach((l, i) => o.fillText(l, W / 2, H / 2 + (i - (lines.length - 1) / 2) * size * 0.9));
      const img = o.getImageData(0, 0, W, H).data;
      const step = Math.max(5, Math.round(size / 15));
      r = step * 0.34; dots = [];
      for (let y = step / 2; y < H; y += step) for (let x = step / 2; x < W; x += step)
        if (img[(Math.floor(y) * W + Math.floor(x)) * 4 + 3] > 140) dots.push({ x, y, delay: (x / W) * 700 + Math.random() * 200, heat: 0 });
      t0 = performance.now();
      return true;
    }
    function frame(now) {
      if (!alive) return;
      const el = REDUCE ? 1e9 : now - t0;
      const waveX = el > 1400 && !REDUCE ? -0.2 * W + (((el - 1400) % 5200) / 5200) * 1.4 * W : -1e4;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      const paths = RAMP.map(() => new Path2D());
      for (const d of dots) {
        const p = Math.min(1, Math.max(0, (el - d.delay) / 500));
        if (p <= 0) continue;
        const e = 1 - (1 - p) ** 3;
        const w = Math.max(0, 1 - Math.abs(d.x - waveX) / 70);
        const hx = d.x - mx, hy = d.y - my, hv = Math.max(0, 1 - (hx * hx + hy * hy) / 3600);
        d.heat = Math.max(d.heat * 0.9, w, hv);
        const k = Math.min(5, Math.round(d.heat * 5)), y = d.y + (1 - e) * 10, rad = Math.max(0.3, r * e);
        paths[k].moveTo(d.x + rad, y); paths[k].arc(d.x, y, rad, 0, 6.2832);
      }
      paths.forEach((p, k) => { ctx.fillStyle = RAMP[k]; ctx.fill(p); });
      raf = requestAnimationFrame(frame);
    }
    let ready = false, running = false, rt = 0;
    const relayout = () => { if (ready && layout() && !running) { running = true; raf = requestAnimationFrame(frame); } };
    const ro = new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(relayout, 100); }); ro.observe(cv);
    const move = (e) => { const b = cv.getBoundingClientRect(); mx = e.clientX - b.left; my = e.clientY - b.top; };
    const leave = () => { mx = my = -1e4; };
    cv.addEventListener('pointermove', move); cv.addEventListener('pointerleave', leave);
    (document.fonts ? document.fonts.load('700 100px "Space Grotesk"') : Promise.resolve()).catch(() => {}).then(() => { if (alive) { ready = true; relayout(); } });
    return () => { alive = false; cancelAnimationFrame(raf); ro.disconnect(); cv.removeEventListener('pointermove', move); cv.removeEventListener('pointerleave', leave); };
  }, []);
  return <canvas ref={canvas} className="land-word" aria-hidden="true" />;
}

/* ---------- 1. problem: the price changes, part of the crowd quietly leaves ---------- */
function drawProblem(ctx, el, W, H) {
  const P = 6500, t = el % P, gap = 20;
  const cols = Math.max(8, Math.floor((W - 40) / gap)), rows = 9;
  const x0 = (W - (cols - 1) * gap) / 2, y0 = 92;
  const hiked = t > 1200;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '700 40px "Space Grotesk", sans-serif';
  if (hiked) {
    const k = Math.min(1, (t - 1200) / 250);
    ctx.globalAlpha = 1 - k; ctx.fillStyle = mix(0); ctx.fillText('$12.99', W / 2, 36 - k * 14);
    ctx.globalAlpha = k; ctx.fillStyle = mix(1); ctx.fillText('$15.99', W / 2, 36 + (1 - k) * 14);
    ctx.globalAlpha = 1;
  } else { ctx.fillStyle = mix(0); ctx.fillText('$12.99', W / 2, 36); }
  const fade = t > P - 600 ? (P - t) / 600 : 1;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c, h = hash(i), x = x0 + c * gap, y = y0 + r * gap;
    if (h < 0.2 && hiked) {
      const s = 1500 + hash(i + 7) * 2600, p = Math.min(1, Math.max(0, (t - s) / 1100));
      if (t < s) { dot(ctx, x, y, 3.6, mix(Math.min(1, (t - 1200) / (s - 1200))), fade); continue; }
      dot(ctx, x, y + p * 46, 3.6 * (1 - p * 0.5), mix(1), (1 - p) * fade);
    } else dot(ctx, x, y, 3.6, mix(0), fade);
  }
}


/* ---------- inside one customer: a mind reacting week by week ---------- */
const MIND = {
  // weeks 0..12; she cancels in week 5 (decided in week 4, put it off a week)
  anger: [0, 0.92, 0.62, 0.42, 0.88, 0.6, 0.38, 0.24, 0.15, 0.1, 0.06, 0.04, 0.02],
  urge: [0, 0.38, 0.5, 0.56, 0.86, 0.95, 0.95, 0.95, 0.95, 0.95, 0.95, 0.95, 0.95],
  habit: [0.72, 0.71, 0.69, 0.67, 0.6, 0.5, 0.45, 0.42, 0.4, 0.4, 0.4, 0.4, 0.4],
  events: [[1, 'Email: $12.99 → $15.99'], [4, 'First bill. Decides to cancel'], [5, 'Cancels']],
};
function drawMind(ctx, el, W, H) {
  const P = 9000, t = el % P, L = 20, R = 20, T = 112, B = 40;
  const prog = Math.min(12, (t / (P - 2200)) * 12), fade = t > P - 500 ? (P - t) / 500 : 1;
  const X = (w) => L + (w / 12) * (W - L - R), Y = (v) => T + (1 - v) * (H - T - B);
  const at = (arr, w) => { const i = Math.min(11, Math.floor(w)), f = w - i, g = f * f * (3 - 2 * f); return arr[i] + (arr[i + 1] - arr[i]) * g; };
  ctx.globalAlpha = fade;
  // person
  const gone = prog >= 5, leaving = Math.min(1, Math.max(0, (prog - 5) / 0.8));
  dot(ctx, L + 8, 26, 7, mix(Math.min(1, at(MIND.anger, Math.min(prog, 5)) * 1.1)), fade * (1 - leaving * 0.7));
  ctx.fillStyle = mix(0); ctx.font = '600 14px Inter, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText('Maria, 34 · paralegal · Houston', L + 24, 22);
  ctx.fillStyle = gone ? mix(1) : '#6f777a'; ctx.font = '500 11px "JetBrains Mono", monospace';
  ctx.fillText(gone ? 'CANCELLED · WEEK 5' : `SUBSCRIBED · WEEK ${Math.floor(prog)}`, L + 24, 40);
  // threshold
  ctx.setLineDash([4, 5]); ctx.strokeStyle = 'rgba(13,16,17,.35)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(X(0), Y(0.8)); ctx.lineTo(X(12), Y(0.8)); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = '#6f777a'; ctx.textAlign = 'right'; ctx.fillText('cancel line', X(12), Y(0.8) - 9);
  // week ticks
  ctx.textAlign = 'center';
  for (let w = 0; w <= 12; w += 2) ctx.fillText(`W${w}`, X(w), H - 14);
  const line = (arr, color, width, dash) => {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash || []);
    ctx.beginPath();
    for (let k = 0; k <= 120; k++) { const w = (k / 120) * prog; const x = X(w), y = Y(at(arr, w)); k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.stroke(); ctx.setLineDash([]);
  };
  line(MIND.habit, '#a9b0b2', 2, [2, 4]);
  line(MIND.urge, mix(0), 3);
  line(MIND.anger, mix(1), 3);
  // events
  MIND.events.forEach(([w, label], n) => {
    if (prog < w) return;
    const a = Math.min(1, (prog - w) / 0.4);
    ctx.globalAlpha = fade * a;
    ctx.strokeStyle = 'rgba(255,77,0,.5)'; ctx.lineWidth = 1;
    const ly = T - 46 + n * 15;
    ctx.beginPath(); ctx.moveTo(X(w), ly + 6); ctx.lineTo(X(w), H - B); ctx.stroke();
    ctx.fillStyle = mix(1); ctx.font = '600 11px "JetBrains Mono", monospace'; ctx.textAlign = w > 9 ? 'right' : 'left';
    ctx.fillText(label.toUpperCase(), X(w) + (w > 9 ? -6 : 6), ly);
  });
  ctx.globalAlpha = fade;
  // playhead
  dot(ctx, X(prog), Y(at(MIND.anger, prog)), 4.5, mix(1), fade);
  dot(ctx, X(prog), Y(at(MIND.urge, prog)), 4.5, mix(0), fade);
  ctx.globalAlpha = 1;
}

/* ---------- 2. how it works ---------- */
function Step({ n, title, line, draw }) {
  return (
    <div className="lp-step">
      <Anim className="lp-mini" height={190} draw={draw} />
      <div className="lp-step-t"><b>{n}</b><h3>{title}</h3></div>
      <p>{line}</p>
    </div>
  );
}
function grid(W, H, gap = 18) {
  const cols = Math.max(6, Math.floor((W - 24) / gap)), rows = Math.max(4, Math.floor((H - 24) / gap));
  return { cols, rows, gap, x0: (W - (cols - 1) * gap) / 2, y0: (H - (rows - 1) * gap) / 2 };
}
function drawPeople(ctx, el, W, H) {
  const P = 5200, t = el % P, g = grid(W, H), fade = t > P - 500 ? (P - t) / 500 : 1;
  for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) {
    const i = r * g.cols + c, s = hash(i) * 2200, p = Math.min(1, Math.max(0, (t - s) / 260));
    if (p > 0) dot(ctx, g.x0 + c * g.gap, g.y0 + r * g.gap, 3.4 * (p < 1 ? 1 + (1 - p) * 0.8 : 1) * p, mix(p < 1 ? 1 - p : 0), fade);
  }
}
function drawFeel(ctx, el, W, H) {
  const g = grid(W, H);
  for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) {
    const i = r * g.cols + c, x = g.x0 + c * g.gap, y = g.y0 + r * g.gap;
    const wave = Math.sin(el / 650 - c * 0.45 + hash(i) * 1.2) * 0.5 + 0.5;
    const heat = Math.max(0, wave * (0.35 + hash(i + 3) * 0.75) - 0.15);
    dot(ctx, x, y, 3.4, mix(Math.min(1, heat)));
    if (heat > 0.8) { ctx.strokeStyle = mix(1); ctx.lineWidth = 1; ctx.globalAlpha = (heat - 0.8) * 4; ctx.beginPath(); ctx.arc(x, y, 7.5, 0, 6.2832); ctx.stroke(); ctx.globalAlpha = 1; }
  }
}
function drawFutures(ctx, el, W, H) {
  const P = 5600, t = el % P, n = 46, steps = 40, x0 = 16, x1 = W - 16, y0 = H / 2;
  const prog = Math.min(1, t / 3200), fade = t > P - 600 ? (P - t) / 600 : 1;
  let best = 0, bestEnd = -1e9;
  const paths = [];
  for (let k = 0; k < n; k++) {
    let y = y0, drift = (hash(k * 3.1) - 0.5) * 1.6; const pts = [[x0, y]];
    for (let s = 1; s <= steps; s++) { y += drift + (hash(k * 97 + s) - 0.5) * 7; y = Math.max(14, Math.min(H - 14, y)); pts.push([x0 + (s / steps) * (x1 - x0), y]); }
    paths.push(pts); if (y0 - y > bestEnd) { bestEnd = y0 - y; best = k; }
  }
  const upto = Math.floor(prog * steps);
  paths.forEach((pts, k) => {
    const isBest = k === best && prog >= 1;
    ctx.strokeStyle = isBest ? mix(1) : mix(0); ctx.lineWidth = isBest ? 3 : 1.2;
    ctx.globalAlpha = (isBest ? 1 : prog >= 1 ? 0.18 : 0.5) * fade;
    ctx.beginPath(); pts.slice(0, upto + 1).forEach(([x, y], s) => (s ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
  });
  ctx.globalAlpha = 1;
  dot(ctx, x0, y0, 4, mix(0), fade);
  if (prog >= 1) { const [ex, ey] = paths[best][steps]; dot(ctx, ex, ey, 5, mix(1), fade); }
}

/* ---------- live numbers from the engine's own result files ---------- */
const getData = async (p) => { try { const r = await fetch('/data/' + p); return r.ok ? r.json() : null; } catch { return null; } };
function useEngineNumbers() {
  const [n, setN] = useState(null);
  useEffect(() => {
    Promise.all([getData('calibration.json'), getData('results/decision_streaming.json')]).then(([cal, dec]) => {
      const out = {};
      if (cal?.blind && cal?.real?.jan2025) out.proof = [0, 1].map((i) => ({ m: `Month ${i + 1}`, real: cal.real.jan2025.excess[i], sim: cal.blind[i].p50 * 100 }));
      const r = dec?.recommendation, sc = r && r.scores.find((x) => x.id === r.pickId);
      if (sc) out.pay = { word: { pilot: 'PILOT IT', stage: 'STAGE IT', roll_out: 'ROLL OUT', hold: 'HOLD' }[r.action] || String(r.action).toUpperCase(), gain: sc.p50 / 1e6, harm: sc.harmP50, pass: sc.passShare * 100, futures: dec.run?.futures || 1000 };
      setN(out);
    });
  }, []);
  return n;
}

/* ---------- 3. proof: engine vs reality, Netflix Jan 2025 ---------- */
function Proof() {
  const ref = useRef(null);
  const seen = useInView(ref, 0.4);
  const live = useEngineNumbers();
  const rows = live?.proof || [{ m: 'Month 1', real: 0.7, sim: 0.81 }, { m: 'Month 2', real: 0.5, sim: 0.52 }];
  const max = Math.max(...rows.flatMap((r) => [r.real, r.sim])) * 1.12;
  return (
    <div ref={ref} className={`lp-proof ${seen ? 'in' : ''}`}>
      {rows.map((r, i) => (
        <div className="lp-pr" key={r.m}>
          <span className="lp-pm">{r.m}</span>
          <div className="lp-bars">
            <div className="lp-bar real" style={{ '--w': `${(r.real / max) * 100}%`, transitionDelay: `${i * 0.25}s` }}><span>Real +{r.real.toFixed(2)}</span></div>
            <div className="lp-bar sim" style={{ '--w': `${(r.sim / max) * 100}%`, transitionDelay: `${i * 0.25 + 0.15}s` }}><span>Imitation +{r.sim.toFixed(2)}</span></div>
          </div>
        </div>
      ))}
      <span className="lp-unit">extra churn caused by the hike, % points</span>
    </div>
  );
}

/* ---------- 4. payoff: the decision ---------- */
function CountUp({ to, decimals = 0, prefix = '', suffix = '', run }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!run) return;
    if (REDUCE) { setV(to); return; }
    let raf = 0; const t0 = performance.now();
    const f = (now) => { const p = Math.min(1, (now - t0) / 1400); setV(to * (1 - (1 - p) ** 3)); if (p < 1) raf = requestAnimationFrame(f); };
    raf = requestAnimationFrame(f);
    return () => cancelAnimationFrame(raf);
  }, [run, to]);
  return <>{prefix}{v.toFixed(decimals)}{suffix}</>;
}
function Payoff() {
  const ref = useRef(null);
  const seen = useInView(ref, 0.4);
  const live = useEngineNumbers();
  const p = live?.pay || { word: 'STAGE IT', gain: 46.6, harm: 0.11, pass: 100, futures: 1000 };
  return (
    <div ref={ref} className={`lp-pay ${seen ? 'in' : ''}`}>
      <h2>A decision, not a guess.</h2>
      <div className="lp-verdict">{p.word}</div>
      <div className="lp-nums">
        <div><b className="o"><CountUp to={p.gain} decimals={1} prefix="+$" suffix="M" run={seen && !!live} /></b><span>12-week revenue gain</span></div>
        <div><b><CountUp to={p.harm} decimals={2} suffix="%" run={seen && !!live} /></b><span>extra subscribers lost</span></div>
        <div><b><CountUp to={p.pass} suffix="%" run={seen && !!live} /></b><span>of {p.futures.toLocaleString()} futures pass</span></div>
      </div>
    </div>
  );
}
