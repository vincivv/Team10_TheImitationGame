import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BlindCompare } from './Blind.jsx';
import { Mark } from './Landing.jsx';
import { COMPANIES } from './companies.js';
import { LOGOS } from './logos.js';
import peacockLogo from './assets/logos/peacock.svg';
import disneyLogo from './assets/logos/disneyplus.svg';

// Multi-colour logos (not in Simple Icons) kept as image files; public-domain marks from Wikimedia Commons.
const LOGO_IMG = { peacock: peacockLogo, disneyplus: disneyLogo };
import GeoMap, { STATE_NAME } from './GeoMap.jsx';
import River, { STATE_COLORS } from './River.jsx';
import Brain, { REGIONS } from './Brain.jsx';
import Radial from './Radial.jsx';
import { DotColumns, DotRows, Swarm, Heatmap } from './Viz.jsx';
import { election as ELECTION } from '../packs/election.js';

// Dashboard: a company's own customers, rebuilt as synthetic twins, then a decision tested on them.
// Customers → Market → Decision → Crowd → Minds → Verdict, all in the sidebar with keyboard shortcuts.
const DATA = '/data/';
const getJSON = async (p) => { try { const r = await fetch(DATA + p); return r.ok ? r.json() : null; } catch { return null; } };
const $M = (v, d = 0) => `${v < 0 ? '−' : '+'}$${Math.abs(v / 1e6).toFixed(d)}M`;
const K = (v) => (Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : `${Math.round(v / 1e3).toLocaleString()}K`);
const pct = (v, d = 0) => `${(v * 100).toFixed(d)}%`;
const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const MOD = IS_MAC ? '⌘' : 'Ctrl ';
const ALT = IS_MAC ? '⌥' : 'Alt ';

const SIM_STEPS = [
  { id: 'customers', label: 'Customers', icon: 'users', group: 'Build' }, { id: 'market', label: 'Market', icon: 'map', group: 'Build' },
  { id: 'decision', label: 'Decision', icon: 'sliders', group: 'Test' },
  { id: 'crowd', label: 'Crowd', icon: 'flow', group: 'Results' }, { id: 'minds', label: 'Minds', icon: 'brain', group: 'Results' },
  { id: 'verdict', label: 'Verdict', icon: 'flag', group: 'Results' },
];
const ELECTION_STEPS = [
  { id: 'decision', label: 'Campaign', icon: 'sliders', group: 'Plan' },
  { id: 'crowd', label: 'Voters', icon: 'flow', group: 'Results' }, { id: 'market', label: 'Map', icon: 'map', group: 'Results' },
  { id: 'verdict', label: 'Verdict', icon: 'flag', group: 'Results' },
];
const EL_COLORS = ['#4ea3ff', '#2b5f9e', '#8d979a', '#a0432c', '#ff4d1f'];
// Blind-test companies: same build and results screens as Streamly, but the price rise is the real one,
// so there is no Decision step, and the last step reveals what really happened.
const BLIND_STEPS = SIM_STEPS;
const PROOF_STEPS = [{ id: 'market', label: 'Cities', icon: 'map', group: 'Case study' }, { id: 'proof', label: 'Blind test', icon: 'check', group: 'Case study' }];
const CITIES = [
  { key: 'philadelphia', name: 'Philadelphia', lon: -75.165, lat: 39.953 }, { key: 'seattle', name: 'Seattle', lon: -122.332, lat: 47.606 },
  { key: 'cook', name: 'Chicago (Cook County)', lon: -87.63, lat: 41.88 }, { key: 'oakland', name: 'Oakland', lon: -122.271, lat: 37.804 },
];
const DEFAULTS = {
  streamly: { stdNew: 15.99, framing: 'none', saveOffer: 'none', premPolicy: 'follow', adsNew: 6.99 },
  gym: { gymStd: 43.99, framing: 'none' },
  peacock: { blindPrice: 10.99, framing: 'reason', saveOffer: 'none' },
  disney: { blindPrice: 9.99, framing: 'reason', saveOffer: 'none' },
  d9: { ...ELECTION.defaultLevers },
};
const FILES = { streamly: ['streamly_subscribers.csv', '10,000,000'], gym: ['ironhaus_members.csv', '2,000,000'], peacock: ['peacock_subscribers · Jul 2025', '41,000,000'], disney: ['disney_plus_subscribers · Oct 2024', '54,000,000'] };

function Icon({ name }) {
  const P = {
    users: <><circle cx="9" cy="8" r="3.2" /><path d="M3.5 19c.6-3.2 2.9-5 5.5-5s4.9 1.8 5.5 5" /><circle cx="17" cy="9" r="2.4" /><path d="M16 14.2c2.3.2 4 1.8 4.5 4.8" /></>,
    map: <><path d="M3 6.5l5.5-2.5 7 2.5L21 4v13.5L15.5 20l-7-2.5L3 20z" /><path d="M8.5 4v13.5M15.5 6.5V20" /></>,
    sliders: <><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></>,
    flow: <><circle cx="5" cy="7" r="1.4" /><circle cx="9" cy="7" r="1.4" /><circle cx="13" cy="9" r="1.4" /><circle cx="17" cy="13" r="1.4" /><circle cx="19" cy="17" r="1.4" /><circle cx="5" cy="12" r="1.4" /><circle cx="9" cy="12" r="1.4" /><circle cx="5" cy="17" r="1.4" /></>,
    brain: <><path d="M9 4.5a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 .5V5.5A2.5 2.5 0 0 0 9 4.5z" /><path d="M15 4.5a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 .5" /></>,
    flag: <><path d="M5 21V4M5 4h11l-2 4 2 4H5" /></>,
    check: <><circle cx="12" cy="12" r="8" /><path d="M8.5 12.2l2.4 2.4 4.6-4.8" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    chev: <><path d="M8 10l4 4 4-4" /></>,
    out: <><path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10" /></>,
    file: <><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4" /></>,
    co_streamly: <path d="M9 7.5v9l7.5-4.5z" fill="currentColor" stroke="none" />,
    co_gym: <><path d="M4 9v6M7 7v10M17 7v10M20 9v6M7 12h10" strokeWidth="2.2" /></>,
    co_d9: <><path d="M5 10h14v9H5z" /><path d="M8.5 10l2-4.5 5 2.2-1.2 2.3" /><path d="M9 14.5h6" /></>,
    co_peacock: <text x="12" y="16.2" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="currentColor" stroke="none">P</text>,
    co_disney: <text x="12" y="16" textAnchor="middle" fontSize="10" fontWeight="700" fill="currentColor" stroke="none">D+</text>,
    co_soda: <><circle cx="9" cy="14" r="3" /><circle cx="15" cy="9" r="2.2" /><circle cx="15.5" cy="16" r="1.4" /></>,
  };
  return <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[name]}</svg>;
}
const Kbd = ({ k }) => <span className="kbd">{k}</span>;
// Company tile: the real company's mark when the fictional one stands in for it, else our own icon.
function CoAvatar({ c, sm }) {
  const cls = `ds-avatar${sm ? ' sm' : ''} ${c.id}${c.logo ? ` brand-${c.logo}` : ''}${c.wide ? ' wide' : ''}`;
  const title = c.logoNote || `Stands in for ${c.logoOf}`;
  if (c.logo && LOGO_IMG[c.logo]) {
    return <span className={cls} title={title}><img className="bl" src={LOGO_IMG[c.logo]} alt="" /></span>;
  }
  if (!c.logo || !LOGOS[c.logo]) return <span className={cls}><Icon name={`co_${c.id}`} /></span>;
  return (
    <span className={cls} title={title}>
      <svg className="bl" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={LOGOS[c.logo]} /></svg>
    </span>
  );
}

export default function Dashboard({ onSignOut }) {
  const [companyId, setCompanyId] = useState('streamly');
  const [step, setStep] = useState('customers');
  // phones: keep the active step tab visible in the swipeable tab row
  useEffect(() => { if (window.innerWidth <= 760) document.querySelector('.ds-nav button.on')?.scrollIntoView({ inline: 'center', block: 'nearest' }); }, [step]);
  const [levers, setLevers] = useState(DEFAULTS);
  const [meta, setMeta] = useState(null);
  const [res, setRes] = useState({});
  const [runs, setRuns] = useState([]);
  const [activeRun, setActiveRun] = useState(null);
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const [extra, setExtra] = useState({});
  const [switcher, setSwitcher] = useState(false);
  const worker = useRef(null);
  const blindCb = useRef(null);
  const listenBlind = useCallback((fn) => { blindCb.current = fn; }, []);
  const co = COMPANIES.find((c) => c.id === companyId);
  const steps = co.blind ? BLIND_STEPS : co.kind === 'proof' ? PROOF_STEPS : co.kind === 'election' ? ELECTION_STEPS : SIM_STEPS;
  const result = res[companyId] || null;

  useEffect(() => {
    const w = new Worker(new URL('./sim.worker.js', import.meta.url), { type: 'module' });
    worker.current = w;
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'blindProgress' || m.type === 'blindResult') { blindCb.current?.(m); return; }
      if (m.type === 'ready') setMeta(m.meta);
      if (m.type === 'progress') setBusy(`Imitating future ${m.k} of ${m.n}`);
      if (m.type === 'error') { setErr(m.message.split('\n')[0]); setBusy(null); }
      if (m.type === 'result') {
        setRes((r) => ({ ...r, [m.id]: m })); setBusy(null);
        const key = `${m.id}-${Date.now()}`;
        setRuns((rs) => [{ key, id: m.id, result: m, levers: m.levers }, ...rs].slice(0, 8));
        setActiveRun(key);
      }
    };
    w.postMessage({ type: 'init' });
    Promise.all([getJSON('results/decision_streaming.json'), getJSON('results/sodatax_test.json'), getJSON('results/search_gym.json'), getJSON('results/search_peacock.json'), getJSON('results/search_disney.json')])
      .then(([decision, soda, gym, peacock, disney]) => setExtra({ decision, soda, search: { gym, peacock, disney } }));
    return () => w.terminate();
  }, []);

  const run = (id = companyId, lv = levers[id]) => {
    const c = COMPANIES.find((x) => x.id === id);
    if (!worker.current || !meta || !c || !c.pack || busy) return;
    setErr(null); setBusy('Imitating…');
    worker.current.postMessage({ type: 'run', id, pack: c.pack, levers: lv, nFutures: 40, seed: 2026 });
  };
  useEffect(() => { if (meta && co.pack && !res[companyId] && !busy) run(); }, [meta, companyId]); // eslint-disable-line

  const switchTo = (id) => { setCompanyId(id); setSwitcher(false); const c = COMPANIES.find((x) => x.id === id); setStep(c.kind === 'proof' ? 'market' : c.kind === 'election' ? 'decision' : 'customers'); };

  // keyboard: ⌥1–⌥6 steps, ⌘K switch company, ⌘↵ run, Esc closes
  const keys = useRef({});
  keys.current = { steps, run, co };
  useEffect(() => {
    const on = (e) => {
      const { steps: st, run: go, co: c } = keys.current;
      const mod = IS_MAC ? e.metaKey : e.ctrlKey;
      if (e.altKey && /^Digit[1-9]$/.test(e.code)) { const s = st[+e.code.slice(5) - 1]; if (s) { e.preventDefault(); setStep(s.id); } }
      else if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); setSwitcher((v) => !v); }
      else if (mod && e.key === 'Enter' && c.pack) { e.preventDefault(); go(); }
      else if (e.key === 'Escape') setSwitcher(false);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const groups = [...new Set(steps.map((s) => s.group))];
  const stepLabel = steps.find((s) => s.id === step)?.label;

  return (
    <div className="ds">
      <aside className="ds-side">
        <div className="ds-brand"><Mark /> <span>The Imitation Game</span></div>

        <div className="ds-sw">
          <button className="ds-co" onClick={() => setSwitcher((v) => !v)} aria-expanded={switcher}>
            <CoAvatar c={co} />
            <span className="ds-co-t"><b>{co.name}</b><em>{co.kind === 'proof' ? 'Case study' : co.kind === 'election' ? 'Just for fun · 13,000 voters' : `${co.size}`}</em></span>
            <Kbd k={`${MOD}K`} />
          </button>
          {switcher && (
            <div className="ds-menu" role="menu">
              <span className="ds-menu-h">Switch company</span>
              {COMPANIES.map((c) => (
                <button key={c.id} role="menuitem" className={c.id === companyId ? 'on' : ''} onClick={() => switchTo(c.id)}>
                  <CoAvatar c={c} sm />
                  <span className="ds-co-t"><b>{c.name}</b><em>{c.what}{c.blind ? '' : c.kind === 'proof' ? ' · case study' : c.kind === 'election' ? ' · for fun' : ''}</em></span>
                  {c.id === companyId && <span className="ds-tick">✓</span>}
                </button>
              ))}
            </div>
          )}
        </div>

        {co.pack && (
          <button className="ds-new" onClick={() => setStep('decision')}><Icon name="plus" /> New simulation <Kbd k={`${ALT}3`} /></button>
        )}

        <nav className="ds-nav">
          {groups.map((g) => (
            <div key={g} className="ds-group">
              <span className="ds-gh">{g}</span>
              {steps.filter((s) => s.group === g).map((s) => {
                const i = steps.indexOf(s);
                return (
                  <button key={s.id} className={step === s.id ? 'on' : ''} onClick={() => setStep(s.id)}>
                    <Icon name={s.icon} /><span>{s.label}</span><Kbd k={`${ALT}${i + 1}`} />
                  </button>
                );
              })}
            </div>
          ))}
          {runs.filter((r) => r.id === companyId).length > 0 && (
            <div className="ds-group">
              <span className="ds-gh">Recent runs</span>
              {runs.filter((r) => r.id === companyId).slice(0, 4).map((r) => {
                const w = verdictWord(r.result, co);
                return (
                  <button key={r.key} className={`ds-run ${r.key === activeRun ? 'on' : ''}`} onClick={() => { setRes((x) => ({ ...x, [companyId]: r.result })); setLevers((l) => ({ ...l, [companyId]: { ...l[companyId], ...r.levers } })); setActiveRun(r.key); setStep('verdict'); }}>
                    <span className="ds-run-t">{runLabel(co, r.result)}</span>{!co.blind && <span className={`ds-pill ${w === 'HOLD' ? 'bad' : 'good'}`}>{w}</span>}
                  </button>
                );
              })}
            </div>
          )}
        </nav>

        <div className="ds-foot">
          <span className="ds-avatar me">AT</span>
          <span className="ds-co-t"><b>Akmal Tratatatov</b><em><i className={`ds-live ${meta ? 'on' : ''}`} />{meta ? (busy || 'Engine ready') : 'Loading people…'}</em></span>
          <button className="ds-icon-btn" onClick={onSignOut} aria-label="Sign out" title="Sign out"><Icon name="out" /></button>
        </div>
      </aside>

      <div className="ds-body dark" onMouseDown={() => setSwitcher(false)}>
        <div className="ds-top">
          <span className="ds-crumb">{co.name} <i>/</i> <b>{stepLabel}</b></span>
          <span className="ds-top-r">
            {busy && <span className="ds-busy"><span className="si-spin dark" />{busy}</span>}
            {co.pack && <button className="ds-run-btn" onClick={() => run()} disabled={!meta || !!busy}>Run simulation <Kbd k={`${MOD}↵`} /></button>}
          </span>
        </div>
        <main className={`db-main ${step === 'market' || step === 'decision' ? 'full' : ''}`}>
          {step === 'customers' && <CustomersScreen co={co} result={result} meta={meta} />}
          {step === 'market' && co.kind === 'election' && <ElectionMap co={co} result={result} busy={busy} next={() => setStep('verdict')} />}
          {step === 'market' && co.kind !== 'election' && <MarketScreen co={co} result={result} meta={meta} next={() => { const i = steps.findIndex((x) => x.id === 'market'); setStep(steps[i + 1].id); }} nextLabel={steps[steps.findIndex((x) => x.id === 'market') + 1]?.label} />}
          {step === 'decision' && co.kind === 'election' && <ElectionDecision co={co} lv={levers[co.id]} setLv={(v) => setLevers({ ...levers, [co.id]: v })} run={() => run()} busy={busy} err={err} result={result} next={() => setStep('crowd')} />}
          {step === 'decision' && co.kind !== 'election' && <DecisionScreen co={co} lv={levers[co.id]} setLv={(v) => setLevers({ ...levers, [co.id]: v })} run={() => run()} busy={busy} err={err} result={result} next={() => setStep('crowd')} reset={() => { const lv = { ...DEFAULTS[co.id] }; setLevers({ ...levers, [co.id]: lv }); run(co.id, lv); }} blind={co.blind ? { worker: worker.current, meta, listen: listenBlind } : null} />}
          {step === 'crowd' && <CrowdScreen co={co} result={result} busy={busy} />}
          {step === 'minds' && <MindsScreen co={co} result={result} busy={busy} />}
          {step === 'verdict' && co.kind === 'election' && <ElectionVerdict co={co} result={result} busy={busy} />}
          {step === 'verdict' && co.kind !== 'election' && <VerdictScreen co={co} result={result} busy={busy} decision={extra.decision} search={extra.search?.[co.id]} blind={co.blind ? { worker: worker.current, meta, listen: listenBlind } : null} reset={() => { const lv = { ...DEFAULTS[co.id] }; setLevers({ ...levers, [co.id]: lv }); run(co.id, lv); }} runLabel={runLabel(co, result)} onTry={(lv) => { const next = { ...levers[co.id], ...lv }; setLevers({ ...levers, [co.id]: next }); run(co.id, next); }} />}
          {step === 'proof' && <ProofScreen soda={extra.soda} />}
          {step !== 'market' && step !== 'decision' && <Next steps={steps} step={step} setStep={setStep} />}
        </main>
      </div>
    </div>
  );
}

function runLabel(co, r) {
  if (!r) return '';
  if (co.kind === 'election') return `${r.levers.focus} · ${r.levers.tone} · ${r.levers.budget}`;
  if (co.blind) { const L = r.levers, why = co.reasons.find(([v]) => v === L.framing)?.[1] || ''; return `${co.priceLabel} $${L.blindPrice}${L.blindPrice === co.real ? ' (real)' : ''} · ${why}`; }
  const L = r.levers, why = co.reasons.find(([v]) => v === L.framing)?.[1] || '';
  const offer = co.offers && L.saveOffer && L.saveOffer !== 'none' ? ' · ' + co.offers.find(([v]) => v === L.saveOffer)?.[1] : '';
  return '$' + L[co.price.key] + ' · ' + why + offer;
}

function verdictWord(result, co) {
  if (co.kind === 'election') return result.winProb >= 0.5 ? 'FAVOURED' : 'UPHILL';
  const extraLost = result.lostPaired?.p50 ?? (result.stats.subsLost.p50 - result.baseStats.subsLost.p50), lossPct = extraLost / (co.id === 'gym' ? 2e6 : co.id === 'peacock' ? 41e6 : co.id === 'disney' ? 54e6 : 1e7);
  if (co.price?.from && Number(result.levers?.[co.price.key]) === co.price.from) return 'NO CHANGE';
  // same harm limit as the decision search (data/decision_config.json: at most 1.5% extra subscribers lost)
  if (lossPct > 0.015) return 'HOLD';
  return result.pGain >= 0.9 ? 'GO' : result.pGain >= 0.6 ? 'STAGE IT' : 'HOLD';
}

function Head({ title }) {
  return <header className="db-head"><h1>{title}</h1></header>;
}
function Next({ steps, step, setStep }) {
  const i = steps.findIndex((s) => s.id === step);
  if (i < 0 || i >= steps.length - 1) return null;
  return <div className="db-next"><button className="ds-next" onClick={() => setStep(steps[i + 1].id)}>Next: {steps[i + 1].label} <Kbd k={`${ALT}${i + 2}`} /></button></div>;
}
function Waiting({ busy }) { return <div className="db-wait"><span className="si-spin dark" />{busy || 'Imitating…'}</div>; }

/* ---------------- 1. customers ---------------- */
const AGE_BANDS = [[18, 24], [25, 34], [35, 44], [45, 54], [55, 64], [65, 120]];
const AGE_COL = ['#ffe3b0', '#ffd166', '#ffb04a', '#ff8a3d', '#ff6a2a', '#ff4d1f'];
function CustomersScreen({ co, result, meta }) {
  const [more, setMore] = useState(false);
  const stats = useMemo(() => {
    if (!meta) return null;
    const n = meta.src.length, ages = new Array(AGE_BANDS.length).fill(0), st = {};
    let fem = 0;
    for (let i = 0; i < n; i++) {
      const a = meta.states.age[i]; const b = AGE_BANDS.findIndex(([lo, hi]) => a >= lo && a <= hi); if (b >= 0) ages[b]++;
      if (meta.states.female[i]) fem++;
      const s2 = meta.states.names[meta.states.of[i]]; st[s2] = (st[s2] || 0) + 1;
    }
    const plans = [0, 0, 0];
    if (result) { const f = result.frames; for (let i = 0; i < result.rep.nDisp; i++) { const k = f[i]; if (k < 3) plans[k]++; } }
    const pt = plans.reduce((a, b) => a + b, 0) || 1;
    return { n, ages: ages.map((v) => v / n), fem: fem / n, states: Object.entries(st).sort((a, b) => b[1] - a[1]).slice(0, 7).map(([s2, v]) => [s2, v / n]), plans: plans.map((v) => v / pt), hasPlans: !!result };
  }, [meta, result]);
  const [file, rows] = FILES[co.id];
  return (
    <>
      <Head title="Your customers" />
      <div className="cu-flow">
        <div className="db-card cu-src">
          <span className="cu-file"><Icon name="file" /></span>
          <div className="cu-src-t"><b>{file}</b><span className="db-sub">{rows} rows · age, sex, state, plan, tenure</span></div>
          <span className="ds-pill good">Matched</span>
        </div>
        <span className="cu-arrow" aria-hidden="true">→</span>
        <div className="db-card cu-twins"><span className="dotnum">12,000</span><span className="db-sub">synthetic twins</span></div>
        <span className="cu-arrow" aria-hidden="true">→</span>
        <div className="db-card cu-mind"><b>Each twin gets a mind</b><span className="db-sub">price pain · fairness · anger · habit · friends</span></div>
      </div>
      {!stats ? <Waiting busy="Building the twins…" /> : (
        <div className="cu-grid">
          <div className="db-card"><span className="db-label">Age · one dot ≈ {co.id === 'gym' ? '5,000' : '25,000'} {co.unit}</span>
            <DotColumns items={stats.ages.map((v, i) => ({ value: v, color: AGE_COL[i], label: `${AGE_BANDS[i][0]}${i === AGE_BANDS.length - 1 ? '+' : `–${AGE_BANDS[i][1]}`}` }))} />
          </div>
          <div className="db-card"><span className="db-label">Sex</span>
            <DotRows items={[{ label: 'Women', value: stats.fem, color: '#ff8a3d' }, { label: 'Men', value: 1 - stats.fem, color: '#ffd166' }]} />
            <span className="db-label" style={{ marginTop: 18 }}>Plan today</span>
            {stats.hasPlans ? <DotRows items={[1, 0, 2].map((k) => ({ label: co.states[k], value: stats.plans[k], color: STATE_COLORS[k] }))} /> : <span className="db-sub">Counting plans…</span>}
          </div>
          <div className="db-card"><span className="db-label">Where they live</span>
            <DotRows items={stats.states.map(([s2, v]) => ({ label: STATE_NAME[s2] || s2, value: v, color: '#ff8a3d', text: pct(v, 1) }))} />
          </div>
        </div>
      )}
      <p className="db-fine">Demo data, simulated from NVIDIA's census-based personas. <button className="ds-link" onClick={() => setMore((v) => !v)}>{more ? 'Hide' : 'Bring your own data'}</button>
        {more && ' Upload a table with age, sex, state and plan (or connect a warehouse); the twins are re-weighted to your mix and the behaviour laws re-fitted on your own past price changes.'}</p>
    </>
  );
}

/* phones: panels stack under the visual instead of floating beside it */
function useNarrow() {
  const [n, setN] = useState(() => typeof window !== 'undefined' && window.innerWidth <= 760);
  useEffect(() => { const f = () => setN(window.innerWidth <= 760); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  return n;
}

/* ---------------- 2. market ---------------- */
const COUNTRIES = [['United States', 'ready', '71,160 NVIDIA personas'], ['Canada', 'soon'], ['United Kingdom', 'soon'], ['Germany', 'soon'], ['Japan', 'soon'], ['India', 'soon']];
function MarketScreen({ co, result, meta, next, nextLabel }) {
  const narrow = useNarrow();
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
  const title = level === 'world' ? 'Pick a market' : proof ? 'Four real soda taxes' : 'Who leaves, state by state';
  const sub = level === 'world' ? 'Every crowd is built from real census-style personas. Click the United States.'
    : proof ? 'Philadelphia, Seattle, Chicago and Oakland taxed sugary drinks. The engine was asked to call each one blind.'
      : `${co.name}'s customers, state by state. Orange states lose the most people under the current plan.`;
  return (
    <div className="mk-full">
      <GeoMap level={level} onLevel={setLevel} values={proof ? null : values} selected={proof ? null : s} onSelect={setSel} cities={proof ? CITIES : null} height={narrow ? '46vh' : 'calc(100vh - 56px)'} padRight={narrow ? 0 : 340} padTop={narrow ? 0 : 70} />
      <div className="mk-title"><h1>{title}</h1></div>
      {level === 'us' && !proof && !result && <div className="mk-wait"><Waiting /></div>}
      <div className="mk-float">
        {level === 'world' && (
          <div className="mk-card">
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
          <div className="mk-card">
            <span className="db-label">The four taxes</span>
            <ul className="mk-list">{CITIES.map((c) => <li key={c.key}><span>{c.name}</span></li>)}</ul>
          </div>
        )}
        {level === 'us' && !proof && a && (
          <div className="mk-card state-card">
            <span className="db-label">{STATE_NAME[s]}</span>
            <span className="dotnum o">{pct(a.left / a.n)}</span>
            <span className="db-sub">leave within 12 weeks</span>
            <div className="mk-kv"><span>People simulated</span><b>{a.n.toLocaleString()}</b><span>Stands for</span><b>{K((a.n / result.rep.nDisp) * scale)} {co.unit}</b><span>Average age</span><b>{Math.round(a.age / a.n)}</b></div>
          </div>
        )}
        {level === 'us' && !proof && ranked.length > 0 && (
          <div className="mk-card">
            <span className="db-label">Most likely to leave</span>
            <ol className="mk-list">{ranked.slice(0, 5).map(([st, x]) => <li key={st}><button onClick={() => setSel(st)}>{STATE_NAME[st]}</button><b>{pct(x.left / x.n)}</b></li>)}</ol>
            <span className="db-label" style={{ marginTop: 14 }}>Most loyal</span>
            <ol className="mk-list">{ranked.slice(-3).reverse().map(([st, x]) => <li key={st}><button onClick={() => setSel(st)}>{STATE_NAME[st]}</button><b>{pct(x.left / x.n)}</b></li>)}</ol>
          </div>
        )}
      </div>
      {level === 'us' && nextLabel && <button className="ds-next mk-next" onClick={next}>Next: {nextLabel}</button>}
    </div>
  );
}

/* ---------------- 3. decision: control panel + radial crowd flow ---------------- */
function Seg({ label, options, value, onChange }) {
  return (
    <div className="dp-row">
      <span className="dp-label">{label}</span>
      <div className="dp-seg">{options.map(([v, l]) => <button key={String(v)} className={String(value) === String(v) ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>)}</div>
    </div>
  );
}
function DecisionScreen({ co, lv, setLv, run, busy, err, result, next, reset, blind }) {
  const [turn, setTurn] = useState(true);
  const [links, setLinks] = useState(true);
  const [ps, setPs] = useState(1);
  const p = co.price, price = lv[p.key];
  const extraLost = result ? (result.lostPaired?.p50 ?? result.stats.subsLost.p50 - result.baseStats.subsLost.p50) : 0;
  const isReal = co.blind && result && Object.entries(DEFAULTS[co.id]).every(([k, v]) => String(result.levers[k]) === String(v));
  return (
    <>
    <div className="dc-full">
      <Radial frames={result?.frames} nDisp={result?.rep.nDisp} weeks={result?.rep.series.length} labels={co.states} playKey={result} turning={turn} pointSize={ps} links={links} />
      <div className="dc-title"><span className="dp-label">New simulation · {co.name}</span><h1>What if {co.priceLabel || 'Standard'} costs <em>${price}</em>?</h1></div>
      <aside className="dp">
        <div className="dp-sec">
          <span className="dp-h">Plan</span>
          <div className="dp-row">
            <span className="dp-label">{co.priceLabel || 'Standard'} price <b>${p.from} → ${price}</b></span>
            <input type="range" min="0" max={p.values.length - 1} step="1" value={Math.max(0, p.values.indexOf(price))} onChange={(e) => setLv({ ...lv, [p.key]: p.values[+e.target.value] })} aria-label="New price" />
          </div>
          <Seg label="Message" options={co.reasons} value={lv.framing} onChange={(v) => setLv({ ...lv, framing: v })} />
          {co.offers && <Seg label="Cancel flow" options={co.offers} value={lv.saveOffer} onChange={(v) => setLv({ ...lv, saveOffer: v })} />}
          <button className="dp-run" onClick={run} disabled={!!busy}>{busy ? busy : 'Run simulation'} {!busy && <Kbd k={`${MOD}↵`} />}</button>
          {co.blind && <button className="dp-reset" onClick={reset} disabled={!!busy}>↺ Use {co.name}'s real price rise</button>}
          {err && <span className="dp-err">{err}</span>}
        </div>
        <div className="dp-sec">
          <span className="dp-h">View</span>
          <label className="dp-tog"><span>Turning</span><input type="checkbox" checked={turn} onChange={(e) => setTurn(e.target.checked)} /></label>
          <label className="dp-tog"><span>Links</span><input type="checkbox" checked={links} onChange={(e) => setLinks(e.target.checked)} /></label>
          <div className="dp-row"><span className="dp-label">Point size</span><input type="range" min="0.6" max="2.2" step="0.1" value={ps} onChange={(e) => setPs(+e.target.value)} aria-label="Point size" /></div>
        </div>
      </aside>
      <div className="dc-read">
        {result ? (<>
          <div><span className="dp-label">Answer</span><b className={verdictWord(result, co) === 'HOLD' ? '' : 'o'}>{verdictWord(result, co)}</b></div>
          <div><span className="dp-label">Year-1 revenue</span><b className={result.gain.p50 > 0 ? 'o' : ''}>{$M(result.gain.p50)}</b></div>
          <div><span className="dp-label">Extra {co.unit} lost</span><b>{K(Math.max(0, extraLost))}</b></div>
          <div><span className="dp-label">Futures that beat doing nothing</span><b>{pct(result.pGain)}</b></div>
          <span className="dp-meta">{result.nFutures} futures · {(result.ms / 1000).toFixed(1)}s · median future shown</span>
        </>) : <span className="dp-meta">{busy || 'Waiting for the engine…'}</span>}
      </div>
      {result && <button className="dc-next" onClick={next}>Next: Crowd <Kbd k={`${ALT}4`} /></button>}
      {blind && result && <span className="dc-scroll">{isReal ? 'Scroll down: compared with real data ↓' : ''}</span>}
    </div>
    {blind && result && (
      <div className="dc-below">
        {isReal ? <BlindCompare caseId={co.blind} worker={blind.worker} meta={blind.meta} listen={blind.listen} runKey={result} />
          : <section className="rp"><div className="rp-b dc-note">Real data exists only for {co.name}'s actual price rise. Click <b>↺ Use {co.name}'s real price rise</b> to run it and compare with what really happened.</div></section>}
      </div>
    )}
    </>
  );
}

/* ---------------- 4. crowd ---------------- */
const WHY_COL = { 'feels unfair': '#ff2e1f', 'price pain': '#ff8a3d', 'rival deal': '#b07cff', 'friends leaving': '#ffd166', 'normal churn': '#5c6669' };
function whyRows(result, skipNormal = false) {
  const why = { ...(result?.rep.summary.whyLeft || {}) };
  if (skipNormal) delete why['normal churn'];
  const tot = Object.values(why).reduce((a, b) => a + b, 0) || 1;
  return Object.entries(why).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: k[0].toUpperCase() + k.slice(1), value: v / tot, color: WHY_COL[k] || '#ff8a3d' }));
}
function CrowdScreen({ co, result, busy }) {
  if (!result) return <><Head title="The crowd reacts" /><Waiting busy={busy} /></>;
  const n = result.rep.nDisp, W = result.rep.series.length, f = result.frames;
  const end = [0, 0, 0, 0, 0]; for (let i = 0; i < n; i++) end[f[W * n + i]]++;
  return (
    <>
      <Head title="The crowd reacts" />
      <div className="cr-wrap">
        <div className="bare"><River frames={f} nDisp={n} weeks={W} labels={co.states} height={520} colors={co.kind === 'election' ? EL_COLORS : STATE_COLORS} /></div>
        <div className="cr-side">
          {co.kind !== 'election' && <div className="db-card"><span className="db-label">Why people left</span><DotRows items={whyRows(result)} /></div>}
          <div className="db-card"><span className="db-label">Where everyone ended up · week {W}</span>
            <DotRows items={(co.kind === 'election' ? [0, 1, 2, 3, 4] : [1, 0, 2, 3, 4]).map((k) => ({ label: co.states[k], value: end[k] / n, color: (co.kind === 'election' ? EL_COLORS : STATE_COLORS)[k] }))} />
          </div>
        </div>
      </div>
    </>
  );
}

/* ---------------- 5. minds: emotion heatmap ---------------- */
function MindsScreen({ co, result, busy }) {
  const [w, setW] = useState(1);
  const series = result?.rep.series;
  useEffect(() => {
    if (!series) return;
    const id = setInterval(() => setW((x) => (x >= series.length ? 1 : x + 1)), 900);
    return () => clearInterval(id);
  }, [series]);
  const rows = useMemo(() => {
    if (!series) return null;
    const why = result.rep.summary.whyLeft || {};
    const tot = Object.entries(why).filter(([k]) => k !== 'normal churn').reduce((a, [, v]) => a + v, 0) || 1;
    const share = (k) => (why[k] || 0) / tot;
    const maxA = Math.max(...series.map((r) => r.anger), 1e-9), maxP = Math.max(...series.map((r) => r.press), 1e-9), maxC = Math.max(...series.map((r) => r.cancelRate), 1e-9);
    return REGIONS.map((g) => ({
      key: g.key, name: g.name, line: g.line,
      values: series.map((r) => {
        const a = r.anger / maxA;
        if (g.key === 'notice') return r.press / maxP;
        if (g.key === 'anger') return a;
        if (g.key === 'fair') return a * (0.35 + 0.65 * Math.min(1, share('feels unfair') * 1.6));
        if (g.key === 'pain') return (r.cancelRate / maxC) * (0.4 + 0.6 * Math.min(1, share('price pain') * 1.6));
        return r.subs / series[0].subs;
      }),
    }));
  }, [series, result]);
  if (!result) return <><Head title="What the crowd felt" /><Waiting busy={busy} /></>;
  return (
    <>
      <Head title="What the crowd felt" />
      <div className="rp-grid">
        <section className="rp">
          <div className="rp-h"><span>Emotion signals · week by week</span><span>Week {w} of {series.length}</span></div>
          <div className="rp-b"><Heatmap rows={rows} weeks={series.length} current={w} /></div>
          <div className="rp-f">Brighter cells: more of the crowd felt it that week. Signals come from the engine's crowd anger, press heat and reasons for leaving.</div>
        </section>
        <div className="rp-col">
          <section className="rp">
            <div className="rp-h"><span>This week</span><span>W{String(w).padStart(2, '0')}</span></div>
            <table className="rp-t">
              <tbody>{rows.map((r) => (
                <tr key={r.key}><td>{r.name}</td><td className="rp-bar"><i style={{ width: `${Math.round(Math.min(1, r.values[w - 1]) * 100)}%` }} /></td><td className="n">{Math.round(Math.min(1, r.values[w - 1]) * 100)}</td></tr>
              ))}</tbody>
            </table>
          </section>
          <section className="rp">
            <div className="rp-h"><span>Why the extra people left</span></div>
            <div className="rp-b"><DotRows items={whyRows(result, true)} /></div>
          </section>
        </div>
      </div>
    </>
  );
}

/* ---------------- 6. verdict: a decision memo ---------------- */
const ACTION_WORD = { roll_out: 'GO', stage: 'STAGE IT', pilot: 'PILOT FIRST', hold: 'HOLD' };
const ACTION_WHY = {
  roll_out: 'Clears every limit in nearly every future. Roll it out.',
  stage: 'Worth doing. Roll it out to part of the base first, then the rest.',
  pilot: 'Run it on a small group first and watch month-one churn before rolling out.',
  hold: 'No plan clears the limits. Keep the price and redesign the plan.',
};
function VerdictScreen({ co, result, busy, decision, search, runLabel, onTry, blind, reset }) {
  if (!result) return <><Head title="Decision memo" /><Waiting busy={busy} /></>;
  const quickWord = verdictWord(result, co);
  // The offline decision search (1,920 plans × 1,000 futures) picked one plan. Its full memo is shown only when
  // YOUR run is that plan; any other run gets a memo built from your own run, plus a pointer to the pick.
  const pick = co.id === 'streamly' ? decision?.recommendation : null;
  const pickPlan = pick && decision.plans.find((x) => x.id === pick.pickId), pickS = pick && pick.scores.find((x) => x.id === pick.pickId);
  const isPick = !!pickPlan && Object.entries(pickPlan.levers).every(([k, v]) => String(result.levers[k]) === String(v));
  const rec = isPick ? pick : null;
  const recPlan = rec && pickPlan, recS = rec && pickS;
  const story = rec ? decision.narrative : null; // the decision run's plain-language account (engine/decision.js)
  // keep the memo short: the three lines that matter most from each list
  const top = (items, keep) => { if (!items) return null; const hit = items.filter((x) => keep.some((k) => x.startsWith(k))); return (hit.length ? hit : items).slice(0, 3); };
  const doList = top(story?.do, ['Launch', 'Expand', 'Use ']);
  const dontList = top(story?.dont, ["Don't roll out", "Don't go beyond", "Don't rely"]);
  const riskList = story?.risks?.filter((x) => !/cluster|early signal/i.test(x)).slice(0, 3);
  // how the competitor is likely to react, shown before the next steps (the playbook caveat goes in the footer)
  const rivalList = story?.rival?.filter((x) => x !== decision.rivalNote).slice(0, 3);
  const word = rec ? (ACTION_WORD[rec.action] || String(rec.action).toUpperCase()) : quickWord;
  const extraLost = result.lostPaired?.p50 ?? (result.stats.subsLost.p50 - result.baseStats.subsLost.p50), base = co.id === 'gym' ? 2e6 : co.id === 'peacock' ? 41e6 : co.id === 'disney' ? 54e6 : 1e7;
  const today = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const why = rec ? ACTION_WHY[rec.action] : word === 'NO CHANGE' ? 'Same price as today, so nothing to gain or lose. Pick a new price on the Decision step.' : word === 'HOLD' ? (extraLost / base > 0.015 ? `Loses ${pct(extraLost / base, 1)} of ${co.unit}, over the 1.5% limit. Try a smaller step, explain the rise, or offer a cheaper plan.` : `At this price ${co.rival} wins too many people. Try a smaller step, or explain the rise.`) : word === 'STAGE IT' ? 'Worth doing; start with part of the base and watch month-one churn.' : 'Clears the bar in nearly every future.';
  return (
    <div className="memo">
      <header className="memo-h">
        <div>
          <span className="rp-k">Decision memo · {co.name} · {today}</span>
          <h1>{rec ? recPlan?.name : `${co.priceLabel || 'Standard'} at $${result.levers[co.price.key]}${co.blind && Number(result.levers[co.price.key]) === co.real ? ' (the real price)' : ''}`}</h1>
        </div>
        <span className={`memo-badge ${word === 'HOLD' ? 'hold' : ''}`}>{word}</span>
      </header>
      <div className="memo-meta">
        {rec && <span>Full decision run · {decision.run.futures.toLocaleString()} futures · {decision.run.strategiesSearched.toLocaleString()} plans searched</span>}
        {rec && <span>Confidence: <b>{rec.grade}</b></span>}
        <span>Your run: <b>{runLabel}</b></span>
      </div>
      <div className="rp-grid">
        <div className="rp-col">
          {!pickPlan && search?.pick && !Object.entries(search.pick.levers).every(([k, v]) => String(result.levers[k]) === String(v)) && (
            <section className="rp memo-pick">
              <div className="rp-h"><span>{search.pick.withinLimits ? 'Our search recommends' : 'No plan clears the limits · the safest one'}</span><span>{search.plansSearched} plans · {search.futures} futures each</span></div>
              <div className="rp-b"><b>{search.pick.label}</b><p>{$M(search.pick.gainP50, 1)} in year 1 (median) · {(search.pick.lossPct * 100).toFixed(2)}% extra {co.unit} lost · beats doing nothing in {pct(search.pick.pGain)} of futures</p>
                {onTry && <button className="bt-btn" onClick={() => onTry(search.pick.levers)}>Run this plan →</button>}</div>
            </section>
          )}
          {pickPlan && !isPick && (
            <section className="rp memo-pick">
              <div className="rp-h"><span>Our full search recommends</span><span>{decision.run.strategiesSearched.toLocaleString()} plans · {decision.run.futures.toLocaleString()} futures</span></div>
              <div className="rp-b"><b>{pickPlan.description}</b><p>{$M(pickS.p50, 1)} in 12 weeks (median) · {pickS.harmP50.toFixed(2)}% extra subscribers lost · passes in {pct(pickS.passShare)} of futures</p>
                {onTry && <button className="bt-btn" onClick={() => onTry(pickPlan.levers)}>Run this plan →</button>}</div>
            </section>
          )}
          <section className="rp">
            <div className="rp-h"><span>{rec ? 'Recommendation' : 'Your plan'}</span></div>
            <div className="rp-b memo-rec"><b>{word}.</b> {story ? story.summary : why}</div>
          </section>
          <MemoList title={`How ${co.rival} would react`} items={rivalList} foot={decision?.rivalNote} />
          <MemoList title="Next steps" items={doList} tone="do" ordered />
          <section className="rp">
            <div className="rp-h"><span>Key figures</span><span>vs doing nothing</span></div>
            <table className="rp-t">
              <tbody>
                {rec && (<>
                  <tr><td>Revenue gain, 12 weeks (median)</td><td className="n o">{$M(recS.p50, 1)}</td></tr>
                  <tr><td>80% of futures fall between</td><td className="n">{$M(recS.p10, 0)} and {$M(recS.p90, 0)}</td></tr>
                  <tr><td>Extra subscribers lost</td><td className="n">{recS.harmP50.toFixed(2)}%</td></tr>
                  <tr><td>Futures that pass the limits</td><td className="n">{pct(recS.passShare)}</td></tr>
                </>)}
                <tr className="sub"><td>{rec ? 'Your run · ' : ''}Year-1 revenue · {result.nFutures} futures</td><td className="n">{$M(result.gain.p50)}</td></tr>
                <tr className="sub"><td>{rec ? 'Your run · ' : ''}Extra {co.unit} lost</td><td className="n">{K(Math.max(0, extraLost))} ({pct(extraLost / base, 1)})</td></tr>
                <tr className="sub"><td>{rec ? 'Your run · ' : ''}Futures that beat doing nothing</td><td className="n">{pct(result.pGain)}</td></tr>
              </tbody>
            </table>
          </section>
          {rec && rec.tests && (
            <section className="rp">
              <div className="rp-h"><span>Checks</span><span>{rec.tests.filter((t) => t.pass).length} of {rec.tests.length} pass</span></div>
              <table className="rp-t">
                <tbody>{rec.tests.map((t) => <tr key={t.id}><td><i className={`chk ${t.pass ? 'ok' : 'no'}`} />{t.label}</td><td className="n dim">{t.detail}</td></tr>)}</tbody>
              </table>
            </section>
          )}
        </div>
        <div className="rp-col">
          <section className="rp">
            <div className="rp-h"><span>Outcome distribution · each dot is one future</span><span>{rec ? `${decision.run.futures.toLocaleString()} futures` : `${result.nFutures} futures`}</span></div>
            <div className="rp-b"><Swarm values={rec ? recPlan?.value : result.gains} fmt={(v) => $M(v, 1)} height={300} /></div>
            <div className="rp-f">Gain vs doing nothing, {rec ? '12-week revenue' : 'year-1 revenue'}. Dots right of the dashed line make money.</div>
          </section>
          <MemoList title="Don't" items={dontList} tone="dont" />
          <MemoList title="Main risks" items={riskList} foot={story?.caveat} />
          <section className="rp">
            <div className="rp-h"><span>Further reading</span></div>
            <div className="rp-b"><a className="vd2-link" href="/app/index.html" target="_blank" rel="noopener">Engine view: rival moves, segments, assumptions ↗</a></div>
          </section>
        </div>
      </div>
      {blind && (Object.entries(DEFAULTS[co.id]).every(([k, v]) => String(result.levers[k]) === String(v))
        ? <BlindCompare caseId={co.blind} worker={blind.worker} meta={blind.meta} listen={blind.listen} runKey={result} />
        : <section className="rp"><div className="rp-b dc-note">Real data exists only for {co.name}'s actual price rise. <button className="dp-reset inline" onClick={reset}>↺ Run {co.name}'s real price rise and compare</button></div></section>)}
    </div>
  );
}

/* A memo section holding one list from the decision narrative. */
function MemoList({ title, items, tone = '', ordered = false, foot = null }) {
  if (!items?.length) return null;
  const List = ordered ? 'ol' : 'ul';
  return (
    <section className={`rp ${tone ? 'rp-' + tone : ''}`}>
      <div className="rp-h"><span>{title}</span></div>
      <List className="rp-list">{items.map((x, i) => <li key={i}>{x}</li>)}</List>
      {foot && <div className="rp-f">{foot}</div>}
    </section>
  );
}

/* ---------------- election (for fun): campaign + verdict ---------------- */
const elName = (l, v) => l.names?.[v] ?? String(v)[0].toUpperCase() + String(v).slice(1);
function ElectionDecision({ co, lv, setLv, run, busy, err, result, next }) {
  const W = result?.rep.series.length;
  return (
    <div className="dc-full">
      <div className="el-stage">{result ? <River frames={result.frames} nDisp={result.rep.nDisp} weeks={W} labels={co.states} height={560} colors={EL_COLORS} /> : <Waiting busy={busy} />}</div>
      <div className="dc-title"><span className="dp-label">Campaign · District 9 (fictional)</span><h1>Can <em>Elena Ortiz</em> win?</h1></div>
      <aside className="dp">
        <div className="dp-sec">
          <span className="dp-h">Campaign plan</span>
          {ELECTION.levers.map((l) => (
            <div className="dp-row" key={l.key}>
              <span className="dp-label">{l.label}</span>
              <div className="dp-seg">{l.values.map((v) => <button key={v} className={lv[l.key] === v ? 'on' : ''} onClick={() => setLv({ ...lv, [l.key]: v })}>{elName(l, v)}</button>)}</div>
            </div>
          ))}
          <button className="dp-run" onClick={run} disabled={!!busy}>{busy ? busy : 'Run campaign'} {!busy && <Kbd k={`${MOD}↵`} />}</button>
          {err && <span className="dp-err">{err}</span>}
        </div>
      </aside>
      <div className="dc-read">
        {result ? (<>
          <div><span className="dp-label">Ortiz wins in</span><b className={result.winProb >= 0.5 ? 'o' : ''}>{pct(result.winProb)}</b></div>
          <div><span className="dp-label">Two-party share</span><b>{result.stats.shareA.p50.toFixed(1)}%</b></div>
          <div><span className="dp-label">Turnout</span><b>{result.stats.turnout.p50.toFixed(0)}%</b></div>
          <span className="dp-meta">{result.nFutures} futures · default playbook wins {pct(result.baseWin)}</span>
        </>) : <span className="dp-meta">{busy || 'Waiting for the engine…'}</span>}
      </div>
      {result && <button className="dc-next" onClick={next}>Next: Voters <Kbd k={`${ALT}2`} /></button>}
    </div>
  );
}
function ElectionMap({ co, result, busy, next }) {
  const narrow = useNarrow();
  const [sel, setSel] = useState(null);
  const by = useMemo(() => {
    if (!result?.voterStates) return null;
    const n = result.rep.nDisp, W = result.rep.series.length, f = result.frames, acc = {};
    for (let i = 0; i < n; i++) {
      const s = result.voterStates[i]; if (!s) continue;
      const a = (acc[s] ||= { n: 0, c: [0, 0, 0, 0, 0] });
      a.n++; a.c[f[W * n + i]]++;
    }
    // likely voters only (the engine also weights and turns people out, so pin the states to its district share)
    const all = Object.values(acc), O = all.reduce((t, a) => t + a.c[0], 0), H = all.reduce((t, a) => t + a.c[4], 0);
    const raw = O / Math.max(1, O + H), shift = result.stats.shareA.p50 / 100 - raw;
    for (const a of all) { const lv = a.c[0] + a.c[4]; a.share = Math.min(1, Math.max(0, (a.c[0] + 60 * raw) / (lv + 60) + shift)); a.und = a.c[2] / a.n; }
    return acc;
  }, [result]);
  const values = useMemo(() => by && Object.fromEntries(Object.entries(by).map(([s, a]) => [s, a.share])), [by]);
  const ranked = by ? Object.entries(by).sort((a, b) => b[1].share - a[1].share) : [];
  const s = sel && by?.[sel] ? sel : ranked[0]?.[0], a = s && by[s];
  const won = ranked.filter(([, x]) => x.share >= 0.5).length;
  return (
    <div className="mk-full">
      <GeoMap level="us" usOnly diverging values={values} selected={s} onSelect={setSel} height={narrow ? '46vh' : 'calc(100vh - 56px)'} padRight={narrow ? 0 : 340} padTop={narrow ? 0 : 70} />
      <div className="mk-title"><h1>Where <em className="el-o">Ortiz</em> wins, state by state</h1></div>
      {!result && <div className="mk-wait"><Waiting busy={busy} /></div>}
      <div className="mk-float">
        {a && (
          <div className="mk-card state-card">
            <span className="db-label">{STATE_NAME[s]}</span>
            <span className={`dotnum ${a.share >= 0.5 ? 'el-o' : 'el-h'}`}>{(a.share * 100).toFixed(1)}%</span>
            <span className="db-sub">for Ortiz · likely voters, two-party</span>
            <div className="el-bar"><i style={{ width: `${a.share * 100}%` }} /><b /></div>
            <div className="mk-kv"><span>Voters simulated</span><b>{a.n.toLocaleString()}</b><span>Still undecided</span><b>{pct(a.und)}</b><span>Leans</span><b>{a.share >= 0.5 ? 'Ortiz' : 'Hale'}</b></div>
          </div>
        )}
        {ranked.length > 0 && (
          <div className="mk-card">
            <span className="db-label">Ortiz leads in {won} of {ranked.length} · district {result.stats.shareA.p50.toFixed(1)}%</span>
            <ol className="mk-list el-list">{ranked.map(([st, x]) => (
              <li key={st} className={st === s ? 'on' : ''}><button onClick={() => setSel(st)}>{STATE_NAME[st]}</button>
                <span className="el-mini"><i style={{ width: `${x.share * 100}%` }} /></span><b className={x.share >= 0.5 ? 'el-o' : 'el-h'}>{(x.share * 100).toFixed(1)}</b></li>
            ))}</ol>
            <span className="db-sub el-key"><i className="b" />Ortiz <i className="r" />Hale · grey states are outside the district</span>
          </div>
        )}
      </div>
      {result && <button className="ds-next mk-next" onClick={next}>Next: Verdict</button>}
    </div>
  );
}
function ElectionVerdict({ co, result, busy }) {
  if (!result) return <><Head title="Campaign memo" /><Waiting busy={busy} /></>;
  const word = verdictWord(result, co), s2 = result.stats;
  return (
    <div className="memo">
      <header className="memo-h">
        <div><span className="rp-k">Campaign memo · District 9 (fictional) · just for fun</span><h1>{runLabel(co, result)}</h1></div>
        <span className={`memo-badge ${word === 'UPHILL' ? 'hold' : ''}`}>{word}</span>
      </header>
      <div className="rp-grid">
        <div className="rp-col">
          <section className="rp">
            <div className="rp-h"><span>Key figures</span><span>{result.nFutures} futures</span></div>
            <table className="rp-t"><tbody>
              <tr><td>Ortiz wins</td><td className="n o">{pct(result.winProb)}</td></tr>
              <tr><td>Default playbook wins</td><td className="n">{pct(result.baseWin)}</td></tr>
              <tr><td>Two-party share (median)</td><td className="n">{s2.shareA.p50.toFixed(1)}%</td></tr>
              <tr><td>80% of futures fall between</td><td className="n">{s2.shareA.p10.toFixed(1)}% and {s2.shareA.p90.toFixed(1)}%</td></tr>
              <tr><td>Turnout</td><td className="n">{s2.turnout.p50.toFixed(1)}%</td></tr>
            </tbody></table>
          </section>
          <section className="rp"><div className="rp-h"><span>How it's grounded</span></div>
            <div className="rp-b memo-rec">13,000 Nemotron voters from seven swing states. Door-knocking, ads that fade, attacks and backlash use effect sizes from field experiments (Green and Gerber; Kalla and Broockman).</div></section>
        </div>
        <div className="rp-col">
          <section className="rp">
            <div className="rp-h"><span>Shift vs the default playbook · each dot is one future</span><span>points of vote share</span></div>
            <div className="rp-b"><Swarm values={result.gains} fmt={(v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)} pts`} height={300} /></div>
          </section>
        </div>
      </div>
    </div>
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
