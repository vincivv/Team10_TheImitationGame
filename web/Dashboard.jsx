import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Mark } from './Landing.jsx';
import { COMPANIES } from './companies.js';
import GeoMap, { STATE_NAME } from './GeoMap.jsx';
import River, { STATE_COLORS } from './River.jsx';
import Brain, { REGIONS } from './Brain.jsx';

// Dashboard: one story down the sidebar. Company → Market → Decision → Crowd → Minds → Verdict.
const DATA = '/data/';
const getJSON = async (p) => { try { const r = await fetch(DATA + p); return r.ok ? r.json() : null; } catch { return null; } };
const $M = (v, d = 0) => `${v < 0 ? '−' : '+'}$${Math.abs(v / 1e6).toFixed(d)}M`;
const K = (v) => (Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : `${Math.round(v / 1e3).toLocaleString()}K`);
const pct = (v, d = 0) => `${(v * 100).toFixed(d)}%`;

const SIM_STEPS = [
  { id: 'company', label: 'Company' }, { id: 'market', label: 'Market' }, { id: 'decision', label: 'Decision' },
  { id: 'crowd', label: 'Crowd' }, { id: 'minds', label: 'Minds' }, { id: 'verdict', label: 'Verdict' },
];
const PROOF_STEPS = [{ id: 'company', label: 'Company' }, { id: 'market', label: 'Market' }, { id: 'proof', label: 'Blind test' }];
const CITIES = [
  { key: 'philadelphia', name: 'Philadelphia', lon: -75.165, lat: 39.953 }, { key: 'seattle', name: 'Seattle', lon: -122.332, lat: 47.606 },
  { key: 'cook', name: 'Chicago (Cook County)', lon: -87.63, lat: 41.88 }, { key: 'oakland', name: 'Oakland', lon: -122.271, lat: 37.804 },
];
const DEFAULTS = {
  streamly: { stdNew: 15.99, framing: 'none', saveOffer: 'none', premPolicy: 'follow', adsNew: 6.99 },
  gym: { gymStd: 43.99, framing: 'none' },
};

export default function Dashboard({ onSignOut }) {
  const [companyId, setCompanyId] = useState(null);
  const [step, setStep] = useState('company');
  const [levers, setLevers] = useState(DEFAULTS);
  const [meta, setMeta] = useState(null);
  const [res, setRes] = useState({});
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const [extra, setExtra] = useState({});
  const worker = useRef(null);
  const co = COMPANIES.find((c) => c.id === companyId);
  const steps = co?.kind === 'proof' ? PROOF_STEPS : SIM_STEPS;
  const result = companyId ? res[companyId] : null;

  useEffect(() => {
    const w = new Worker(new URL('./sim.worker.js', import.meta.url), { type: 'module' });
    worker.current = w;
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'ready') setMeta(m.meta);
      if (m.type === 'progress') setBusy(`Imitating future ${m.k} of ${m.n}`);
      if (m.type === 'error') { setErr(m.message.split('\n')[0]); setBusy(null); }
      if (m.type === 'result') { setRes((r) => ({ ...r, [m.id]: m })); setBusy(null); }
    };
    w.postMessage({ type: 'init' });
    Promise.all([getJSON('results/decision_streaming.json'), getJSON('results/sodatax_test.json')]).then(([decision, soda]) => setExtra({ decision, soda }));
    return () => w.terminate();
  }, []);

  const run = (id = companyId, lv = levers[id]) => {
    const c = COMPANIES.find((x) => x.id === id);
    if (!worker.current || !meta || !c || c.kind !== 'sim') return;
    setErr(null); setBusy('Imitating…');
    worker.current.postMessage({ type: 'run', id, pack: c.pack, levers: lv, nFutures: 40, seed: 2026 });
  };
  // run a company's default plan as soon as it's picked and the engine is ready
  useEffect(() => { if (meta && co?.kind === 'sim' && !res[companyId] && !busy) run(); }, [meta, companyId]); // eslint-disable-line

  const pick = (id) => { setCompanyId(id); setStep('market'); };

  return (
    <div className="db">
      <aside className="db-side">
        <div className="brand"><Mark /> The Imitation Game</div>
        {co && <button className="db-co" onClick={() => setStep('company')}><span className="db-co-n">{co.name}</span><span className="db-co-w">{co.what} · change</span></button>}
        <nav className="db-nav">
          {steps.map((s, i) => (
            <button key={s.id} className={step === s.id ? 'on' : ''} disabled={!co && s.id !== 'company'} onClick={() => setStep(s.id)}>
              <span className="db-num">{i + 1}</span>{s.label}
            </button>
          ))}
        </nav>
        <div className="db-side-foot">
          <span className={`db-dot ${meta ? 'live' : ''}`} />{meta ? (busy || 'Engine ready') : 'Loading 12,000 people…'}
          <button className="land-link" onClick={onSignOut}>Sign out</button>
        </div>
      </aside>

      <main className="db-main">
        {step === 'company' && <CompanyScreen onPick={pick} current={companyId} />}
        {co && step === 'market' && <MarketScreen co={co} result={result} meta={meta} />}
        {co && step === 'decision' && <DecisionScreen co={co} lv={levers[co.id]} setLv={(v) => setLevers({ ...levers, [co.id]: v })} run={() => run()} busy={busy} err={err} result={result} next={() => setStep('crowd')} />}
        {co && step === 'crowd' && <CrowdScreen co={co} result={result} busy={busy} />}
        {co && step === 'minds' && <MindsScreen co={co} result={result} busy={busy} />}
        {co && step === 'verdict' && <VerdictScreen co={co} result={result} busy={busy} decision={extra.decision} />}
        {co && step === 'proof' && <ProofScreen soda={extra.soda} />}
        {co && co.kind === 'sim' && step !== 'company' && <Next steps={steps} step={step} setStep={setStep} />}
        {co && co.kind === 'proof' && step === 'market' && <Next steps={steps} step={step} setStep={setStep} />}
      </main>
    </div>
  );
}

function Head({ title, sub }) {
  return <header className="db-head"><h1>{title}</h1>{sub && <p>{sub}</p>}</header>;
}
function Next({ steps, step, setStep }) {
  const i = steps.findIndex((s) => s.id === step);
  if (i < 0 || i >= steps.length - 1) return null;
  return <div className="db-next"><button className="land-cta" onClick={() => setStep(steps[i + 1].id)}>Next: {steps[i + 1].label}</button></div>;
}
function Waiting({ busy }) { return <div className="db-wait"><span className="si-spin dark" />{busy || 'Imitating…'}</div>; }

/* ---------------- 1. company ---------------- */
function CompanyScreen({ onPick, current }) {
  return (
    <>
      <Head title="Pick a company" sub="Same crowd, same laws of feeling. Different business." />
      <div className="co-grid">
        {COMPANIES.map((c, i) => (
          <button key={c.id} className={`co-card ${current === c.id ? 'on' : ''}`} onClick={() => onPick(c.id)}>
            <CoDots seed={i} />
            <span className="co-what">{c.what}</span>
            <span className="co-name">{c.name}</span>
            <span className="co-q">{c.question}</span>
            <span className="co-meta">{c.size}</span>
            <span className={`co-proof ${c.id === 'gym' ? 'soft' : ''}`}>{c.proof}</span>
          </button>
        ))}
      </div>
    </>
  );
}
function CoDots({ seed }) {
  const dots = useMemo(() => Array.from({ length: 48 }, (_, i) => { const x = Math.sin((i + seed * 50) * 12.9898) * 43758.5453; return x - Math.floor(x) < 0.16 + seed * 0.04; }), [seed]);
  return <span className="co-dots">{dots.map((o, i) => <i key={i} className={o ? 'o' : ''} />)}</span>;
}

/* ---------------- 2. market ---------------- */
const COUNTRIES = [['United States', 'ready', '71,160 NVIDIA personas'], ['Canada', 'soon'], ['United Kingdom', 'soon'], ['Germany', 'soon'], ['Japan', 'soon'], ['India', 'soon']];
function MarketScreen({ co, result, meta }) {
  const [level, setLevel] = useState('world');
  const [sel, setSel] = useState(null);
  const by = useMemo(() => {
    if (!result || !meta) return null;
    const n = result.rep.nDisp, W = result.rep.series.length, f = result.frames, names = meta.states.names;
    const acc = {};
    for (let i = 0; i < n; i++) {
      const s = names[meta.states.of[i]]; if (!s) continue;
      const a = (acc[s] ||= { n: 0, left: 0, age: 0 });
      a.n++; a.age += meta.states.age[i]; if (f[W * n + i] >= 3) a.left++;
    }
    return acc;
  }, [result, meta]);
  // small states are noisy: pull each toward the national rate (60 people's worth of prior)
  const values = useMemo(() => {
    if (!by) return null;
    const all = Object.values(by).reduce((t, a) => [t[0] + a.left, t[1] + a.n], [0, 0]), mean = all[0] / Math.max(1, all[1]);
    return Object.fromEntries(Object.entries(by).map(([s, a]) => [s, (a.left + 60 * mean) / (a.n + 60)]));
  }, [by]);
  const ranked = by ? Object.entries(by).filter(([, a]) => a.n >= 120).sort((a, b) => b[1].left / b[1].n - a[1].left / a[1].n) : [];
  const s = sel || ranked[0]?.[0];
  const a = s && by?.[s];
  const scale = co.id === 'gym' ? 2e6 : 1e7;
  const proof = co.kind === 'proof';
  const title = level === 'world' ? 'Pick a market' : proof ? 'Four real cities, four real soda taxes' : 'Where the crowd pushes back';
  const sub = level === 'world' ? 'Every crowd is built from real census-style personas. Click the United States.'
    : proof ? 'Philadelphia, Seattle, Chicago and Oakland taxed sugary drinks. The engine was asked to call each one blind.'
      : `${co.name}'s customers, state by state. Orange states lose the most people under the current plan.`;
  return (
    <>
      <Head title={title} sub={sub} />
      <div className="mk">
        <div className="db-card mk-map">
          <GeoMap level={level} onLevel={setLevel} values={proof ? null : values} selected={proof ? null : s} onSelect={setSel} cities={proof ? CITIES : null} height={520} />
          {level === 'us' && !proof && !result && <div className="mk-wait"><Waiting /></div>}
        </div>
        <div className="mk-side">
          {level === 'world' && (
            <div className="db-card">
              <span className="db-label">Markets</span>
              <ul className="mk-countries">
                {COUNTRIES.map(([n, st, note]) => (
                  <li key={n} className={st}>
                    {st === 'ready' ? <button onClick={() => setLevel('us')}><b>{n}</b><span>{note}</span></button> : <div><b>{n}</b><span>Needs its own persona set</span></div>}
                    <em>{st === 'ready' ? 'Ready' : 'Soon'}</em>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {level === 'us' && proof && (
            <div className="db-card">
              <span className="db-label">The four taxes</span>
              <ul className="mk-list">{CITIES.map((c) => <li key={c.key}><span>{c.name}</span></li>)}</ul>
            </div>
          )}
          {level === 'us' && !proof && a && (
            <div className="db-card state-card">
              <span className="db-label">{STATE_NAME[s]}</span>
              <span className="dotnum o">{pct(a.left / a.n)}</span>
              <span className="db-sub">leave within 12 weeks</span>
              <div className="mk-kv"><span>People simulated</span><b>{a.n.toLocaleString()}</b><span>Stands for</span><b>{K((a.n / result.rep.nDisp) * scale)} {co.unit}</b><span>Average age</span><b>{Math.round(a.age / a.n)}</b></div>
            </div>
          )}
          {level === 'us' && !proof && ranked.length > 0 && (
            <div className="db-card">
              <span className="db-label">Most likely to leave</span>
              <ol className="mk-list">{ranked.slice(0, 5).map(([st, x]) => <li key={st}><button onClick={() => setSel(st)}>{STATE_NAME[st]}</button><b>{pct(x.left / x.n)}</b></li>)}</ol>
              <span className="db-label" style={{ marginTop: 14 }}>Most loyal</span>
              <ol className="mk-list">{ranked.slice(-3).reverse().map(([st, x]) => <li key={st}><button onClick={() => setSel(st)}>{STATE_NAME[st]}</button><b>{pct(x.left / x.n)}</b></li>)}</ol>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

/* ---------------- 3. decision ---------------- */
function Seg({ label, options, value, onChange }) {
  return (
    <div className="dc-row">
      <span className="db-label">{label}</span>
      <div className="seg2">{options.map(([v, l]) => <button key={String(v)} className={String(value) === String(v) ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>)}</div>
    </div>
  );
}
function DecisionScreen({ co, lv, setLv, run, busy, err, result, next }) {
  const p = co.price;
  const price = lv[p.key];
  return (
    <>
      <Head title="Make the decision" sub={`${co.question} Set the plan, then let 10,000 people react.`} />
      <div className="db-card dc">
        <div className="dc-price">
          <span className="db-label">New Standard price</span>
          <div className="dc-big"><span className="was">${p.from}</span><span className="arrow">→</span><span className="dotnum">${price}</span></div>
          <input type="range" min="0" max={p.values.length - 1} step="1" value={Math.max(0, p.values.indexOf(price))}
            onChange={(e) => setLv({ ...lv, [p.key]: p.values[+e.target.value] })} aria-label="New price" />
          <div className="dc-ticks">{p.values.map((v) => <span key={v}>${Math.round(v)}</span>)}</div>
        </div>
        <Seg label="Tell them why?" options={co.reasons} value={lv.framing} onChange={(v) => setLv({ ...lv, framing: v })} />
        {co.offers && <Seg label="When someone tries to cancel" options={co.offers} value={lv.saveOffer} onChange={(v) => setLv({ ...lv, saveOffer: v })} />}
        <div className="dc-go">
          <button className="land-cta" onClick={run} disabled={!!busy}>{busy ? busy : 'Run the imitation'}</button>
          {err && <span className="orange">{err}</span>}
          {result && !busy && (
            <span className="db-sub">Last run: {$M(result.gain.p50)} year-1 revenue vs doing nothing · beats doing nothing in {pct(result.pGain)} of {result.nFutures} futures. <button className="land-link" onClick={next}>See the crowd →</button></span>
          )}
        </div>
      </div>
    </>
  );
}

/* ---------------- 4. crowd ---------------- */
function CrowdScreen({ co, result, busy }) {
  if (!result) return <><Head title="The crowd reacts" /><Waiting busy={busy} /></>;
  const n = result.rep.nDisp, W = result.rep.series.length, f = result.frames;
  const end = [0, 0, 0, 0, 0]; for (let i = 0; i < n; i++) end[f[W * n + i]]++;
  return (
    <>
      <Head title="The crowd reacts" sub="Every dot is a person. Watch them move, week by week, from their plan to the exit." />
      <div className="db-card"><River frames={f} nDisp={n} weeks={W} labels={co.states} /></div>
      <div className="cr-stats">
        {[1, 2, 0, 3, 4].map((k) => (
          <div key={k}><i style={{ background: STATE_COLORS[k] }} /><span>{co.states[k]}</span><b className={k >= 3 ? 'orange' : ''}>{pct(end[k] / n)}</b></div>
        ))}
      </div>
    </>
  );
}

/* ---------------- 5. minds ---------------- */
function MindsScreen({ co, result, busy }) {
  const [w, setW] = useState(1);
  const series = result?.rep.series;
  useEffect(() => {
    if (!series) return;
    const id = setInterval(() => setW((x) => (x >= series.length ? 1 : x + 1)), 1100);
    return () => clearInterval(id);
  }, [series]);
  if (!result) return <><Head title="Inside the crowd's head" /><Waiting busy={busy} /></>;
  const s = series, why = result.rep.summary.whyLeft || {};
  const maxA = Math.max(...s.map((r) => r.anger), 1e-9), maxP = Math.max(...s.map((r) => r.press), 1e-9), maxC = Math.max(...s.map((r) => r.cancelRate), 1e-9);
  const tot = Object.entries(why).filter(([k]) => k !== 'normal churn').reduce((a, [, v]) => a + v, 0) || 1;
  const share = (k) => (why[k] || 0) / tot;
  const r = s[w - 1], a = r.anger / maxA;
  const heat = {
    notice: r.press / maxP,
    anger: a,
    fair: a * (0.35 + 0.65 * Math.min(1, share('feels unfair') * 1.6)),
    pain: (r.cancelRate / maxC) * (0.4 + 0.6 * Math.min(1, share('price pain') * 1.6)),
    habit: r.subs / s[0].subs,
  };
  return (
    <>
      <Head title="Inside the crowd's head" sub="Every dot has a mind. Here is the whole crowd's, week by week. Drag the brain to turn it." />
      <div className="mind">
        <div className="db-card"><Brain heat={heat} /></div>
        <div className="db-card mind-side">
          <span className="db-label">Week {w} of {s.length}</span>
          <input type="range" min="1" max={s.length} value={w} onChange={(e) => setW(+e.target.value)} aria-label="Week" />
          {REGIONS.map((g) => (
            <div className="mind-r" key={g.key}>
              <div className="mind-rh"><b>{g.name}</b><span>{Math.round(Math.min(1, heat[g.key]) * 100)}</span></div>
              <div className="mind-bar"><i style={{ width: `${Math.min(1, heat[g.key]) * 100}%`, background: g.key === 'habit' ? '#0d1011' : '#ff4d00' }} /></div>
              <span className="db-sub">{g.line}</span>
            </div>
          ))}
          <span className="db-fine">Brightness comes from the engine: crowd anger, press heat and why people left. Where each region sits on the brain is just a picture.</span>
        </div>
      </div>
    </>
  );
}

/* ---------------- 6. verdict ---------------- */
function VerdictScreen({ co, result, busy, decision }) {
  if (!result) return <><Head title="The verdict" /><Waiting busy={busy} /></>;
  const g = result.gain, extraLost = result.stats.subsLost.p50 - result.baseStats.subsLost.p50;
  const base = co.id === 'gym' ? 2e6 : 1e7, lossPct = extraLost / base;
  const word = result.pGain >= 0.9 && lossPct < 0.03 ? 'GO' : result.pGain >= 0.6 ? 'STAGE IT' : 'HOLD';
  const rec = decision?.recommendation, recS = rec && rec.scores.find((x) => x.id === rec.pickId);
  return (
    <>
      <Head title="The verdict" sub="A decision, not a guess." />
      <div className="vd">
        <div className={`vd-word ${word === 'HOLD' ? 'ink' : ''}`}>{word}</div>
        <div className="vd-nums">
          <div><b className={g.p50 > 0 ? 'o' : ''}>{$M(g.p50)}</b><span>year-1 revenue vs doing nothing</span></div>
          <div><b>{K(Math.max(0, extraLost))}</b><span>extra {co.unit} lost ({pct(lossPct, 1)})</span></div>
          <div><b>{pct(result.pGain)}</b><span>of {result.nFutures} futures beat doing nothing</span></div>
        </div>
        <p className="vd-why">
          {word === 'HOLD' ? `At this price, ${co.rival} wins too many people. Try a smaller step, or tell them why.` :
            word === 'STAGE IT' ? 'Worth doing, but roll it out to part of the base first and watch month-one churn.' :
              'Clears the bar in nearly every future.'}
        </p>
        {co.id === 'streamly' && recS && (
          <div className="db-card vd-full">
            <span className="db-label">Full decision run · {decision.run.futures.toLocaleString()} futures · {decision.run.strategiesSearched.toLocaleString()} plans searched</span>
            <b>{decision.plans.find((p) => p.id === rec.pickId)?.name}</b>
            <span className="db-sub">{$M(recS.p50, 1)} over 12 weeks · {recS.harmP50.toFixed(2)}% extra subscribers lost · passes in {pct(recS.passShare)} of futures</span>
          </div>
        )}
      </div>
    </>
  );
}

/* ---------------- soda: blind test ---------------- */
function ProofScreen({ soda }) {
  if (!soda) return <><Head title="Blind test" /><Waiting busy="Loading results…" /></>;
  const rows = soda.folds.map((fd) => ({ key: fd.held, name: soda.cities[fd.held].name, tax: soda.cities[fd.held].tax, m: fd.metrics }));
  const metrics = [['vol', 'Sales change in the city'], ['pt', 'Tax passed on to shelf price'], ['offset', 'Sales that moved across the city line']];
  const X = (v, lo, hi) => `${((v - lo) / (hi - lo)) * 100}%`;
  const ranges = { vol: [-0.8, 0.1], pt: [0, 1.4], offset: [-0.1, 0.8] };
  return (
    <>
      <Head title="Blind test: call a city it never saw" sub="Fitted on three cities, then asked about the fourth. Black is what really happened. Orange is the imitation, with its range." />
      <div className="pf">
        {metrics.map(([k, title]) => (
          <div className="db-card" key={k}>
            <span className="db-label">{title}</span>
            {rows.map((r) => {
              const m = r.m[k], [lo, hi] = ranges[k], hit = m.cal ? m.cal.inBand : m.inBand;
              return (
                <div className="pf-row" key={r.key}>
                  <span className="pf-city">{r.name} <em>{r.tax}¢/oz</em></span>
                  <div className="pf-track">
                    <i className="pf-band" style={{ left: X(m.cal ? m.cal.lo : m.p10, lo, hi), width: `calc(${X(m.cal ? m.cal.hi : m.p90, lo, hi)} - ${X(m.cal ? m.cal.lo : m.p10, lo, hi)})` }} />
                    <i className="pf-sim" style={{ left: X(m.p50, lo, hi) }} />
                    <i className="pf-real" style={{ left: X(m.real, lo, hi) }} />
                  </div>
                  <span className={`pf-hit ${hit ? '' : 'miss'}`}>{hit ? 'inside' : 'miss'}</span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <p className="db-fine" style={{ marginTop: 14 }}>Sources: Roberto et al. (JAMA 2019), Powell and Leider (2020–21), Powell et al. (2020), Léger and Powell (2021). Orange 'miss' means the real value fell outside the imitation's range. We show the misses too.</p>
    </>
  );
}
