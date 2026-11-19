import React, { useEffect, useMemo, useRef, useState } from 'react';
import { streaming } from '../packs/streaming.js';
import { election } from '../packs/election.js';
import { Mark } from './Landing.jsx';
import Stage from './Stage.jsx';
import Fan from './Fan.jsx';

const PACKS = { streaming, election };
const DATA = '/data/';
const getJSON = async (p) => { try { const r = await fetch(DATA + p); return r.ok ? r.json() : null; } catch { return null; } };

// formatting
const M = (v) => `${(v / 1e6).toFixed(Math.abs(v) >= 1e8 ? 0 : 1)}M`;
const K = (v) => `${Math.round(v / 1e3).toLocaleString()}K`;
const $M = (v, d = 0) => `${v < 0 ? '−' : '+'}$${Math.abs(v / 1e6).toFixed(d)}M`;
const pct = (v, d = 1) => `${(v * 100).toFixed(d)}%`;
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

// themed state colours: ink for the loyal, greys for drift, orange for loss
const COLORS = {
  streaming: ['#9aa3a6', '#0d1011', '#4f5d64', '#ff4d00', '#ffa477'],
  election: ['#0d1011', '#7b8487', '#c3c8c9', '#ffa477', '#ff4d00'],
};
const CHARTS = {
  streaming: [
    { key: 'subs', title: 'Streamly subscribers', fmt: (v) => M(v) },
    { key: 'revenue', title: 'Weekly revenue', fmt: (v) => `$${(v / 1e6).toFixed(0)}M` },
    { key: 'cancelRate', title: 'Weekly cancellations, % of subscribers', fmt: (v) => pct(v, 2) },
  ],
  election: [
    { key: 'shareA', title: 'Ortiz share of the two-party vote', fmt: (v) => pct(v, 1) },
    { key: 'turnout', title: 'Expected turnout', fmt: (v) => pct(v, 0) },
    { key: 'undecided', title: 'Undecided adults', fmt: (v) => pct(v, 0) },
  ],
};
const ACTION = { roll_out: 'ROLL OUT', stage: 'STAGE IT', hold: 'HOLD' };
const leverName = (l, v) => l.names?.[v] ?? (l.fmt ? l.fmt(v) : String(v)[0].toUpperCase() + String(v).slice(1));

export default function Dashboard({ onSignOut }) {
  const [pack, setPack] = useState('streaming');
  const [levers, setLevers] = useState({ ...streaming.defaultLevers });
  const [nFut, setNFut] = useState(40);
  const [meta, setMeta] = useState(null);
  const [busy, setBusy] = useState(null);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState(null);
  const [week, setWeek] = useState(0);
  const [sel, setSel] = useState(null);
  const [D, setD] = useState({});
  const worker = useRef(null);
  const packRef = useRef(pack);
  packRef.current = pack;

  // load precomputed results once
  useEffect(() => {
    Promise.all([
      getJSON('results/decision_streaming.json'), getJSON('calibration.json'), getJSON('results/streaming.json'),
      getJSON('results/election.json'), getJSON('interviews/streaming.json'), getJSON('interviews/election.json'),
    ]).then(([decision, cal, rs, re, ivs, ive]) => {
      setD({ decision, cal, rs, re, ivs, ive });
      const pick = decision?.plans?.find((p) => p.id === decision.recommendation?.pickId);
      if (pick) setLevers((l) => ({ ...l, ...pick.levers }));
    });
  }, []);

  // the engine runs in a worker
  useEffect(() => {
    const w = new Worker(new URL('./sim.worker.js', import.meta.url), { type: 'module' });
    worker.current = w;
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'ready') setMeta(m.meta);
      if (m.type === 'progress') setBusy(`Simulating future ${m.k} of ${m.n}`);
      if (m.type === 'error') { setErr(m.message.split('\n')[0]); setBusy(null); }
      if (m.type === 'result' && m.pack === packRef.current) { setRes(m); setBusy(null); setSel(null); }
    };
    w.postMessage({ type: 'init' });
    return () => w.terminate();
  }, []);

  const run = (p = pack, lv = levers) => {
    if (!worker.current || !meta) return;
    setErr(null); setBusy('Simulating…');
    worker.current.postMessage({ type: 'run', pack: p, levers: lv, overrides: {}, nFutures: nFut, seed: 2026 });
  };
  // first run once the engine and the recommendation are both ready
  const started = useRef(false);
  useEffect(() => { if (meta && D.decision !== undefined && !started.current) { started.current = true; run(); } }, [meta, D]); // eslint-disable-line

  const switchPack = (p) => {
    if (p === pack) return;
    const lv = { ...PACKS[p].defaultLevers };
    if (p === 'streaming') { const pick = D.decision?.plans?.find((x) => x.id === D.decision.recommendation?.pickId); if (pick) Object.assign(lv, pick.levers); }
    setPack(p); setLevers(lv); setRes(null); setSel(null); setWeek(0);
    run(p, lv);
  };

  const P = PACKS[pack];
  const stageData = useMemo(() => (res && res.pack === pack ? { frames: res.frames, nDisp: res.rep.nDisp, weeks: res.rep.series.length } : null), [res, pack]);
  const countLabel = (k, cur, share) => {
    if (pack === 'streaming' && res && cur > 0) { const row = res.rep.series[cur - 1]; if (row?.byTier) return M(row.byTier[k]); }
    return pct(share, 0);
  };
  const presets = pack === 'streaming' ? (D.decision?.plans || []) : (D.re?.detail || []).map((d, i) => ({ id: 'E' + i, name: d.name, levers: d.levers }));

  return (
    <div className="dash paper">
      <div className="dash-top">
        <div className="brand"><Mark /> The Imitation Game</div>
        <div className="seg" role="tablist">
          <button className={pack === 'streaming' ? 'on' : ''} onClick={() => switchPack('streaming')}>Streamly · price hike</button>
          <button className={pack === 'election' ? 'on' : ''} onClick={() => switchPack('election')}>District 9 · election</button>
        </div>
        <div className="live"><i /> {meta ? `ENGINE ONLINE · ${(pack === 'streaming' ? meta.streaming : meta.election).toLocaleString()} ${pack === 'streaming' ? 'households' : 'voters'}` : 'ENGINE BOOTING'}</div>
        <span className="op">OPERATOR · A.TURING</span>
        <button className="linkish label" style={{ color: 'var(--faint)' }} onClick={onSignOut}>Sign out</button>
      </div>

      <div className="dash-body">
        {pack === 'streaming' && <DecisionStrip d={D.decision} />}

        <div className="main3">
          <div className="panel">
            <div className="hd"><h3>Your decision</h3><span className="label">levers</span></div>
            <div className="bd levers">
              {P.levers.map((l) => (
                <label className="lever" key={l.key}>
                  <span className="label">{l.label}</span>
                  <select id={`lv-${l.key}`} value={String(levers[l.key] ?? P.defaultLevers[l.key])}
                    onChange={(e) => setLevers({ ...levers, [l.key]: typeof l.values[0] === 'number' ? +e.target.value : e.target.value })}>
                    {l.values.map((v) => <option key={String(v)} value={String(v)}>{leverName(l, v)}</option>)}
                  </select>
                </label>
              ))}
              <label className="lever">
                <span className="label">Futures to simulate</span>
                <select id="nfut" value={nFut} onChange={(e) => setNFut(+e.target.value)}>
                  {[20, 40, 80].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <button className="btn hot" disabled={!meta || !!busy} onClick={() => run()}>{busy ? 'Running…' : 'Run the imitation'}</button>
              <div className="sub" aria-live="polite">{err ? <span className="orange">{err}</span> : busy || (res ? `${res.nFutures} futures in ${(res.ms / 1000).toFixed(1)}s` : meta ? '' : 'Loading 12,000 personas…')}</div>
              {presets.length > 0 && (<>
                <span className="label">Saved plans</span>
                <div className="presets">
                  {presets.map((p) => (
                    <button key={p.id} className={`chip ${pack === 'streaming' && p.id === D.decision?.recommendation?.pickId ? 'on' : ''}`}
                      onClick={() => { const lv = { ...P.defaultLevers, ...p.levers }; setLevers(lv); run(pack, lv); }}>{p.name}</button>
                  ))}
                </div>
              </>)}
            </div>
          </div>

          <div className="panel">
            <div className="hd"><h2>{pack === 'streaming' ? '10,000 subscribers react, week by week' : '10,000 voters move, week by week'}</h2><span className="label">median future</span></div>
            <Stage data={stageData} colors={COLORS[pack]} labels={P.stateLabels} countLabel={countLabel}
              onWeek={setWeek} onPick={setSel} selected={sel} />
            <div className="legend">{P.stateLabels.map((l, k) => <span key={l}><i style={{ background: COLORS[pack][k] }} />{l}</span>)}
              <span><i style={{ background: 'rgba(255,77,0,.3)', width: 14, height: 14 }} />changing right now</span></div>
            <Ticker res={res} week={week} />
          </div>

          <Verdict res={res} pack={pack} />
        </div>

        {res && (
          <div className="charts">
            {CHARTS[pack].map((c) => res.fans[c.key] && (
              <div className="panel" key={c.key}>
                <div className="hd"><h3>{c.title}</h3><span className="label">P10–P90</span></div>
                <div className="bd">
                  <Fan band={res.fans[c.key]} base={res.baseFans[c.key]?.p50} x={res.fans[c.key].p50.map((_, i) => `W${i + 1}`)} fmt={c.fmt} />
                  <div className="sub">Orange: this plan (band = 80% of futures). Dashed: {pack === 'streaming' ? 'no price change' : 'default playbook'}, same futures.</div>
                </div>
              </div>
            ))}
          </div>
        )}

        {pack === 'streaming' && (
          <div className="row3">
            <Backtest cal={D.cal} />
            <Stress d={D.decision} />
            <Breaks d={D.decision} />
          </div>
        )}

        <div className="foot">
          Results describe simulated futures, not probabilities of real outcomes. Personas: NVIDIA Nemotron-Personas-USA (CC BY 4.0). Rival playbooks, headlines and interviews: Claude (Anthropic). Streamly, Rivio, District 9 and its candidates are fictional. The Imitation Game, Team 10, Converge 30×30.
        </div>
      </div>

      {sel != null && res && meta && (
        <Person i={sel} pack={pack} res={res} src={meta.src[pack][sel]} levers={levers} iv={pack === 'streaming' ? D.ivs : D.ive} onClose={() => setSel(null)} />
      )}
    </div>
  );
}

function DecisionStrip({ d }) {
  if (!d) return <div className="decision"><div><span className="label">Recommendation</span><span className="sub">Loading the decision run…</span></div></div>;
  const r = d.recommendation, plan = d.plans.find((p) => p.id === r.pickId), s = r.scores.find((x) => x.id === r.pickId);
  return (
    <section className="decision" aria-label="Recommendation">
      <div>
        <span className="label">Recommendation · {d.run.futures.toLocaleString()} futures · {d.run.strategiesSearched.toLocaleString()} strategies searched</span>
        <span className="verdict-word">{ACTION[r.action] || r.action}</span>
        <span className="plan">{plan?.name}</span>
        <span className="sub">{plan?.description}</span>
      </div>
      <div><span className="label">12-week revenue gain</span><span className="big o">{$M(s.p50, 1)}</span><span className="sub">median · 80% range {$M(s.p10, 0)} to {$M(s.p90, 0)}</span></div>
      <div><span className="label">Extra subscribers lost</span><span className="big">{s.harmP50.toFixed(2)}%</span><span className="sub">median · limit {r.limits.maxHarmPct}%</span></div>
      <div><span className="label">Futures that clear the limits</span><span className="big">{pct(s.passShare, 0)}</span><span className="sub">confidence grade: {r.grade}</span></div>
      <div>
        <span className="label">Checks</span>
        <div className="tests">{(r.tests || []).map((t) => <div key={t.id} className={t.pass ? 'ok' : 'no'}><b>{t.pass ? '■' : '□'}</b>{t.label} <span className="muted">· {t.detail}</span></div>)}</div>
        <span className="sub" style={{ marginTop: 'auto' }}>Limits are draft ({d.config.status}) until the team approves them.</span>
      </div>
    </section>
  );
}

function Verdict({ res, pack }) {
  return (
    <div className="panel">
      <div className="hd"><h3>Verdict</h3><span className="label">{res ? `${res.nFutures} futures` : 'waiting'}</span></div>
      <div className="bd">
        {!res && <span className="sub">The engine is imitating 12,000 households…</span>}
        {res && pack === 'streaming' && (() => {
          const g = res.gain, s = res.stats, b = res.baseStats;
          return (<>
            <div className="verdict-big">
              <span className="label">Year-1 revenue vs doing nothing</span>
              <span className={`big ${g.p50 > 0 ? 'o' : ''}`}>{$M(g.p50)}</span>
              <span className="sub">beats doing nothing in {pct(res.pGain, 0)} of futures · 80% range {$M(g.p10)} to {$M(g.p90)}</span>
            </div>
            <div className="kv">
              <div>Subscribers lost by wk 12</div><div>{K(s.subsLost.p50)}</div>
              <div>…of which caused by the plan</div><div className="orange">{K(s.subsLost.p50 - b.subsLost.p50)}</div>
              <div>Peak monthly churn</div><div>{pct(s.peakChurn.p50, 2)}</div>
              <div>Downgrades (median future)</div><div>{K(res.rep.summary.downgrades)}</div>
              <div>Saved by offers</div><div>{K(res.rep.summary.saves)}</div>
              <div>Gone to Rivio at wk 12</div><div>{K(s.rivioGain.p50)}</div>
            </div>
          </>);
        })()}
        {res && pack === 'election' && (<>
          <div className="verdict-big">
            <span className="label">Ortiz wins in</span>
            <span className={`big ${res.winProb >= 0.5 ? 'o' : ''}`}>{pct(res.winProb, 0)}</span>
            <span className="sub">of {res.nFutures} futures · default playbook {pct(res.baseWin, 0)}</span>
          </div>
          <div className="kv">
            <div>Median two-party share</div><div>{res.stats.shareA.p50.toFixed(1)}%</div>
            <div>80% range</div><div>{res.stats.shareA.p10.toFixed(1)}–{res.stats.shareA.p90.toFixed(1)}%</div>
            <div>Turnout</div><div>{res.stats.turnout.p50.toFixed(1)}%</div>
          </div>
        </>)}
        {res && res.rep.actorLog.length > 0 && (<>
          <div className="label" style={{ margin: '16px 0 8px' }}>{pack === 'streaming' ? 'Rivio’s moves' : 'Hale campaign moves'} · median future</div>
          <ul className="moves">
            {res.rep.actorLog.slice(0, 5).map((m, i) => <li key={i}><b>Week {m.t + 1}:</b> {m.label}{m.why && <div className="why">“{m.why}”</div>}</li>)}
          </ul>
        </>)}
      </div>
    </div>
  );
}

function Ticker({ res, week }) {
  const ev = res ? (res.rep.events || []).filter((x) => x.t + 1 <= week && x.t + 1 > week - 2).slice(-3) : [];
  return (
    <div className="ticker" aria-live="polite">
      {ev.length ? ev.map((x, i) => <div key={i}><span className="tag">W{x.t + 1} · {x.type}</span>{x.text}</div>) : <div className="muted">Press play and watch the weeks unfold. Orange halos are people changing their minds.</div>}
    </div>
  );
}

function Backtest({ cal }) {
  if (!cal) return <div className="panel"><div className="hd"><h3>Backtest</h3></div><div className="bd sub">Loading…</div></div>;
  const b = cal.blind.slice(0, 5), real = cal.real.jan2025.excess;
  const band = { p10: b.map((x) => x.p10 * 100), p50: b.map((x) => x.p50 * 100), p90: b.map((x) => x.p90 * 100) };
  const obs = [0, 1, 2, 3, 4].map((i) => (real[i] != null ? real[i] : null));
  return (
    <div className="panel">
      <div className="hd"><h3>Does the imitation pass? Netflix, Jan 2025</h3><span className="label">fit on 2022 + 2023</span></div>
      <div className="bd">
        <div style={{ display: 'flex', gap: 22, marginBottom: 6 }}>
          <div><span className="big o">+{(b[0].p50 * 100).toFixed(2)}</span><div className="sub">engine, month-1 churn jump (pts)</div></div>
          <div><span className="big">+{real[0].toFixed(2)}</span><div className="sub">real (Antenna)</div></div>
        </div>
        <Fan band={band} observed={obs} x={['Jan', 'Feb', 'Mar', 'Apr', 'May']} fmt={(v) => v.toFixed(1)} height={150} />
        <div className="sub">Extra monthly churn caused by the hike. Black dots: what really happened. The engine is fitted on Netflix's 2022 and 2023 hikes only. Known miss: month 5 (real +0.2, engine ≈ 0).</div>
      </div>
    </div>
  );
}

function Stress({ d }) {
  if (!d?.stress) return null;
  const pickId = d.recommendation.pickId;
  const rows = d.stress.map((s) => {
    const meds = s.plans.map((p) => ({ id: p.id, m: med(p.value) }));
    const mine = meds.find((x) => x.id === pickId);
    const best = meds.reduce((a, b) => (b.m > a.m ? b : a), meds[0]);
    return { name: s.name, m: mine ? mine.m : 0, flip: best.id !== pickId, best: best.id };
  });
  const max = Math.max(...rows.map((r) => Math.abs(r.m)), 1);
  return (
    <div className="panel">
      <div className="hd"><h3>Stress tests: change the world, keep the plan?</h3><span className="label">median gain</span></div>
      <div className="bd stress">
        {rows.map((r) => (
          <div className={`r ${r.flip || r.m < 0 ? 'flip' : ''}`} key={r.name}>
            <span>{r.name}</span>
            <span className="bar"><i style={{ width: `${Math.max(2, (Math.max(0, r.m) / max) * 100)}%` }} /></span>
            <span style={{ textAlign: 'right' }}>{$M(r.m, 0)}</span>
          </div>
        ))}
        <div className="sub" style={{ marginTop: 8 }}>Orange rows: the recommended plan stops being the best or loses money in that world.</div>
      </div>
    </div>
  );
}

function Breaks({ d }) {
  if (!d?.breaks) return null;
  const ret = d.retention?.segments?.slice(0, 3) || [];
  return (
    <div className="panel">
      <div className="hd"><h3>Where it breaks</h3><span className="label">weakest 10% of futures</span></div>
      <div className="bd">
        <ul className="lines">{(d.breaks.lines || []).map((l, i) => <li key={i}>{l}</li>)}</ul>
        {ret.length > 0 && (<>
          <div className="label" style={{ margin: '14px 0 6px' }}>Who the plan pushes out</div>
          <div className="kv">{ret.map((s) => <React.Fragment key={s.name}><div>{s.name}</div><div>{K(s.pushedOut)}</div></React.Fragment>)}</div>
        </>)}
      </div>
    </div>
  );
}

function Person({ i, pack, res, src, levers, iv, onClose }) {
  const [card, setCard] = useState(undefined);
  useEffect(() => {
    let live = true;
    setCard(undefined);
    getJSON(`cards/c${Math.floor(src / 1000)}.json`).then((c) => live && setCard(c ? c[src % 1000] : null));
    return () => { live = false; };
  }, [src]);
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const P = PACKS[pack], n = res.rep.nDisp, W = res.rep.series.length;
  const states = Array.from({ length: W + 1 }, (_, t) => res.frames[t * n + i]);
  const moves = [];
  for (let t = 1; t <= W; t++) if (states[t] !== states[t - 1]) moves.push(`Week ${t}: ${P.stateLabels[states[t - 1]]} → ${P.stateLabels[states[t]]}`);
  const quote = iv?.rows?.find((r) => r.src === src);
  return (
    <aside className="drawer" aria-label="Person">
      <button className="x" onClick={onClose} aria-label="Close">×</button>
      <span className="label">Synthetic person #{src}</span>
      {card === undefined && <p className="sub">Loading persona…</p>}
      {card === null && <p className="sub">Persona card not found.</p>}
      {card && (<>
        <h2>{card.name}</h2>
        <div className="sub">{card.age} · {card.sex} · {card.occupation} · {card.city}, {card.state}</div>
        <p>{card.persona}</p>
      </>)}
      <div className="label" style={{ marginTop: 14 }}>Their 12 weeks</div>
      <div className="timeline">{states.map((s, t) => <span key={t} title={`Week ${t}: ${P.stateLabels[s]}`} style={{ background: COLORS[pack][s] }} />)}</div>
      <div className="sub">{moves.length ? moves.join(' · ') : `Stayed ${P.stateLabels[states[0]]} all 12 weeks.`}</div>
      {pack === 'streaming' && levers.framing === 'reason' && <p className="sub">They got an email explaining the rise pays for new shows and live sports.</p>}
      {quote && (<>
        <div className="label" style={{ marginTop: 16 }}>What they told the Claude panel</div>
        <div className="say">“{quote.reaction}”<div className="who">{pack === 'streaming' ? `told $${quote.oldPrice} → $${quote.newPrice} · says: ${String(quote.action).replace(/_/g, ' ')}` : `leans ${quote.lean}`}</div></div>
      </>)}
      {card?.background && <p className="sub" style={{ marginTop: 16 }}>{card.background}</p>}
    </aside>
  );
}
