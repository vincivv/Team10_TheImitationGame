import React, { useEffect, useState } from 'react';
import { Mark, BrandLogo } from './Landing.jsx';
import sedaLogo from './assets/seda.png';

// The Demo Day opener: a one-minute animated story for people who know nothing about the project.
// One person first (Gene), then the crowd, then proof, then the answer. → / click: next · ← back · F full screen.
const rnd = (i) => { const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };
const SLIDES = [
  { h: null, v: Hello },
  { h: <>Our challenge, <em>from Seda.</em></>, v: Task },
  { h: <>Streamly wants to raise its price. <em>Who will really leave?</em></>, v: Question },
  { h: <>Why not just ask them? <em>Because people don't do what they say.</em></>, v: Survey },
  { h: <>So we built simulated customers. <em>Here's one: Gene.</em></>, v: Gene },
  { h: <>Inside Gene's head, <em>every week.</em></>, v: Mind },
  { h: <>Now 12,000 of them, <em>each one a group of real subscribers.</em></>, v: Crowd },
  { h: <>Does it work? We tested it on Netflix's 2025 price rise, <em>without seeing the answer.</em></>, v: Blind },
  { h: <>Our answer: raise to $15.99. <em>Test it on 2% of subscribers first.</em></>, v: Answer },
  { h: <>Why it matters <em>for any business.</em></>, v: Next },
  { h: <>Let's show you.</>, v: Go },
];

export default function Pitch({ onBack, onStart }) {
  const [i, setI] = useState(0);
  const last = SLIDES.length - 1;
  useEffect(() => {
    const on = (e) => {
      if (['ArrowRight', ' ', 'PageDown', 'Enter'].includes(e.key)) { e.preventDefault(); setI((x) => Math.min(last, x + 1)); }
      else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
      else if (e.key === 'f' || e.key === 'F') { const p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.(); p?.catch?.(() => {}); }
      else if (e.key === 'Escape' && !document.fullscreenElement) onBack();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [last, onBack]);
  const S = SLIDES[i], V = S.v;
  return (
    <div className="pz" onClick={(e) => { if (!e.target.closest('button')) setI((x) => Math.min(last, x + 1)); }}>
      <header className="pz-top"><div className="brand"><Mark /> The Imitation Game</div><span>Team 10 · Demo Day</span></header>
      <div className="pz-stage" key={i}>
        {S.h && <h1 className="pz-h">{S.h}</h1>}
        <div className="pz-v"><V onStart={onStart} /></div>
      </div>
      <footer className="pz-foot">
        <div className="pz-prog">{SLIDES.map((_, k) => <i key={k} className={k < i ? 'done' : k === i ? 'on' : ''} />)}</div>
        <span className="pz-hint">→ next · ← back · F full screen</span>
      </footer>
      <button className="pz-exit" onClick={onBack}>← Exit</button>
    </div>
  );
}

function CountUp({ to, decimals = 0, prefix = '', suffix = '', delay = 300, dur = 1400 }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf = 0; const t0 = performance.now() + delay;
    const tick = (now) => { const k = Math.max(0, Math.min(1, (now - t0) / dur)); setV(to * (1 - Math.pow(1 - k, 3))); if (k < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, delay, dur]);
  return <>{prefix}{v.toFixed(decimals)}{suffix}</>;
}

/* 0 — hello */
function Hello() {
  const cols = 44, rows = 7;
  return (
    <div className="pz-hello">
      <svg viewBox={`0 0 ${cols * 28} ${rows * 28}`} className="dots">
        {Array.from({ length: cols * rows }, (_, k) => {
          const c = k % cols, u = rnd(k + 2);
          return <circle key={k} cx={14 + c * 28} cy={14 + Math.floor(k / cols) * 28} r={6} className={u < 0.06 + (c / cols) * 0.12 ? 'o' : 'g'} style={{ animationDelay: `${c * 0.03}s` }} />;
        })}
      </svg>
      <span className="hi">Hi, we're Team 10.</span>
      <h2>The Imitation Game</h2>
      <p>We let a company try a decision on a crowd of simulated customers, <em>before trying it on real ones.</em></p>
      <div className="who"><span>Dias Almat</span><span>Shokhabbos Mukhammatov</span><span>Akmal Shovkatov</span><span className="ch">Seda challenge · how will subscribers react to a price change?</span></div>
    </div>
  );
}

/* 1 — the challenge: Seda → its client Streamly → the price question */
function Task() {
  return (
    <div className="pz-task2">
      <div className="t" style={{ animationDelay: '.2s' }}><div className="tile seda"><img src={sedaLogo} alt="Seda" /></div><b>Seda</b><span>simulations for big decisions</span></div>
      <span className="arr" style={{ animationDelay: '.7s' }}>→</span>
      <div className="t" style={{ animationDelay: '.9s' }}><div className="tile stream"><BrandLogo name="netflix" size={64} /></div><b>Streamly</b><span>a Netflix-style streamer · 10M subscribers</span></div>
      <span className="arr" style={{ animationDelay: '1.4s' }}>→</span>
      <div className="t" style={{ animationDelay: '1.6s' }}><div className="tile tag"><s>$12.99</s><em>$15.99</em></div><b>Raise the price?</b><span>who leaves · what the rival does</span></div>
    </div>
  );
}

/* 1 — say vs do */
function Survey() {
  return (
    <div className="pz-survey">
      <div className="row"><span className="lbl">Said they'd quit · survey</span><div className="track"><i className="bar o" style={{ '--w': '61%' }} /></div><b><CountUp to={61} suffix="%" delay={200} /></b></div>
      <div className="row"><span className="lbl">Actually quit · Netflix price rises</span><div className="track"><i className="bar w" style={{ '--w': '1.2%', animationDelay: '1.6s' }} /></div><b><CountUp to={1} prefix="~" suffix="%" delay={1600} dur={600} /></b></div>
      <p className="note" style={{ animationDelay: '2.6s' }}>What people say and what they do are very different.</p>
    </div>
  );
}

/* 2 — the client's question */
function Question() {
  const cols = 18, rows = 8;
  return (
    <div className="pz-q2">
      <div className="price"><span className="old">$12.99</span><span className="new">$15.99</span><b>every 1% who leave<br />= −$19M a year</b></div>
      <svg viewBox={`0 0 ${cols * 36} ${rows * 36}`} className="dots">
        {Array.from({ length: cols * rows }, (_, k) => {
          const x = 18 + (k % cols) * 36, y = 18 + Math.floor(k / cols) * 36, q = rnd(k + 9) < 0.1;
          return <g key={k}>
            <circle cx={x} cy={y} r={9} className={q ? 'dq' : 'd'} style={{ animationDelay: `${(k % cols) * 0.03}s` }} />
            {q && <text x={x} y={y + 6} className="qm" textAnchor="middle" style={{ animationDelay: `${1.6 + rnd(k) * 1.2}s` }}>?</text>}
          </g>;
        })}
      </svg>
    </div>
  );
}

/* 3 — one person */
function Person({ x = 0, skin = '#e0b896', shirt = '#2f4a44', s = 1 }) {
  return (
    <g transform={`translate(${x},0) scale(${s})`}>
      <rect x={-17} y={-140} width={14} height={136} rx={7} fill="#20282b" />
      <rect x={3} y={-140} width={14} height={136} rx={7} fill="#20282b" />
      <path d="M -26 -232 Q -26 -242 -14 -242 L 14 -242 Q 26 -242 26 -232 L 22 -132 L -22 -132 Z" fill={shirt} />
      <rect x={-34} y={-236} width={11} height={100} rx={6} fill={shirt} /><rect x={23} y={-236} width={11} height={100} rx={6} fill={shirt} />
      <rect x={-5} y={-256} width={10} height={16} fill={skin} />
      <ellipse cx={0} cy={-276} rx={19} ry={23} fill={skin} />
      <path d="M -19 -276 Q -20 -290 -15 -292 L -15 -272 Z M 19 -276 Q 20 -290 15 -292 L 15 -272 Z" fill="#8a8580" />
    </g>
  );
}
function Gene() {
  return (
    <div className="pz-gene">
      <svg viewBox="0 0 1100 420" className="scene">
        <line x1={0} x2={1100} y1={360} y2={360} className="floor" />
        <g className="ads-step"><rect x={360} y={398} width={220} height={5} fill="#4ea3ff" /><text x={360} y={424} className="small blue">CHEAPER PLAN WITH ADS · $7.99</text></g>
        <g className="gene"><g transform="translate(330,360)"><Person /><circle cx={0} cy={-276} r={52} className="glow" /></g></g>
        <g className="tag"><text x={620} y={70} className="name">Gene</text><text x={620} y={100} className="small">Leavenworth, Kansas · $39K a year · lives alone · Standard plan</text></g>
        <g className="mail"><rect x={60} y={110} width={150} height={96} rx={6} className="env" /><path d="M 60 116 L 135 168 L 210 116" className="envl" /><text x={135} y={236} className="small" textAnchor="middle">"Your price goes up $3"</text></g>
        <g className="meter"><text x={620} y={150} className="small">ANGER</text><rect x={620} y={160} width={300} height={10} rx={3} className="mtrack" /><rect x={620} y={160} width={300} height={10} rx={3} className="mfill" /></g>
        <g className="say"><text x={620} y={230} className="quote">"Three bucks adds up on $39K."</text></g>
      </svg>
      <div className="steps">
        {[['1', 'The price email arrives'], ['2', '"No reason given? Unfair."'], ['3', 'Anger rises'], ['4', 'He moves to the cheaper plan']].map(([n, t], k) => (
          <span key={n} style={{ animationDelay: `${[0.9, 1.9, 2.9, 4.4][k]}s` }}><b>{n}</b>{t}</span>
        ))}
      </div>
    </div>
  );
}

/* 3b — one mind, step by step */
function Mind() {
  const steps = [['Notice', 'reads the email'], ['Judge', 'no reason given: unfair'], ['Feel', 'anger, money pain'], ['Choose', 'cheaper plan']];
  return (
    <div className="pz-mind">
      <svg viewBox="0 0 1200 380" className="loop">
        <path d="M 1050 250 C 1050 360, 150 360, 150 250" className="back" />
        <text x={600} y={372} textAnchor="middle" className="wk">NEXT WEEK, AGAIN</text>
        {steps.map(([t, d], k) => {
          const cx = 150 + k * 300;
          return <g key={t} className="st" style={{ animationDelay: `${0.3 + k * 0.7}s` }}>
            {k < 3 && <line x1={cx + 95} x2={cx + 205} y1={150} y2={150} className="link" />}
            <circle cx={cx} cy={150} r={92} className={`ring ${k === 3 ? 'last' : ''}`} />
            <circle cx={cx} cy={150} r={92} className="pulse" style={{ animationDelay: `${0.3 + k * 0.7}s` }} />
            <text x={cx} y={146} textAnchor="middle" className="t">{t}</text>
            <text x={cx} y={180} textAnchor="middle" className="d">{d}</text>
          </g>;
        })}
      </svg>
      <p className="note" style={{ animationDelay: '3.4s' }}>Rules from behaviour research: losses hurt twice as much as gains, and habit slows people down.</p>
    </div>
  );
}

/* 4 — the crowd */
function Crowd() {
  const cols = 34, rows = 12, cx = cols / 2, cy = rows / 2;
  return (
    <div className="pz-crowd">
      <svg viewBox={`0 0 ${cols * 32} ${rows * 32}`} className="dots">
        {Array.from({ length: cols * rows }, (_, k) => {
          const c = k % cols, r = Math.floor(k / cols), d = Math.hypot(c - cx, r - cy), u = rnd(k + 21);
          const fate = u < 0.07 ? 'lv' : u < 0.17 ? 'cp' : 'st';
          return <circle key={k} cx={16 + c * 32} cy={16 + r * 32} r={7.5} className={`c ${fate}`} style={{ animationDelay: `${d * 0.07}s, ${2.4 + u * 1.6}s` }} />;
        })}
      </svg>
      <div className="legend"><span><i className="st" />Stay</span><span><i className="cp" />Cheaper plan</span><span><i className="lv" />Leave</span></div>
      <p className="note">Built from US census data: different ages, incomes, families and states. Each simulated customer stands for about 800 of Streamly's real subscribers.</p>
    </div>
  );
}

/* 5 — blind test on Netflix's 2025 rise (the engine was tuned on 2022–23 only) */
function Blind() {
  const W = 900, H = 340, L = 56, R = 20, T = 20, B = 40, lo = 1.5, hi = 3;
  const months = ['Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May'], real = [1.8, 2.5, 2.3, 2.2, 2.0, 2.0], ours = [1.8, 2.65, 2.31, 2.1, 1.99, 1.95];
  const x = (k) => L + (k / (months.length - 1)) * (W - L - R), y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const d = (arr, from = 0) => arr.slice(from).map((v, k) => `${k ? 'L' : 'M'}${x(k + from)},${y(v)}`).join('');
  return (
    <div className="pz-blind">
      <svg viewBox={`0 0 ${W} ${H}`} className="chart">
        {[1.5, 2, 2.5, 3].map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="g" /><text x={L - 10} y={y(v) + 6} textAnchor="end" className="ax">{v}%</text></g>)}
        {months.map((m, k) => <text key={m} x={x(k)} y={H - 10} textAnchor="middle" className="ax">{m}</text>)}
        <line x1={x(0.5)} x2={x(0.5)} y1={T} y2={H - B} className="hike" /><text x={x(0.5) + 8} y={T + 14} className="ax">price rise</text>
        <circle cx={x(0)} cy={y(1.8)} r={6} fill="#fff" />
        <path d={d(ours)} className="ours draw" pathLength="1" />
        <path d={d(real)} className="real draw late" pathLength="1" />
      </svg>
      <div className="legend"><span><i className="ours" />Our engine (learned from Netflix 2022–23 only)</span><span><i className="real" />What really happened</span></div>
      <p className="note">Close in 5 of 5 months. Real data: Antenna. In the demo: Peacock and Disney+, companies it never saw.</p>
    </div>
  );
}

/* 6 — the answer */
function Answer() {
  return (
    <div className="pz-ans">
      <div><b className="o"><CountUp to={41} prefix="+$" suffix="M" /></b><span>extra revenue in 12 weeks</span></div>
      <div><b><CountUp to={0.4} decimals={1} suffix="%" delay={500} /></b><span>customers lost</span></div>
      <div><b><CountUp to={96} suffix="%" delay={700} /></b><span>of 1,000 possible futures stay safe</span></div>
      <p className="note">Say "our costs went up", and offer the cheaper plan to anyone who tries to cancel.</p>
    </div>
  );
}

/* 6b — why it matters */
function Next() {
  const items = [['2s', 'to test a decision'], ['$0', 'risk to real customers'], ['Why', 'not just how many leave'], ['Any', 'price, plan or policy change']];
  return (
    <div className="pz-next">
      {items.map(([b, t], k) => <div key={t} style={{ animationDelay: `${0.2 + k * 0.35}s` }}><b className={k === 0 ? 'o' : ''}>{b}</b><span>{t}</span></div>)}
    </div>
  );
}

/* 7 — into the demo */
function Go({ onStart }) {
  return <div className="pz-go"><button onClick={onStart}>Open The Imitation Game →</button></div>;
}
