import { streaming } from '../packs/streaming.js';
import { election } from '../packs/election.js';
import { fan, bars } from './charts.js';
import { setDecisionData, showDecision } from './decision.js';

const PACKS = { streaming, election };
const $ = (s) => document.querySelector(s);
const getJSON = async (p) => { try { const r = await fetch(p); return r.ok ? r.json() : null; } catch { return null; } };
const M = (v) => `${(v / 1e6).toFixed(v >= 1e8 ? 0 : 1)}M`;
const K = (v) => `${Math.round(v / 1e3).toLocaleString()}K`;
const $M = (v) => `${v < 0 ? '−' : ''}$${Math.abs(v / 1e6).toFixed(0)}M`;
const pct = (v, d = 1) => `${(v * 100).toFixed(d)}%`;
const signed = (v, f) => (v >= 0 ? '+' : '−') + f(Math.abs(v));
const nm = (s) => ((s || '').match(/^([A-Z][\w'’.-]+(?:\s+[A-Z][\w'’.-]+){0,2})/) || [s, s])[1];

const S = { pack: 'streaming', levers: {}, overrides: {}, result: null, meta: null, cards: {}, data: {}, t: 0, playing: false };

// ---------------- worker ----------------
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
let pending = null;
worker.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'ready') { S.meta = m.meta; run(); }
  if (m.type === 'progress') $('#progress').textContent = `Simulating future ${m.k} of ${m.n}…`;
  if (m.type === 'error') { $('#progress').textContent = 'Error: ' + m.message.split('\n')[0]; console.error(m.message); $('#run').disabled = false; }
  if (m.type === 'result') { S.result = m; $('#run').disabled = false; $('#progress').textContent = `${m.nFutures} futures × ${PACKS[m.pack] === streaming ? '12,000' : m.pack === 'election' ? S.meta.election.toLocaleString() : ''} people in ${(m.ms / 1000).toFixed(1)}s`; renderResult(); }
};

function run() {
  $('#run').disabled = true;
  $('#progress').textContent = 'Simulating…';
  worker.postMessage({ type: 'run', pack: S.pack, levers: S.levers, overrides: S.overrides, nFutures: +$('#nfut').value, seed: 2026 });
}

// ---------------- pack switching ----------------
const UI = {
  streaming: {
    title: 'What happens if Streamly raises prices?',
    sub: 'Streamly (fictional, 10M US subscribers) is weighing a price increase. The Imitation Game simulates 12,000 real-feeling households from NVIDIA’s Nemotron personas, week by week, inside a world that moves too: the economy, the news cycle, viral buzz, other streamers’ prices and both catalogs. Rivio reacts, the press reacts and neighbours influence each other. Then it searches 1,280 strategies across many futures.',
    stageTitle: '10,000 households, week by week',
    stage: 'Each dot is a Nemotron persona standing for ~830 subscribers. Click any dot to meet them.',
    actor: 'Rivio’s moves (median future)',
    charts: [
      { key: 'subs', title: 'Streamly subscribers', fmt: (v) => M(v), color: 'var(--accent)' },
      { key: 'revenue', title: 'Weekly revenue', fmt: (v) => `$${(v / 1e6).toFixed(0)}M`, color: 'var(--good)' },
      { key: 'cancelRate', title: 'Weekly cancellations (% of subscribers)', fmt: (v) => pct(v, 2), color: 'var(--bad)' },
      { key: 'rivio', title: 'Ex-subscribers now on Rivio', fmt: (v) => K(v), color: 'var(--accent-2)' },
      { key: 'press', title: 'Press heat (0 = quiet, 1 = backlash)', fmt: (v) => v.toFixed(1), color: 'var(--warn)' },
    ],
  },
  election: {
    title: 'Can Elena Ortiz win District 9?',
    sub: 'A fictional, evenly split open House seat, built from 13,000 Nemotron personas in seven swing states. Same engine, different scenario pack: voters drift between candidates while the national mood wanders, issues rise and fall on the agenda and each side’s enthusiasm moves turnout. The Hale campaign answers every two weeks, and the press picks up debates and surprises.',
    stageTitle: '10,000 voters, week by week',
    stage: 'Each dot is a voter (pale = unlikely to vote). Click any dot to meet them.',
    actor: 'Hale campaign moves (median future)',
    charts: [
      { key: 'shareA', title: 'Ortiz share of the two-party vote (likely voters)', fmt: (v) => pct(v, 1), color: '#1f5fbf', ref: 0.5, refLabel: '50%' },
      { key: 'pollA', title: 'Ortiz in public polls (with polling error)', fmt: (v) => `${v.toFixed(0)}%`, color: '#5a7fc4' },
      { key: 'undecided', title: 'Undecided adults', fmt: (v) => pct(v, 0), color: '#8d8d8d' },
      { key: 'turnout', title: 'Expected turnout', fmt: (v) => pct(v, 0), color: 'var(--good)' },
      { key: 'heat', title: 'Media heat', fmt: (v) => v.toFixed(1), color: 'var(--warn)' },
    ],
  },
};

function setPack(p) {
  S.pack = p; S.overrides = {}; S.result = null;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.pack === p));
  const ui = UI[p], pack = PACKS[p];
  $('#h-title').textContent = ui.title; $('#h-sub').textContent = ui.sub;
  $('#stage-title').textContent = ui.stageTitle; $('#stage-sub').textContent = ui.stage; $('#actor-title').textContent = ui.actor;
  S.levers = { ...pack.defaultLevers };
  renderLevers(); renderPresets(); renderProof(); renderSearch(); renderBreakpoints(); renderSegments(); renderSayDo(); renderAssumptions();
  renderDrivers(); renderChecks(); renderStress(); showDecision(p);
  $('#env-charts').innerHTML = '';
  stage.setPack(pack);
  $('#verdict').innerHTML = 'Simulating…'; $('#moves').innerHTML = ''; $('#charts').innerHTML = '';
  if (S.meta) run();
}
document.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => setPack(b.dataset.pack)));

// ---------------- levers / presets ----------------
function leverName(l, v) { return l.names?.[v] ?? (l.fmt ? l.fmt(v) : String(v)[0].toUpperCase() + String(v).slice(1)); }
function renderLevers() {
  const pack = PACKS[S.pack];
  $('#levers').innerHTML = pack.levers.map((l) => `<label class="field"><span>${l.label}</span><select data-k="${l.key}">${l.values.map((v) => `<option value="${v}" ${String(S.levers[l.key]) === String(v) ? 'selected' : ''}>${leverName(l, v)}</option>`).join('')}</select></label>`).join('');
  $('#levers').querySelectorAll('select').forEach((s) => (s.onchange = () => { const l = pack.levers.find((x) => x.key === s.dataset.k); S.levers[l.key] = typeof l.values[0] === 'number' ? +s.value : s.value; }));
}
function describe(levers) {
  const pack = PACKS[S.pack];
  return pack.levers.filter((l) => levers[l.key] !== undefined && levers[l.key] !== pack.defaultLevers[l.key] || l.key === 'stdNew' || l.key === 'focus').map((l) => `${l.label}: ${leverName(l, levers[l.key] ?? pack.defaultLevers[l.key])}`).join(' · ');
}
function renderPresets() {
  const res = S.data[S.pack];
  const plans = res?.detail || [];
  $('#presets').innerHTML = plans.length ? plans.map((p, i) => `<button data-i="${i}">${p.name}</button>`).join('') : '<span class="muted small">Run scripts/precompute.mjs to load saved plans.</span>';
  $('#presets').querySelectorAll('button').forEach((b) => (b.onclick = () => { S.levers = { ...PACKS[S.pack].defaultLevers, ...plans[+b.dataset.i].levers }; renderLevers(); run(); }));
}
$('#run').onclick = () => run();

// ---------------- proof card (backtest / grounding) ----------------
function renderProof() {
  const el = $('#proof');
  if (S.pack === 'streaming') {
    const c = S.data.calibration;
    if (!c) { el.innerHTML = '<h3>Blind backtest</h3><p class="muted">Run scripts/calibrate.mjs.</p>'; return; }
    const b = c.blind.slice(0, 5), real = c.real.jan2025.excess;
    el.innerHTML = `<div class="proof-head"><h3>${c.version === 'v4' ? 'Backtest' : 'Blind backtest'}: Netflix, Jan 2025</h3><span class="pill calibrated">fit on 2022 + 2023 only</span></div>
      <div class="proof-head"><div><span class="big">+${(b[0].p50 * 100).toFixed(2)} pts</span> <span class="muted">predicted month-1 churn jump</span></div>
      <div><span class="big" style="color:var(--accent-2)">+${real[0].toFixed(2)}</span> <span class="muted">actual (Antenna)</span></div></div>
      <div id="bt-chart"></div>
      <p class="small muted">Extra monthly churn caused by the hike (percentage points above the no-hike path). The engine saw only Netflix's Jan 2022 and Oct 2023 hikes, fitted ${c.prior.length} behaviour parameters by rejection-ABC (${c.draws} draws, ${c.posterior.length} kept), then predicted 2025. ${c.version === 'v4' ? 'This is model v4 (the moving environment, twin-paired fitting). It was built after the 2025 numbers were known, though nothing was tuned to them, so the strict first-look result is v3’s.' : 'All observed points sit inside or at the edge of the 80% band.'} Model history: ${c.history?.map((h) => `${h.version} ${h.blind_p50[0]}/${h.blind_p50[1]}`).join(', ')} pts (months 1/2), kept for honesty.</p>`;
    fan($('#bt-chart'), {
      x: ['Jan', 'Feb', 'Mar', 'Apr', 'May'],
      bands: [{ p10: b.map((x) => x.p10 * 100), p50: b.map((x) => x.p50 * 100), p90: b.map((x) => x.p90 * 100), color: 'var(--accent)', label: c.version === 'v4' ? 'Engine v4 (P10–P90)' : 'Engine, blind (P10–P90)' }],
      lines: [{ values: real, color: 'var(--accent-2)', dots: true, label: 'Actual Netflix (Antenna)' }],
      fmt: (v) => `${v.toFixed(1)}`, ref: 0,
    });
  } else {
    const res = S.data.election;
    const wins = res?.all?.map((r) => r.win) || [];
    const lo = wins.length ? Math.min(...wins) : null, hi = wins.length ? Math.max(...wins) : null;
    el.innerHTML = `<div class="proof-head"><h3>How it’s grounded</h3><span class="pill sourced">field-experiment effect sizes</span></div>
      <p>No real race is a clean backtest for a fictional seat, so this pack is tied to what campaign science has measured. A pattern check: across all 360 strategies the engine reproduces the "minimal effects" result. Campaign choices move the race by about a point, and the national mood moves it more.</p>
      ${lo != null ? `<div class="proof-head"><div><span class="big">${pct(lo, 0)}–${pct(hi, 0)}</span> <span class="muted">Ortiz win odds across every strategy we tried</span></div></div>` : ''}
      <table><tr><th>Effect</th><th>Engine</th><th>Literature</th></tr>
      <tr><td>Door-knock turnout lift (contacted)</td><td class="num">+2.5 pts</td><td>+2–3 pts (Green & Gerber)</td></tr>
      <tr><td>Ad persuasion after 2 weeks</td><td class="num">~0.4×, fades</td><td>Mostly gone in 1–2 weeks (Hill et al. 2013)</td></tr>
      <tr><td>Net persuasion of a whole campaign</td><td class="num">≈ ±1 pt</td><td>≈ 0 in general elections (Kalla & Broockman 2018)</td></tr>
      <tr><td>Turnout</td><td class="num">~50%</td><td>46–50% in recent midterms</td></tr></table>`;
  }
}

// ---------------- results ----------------
function renderResult() {
  const r = S.result, pack = PACKS[r.pack];
  if (r.pack !== S.pack) return;
  // verdict
  if (r.pack === 'streaming') {
    const g = r.gain, s = r.stats, b = r.baseStats;
    const good = g.p50 > 0;
    $('#verdict').innerHTML = `<div>Year-1 revenue vs doing nothing</div>
      <span class="big ${good ? 'good' : 'bad'}">${signed(g.p50, (v) => $M(v))}</span>
      <div>Beats not raising prices in <b>${pct(r.pGain, 0)}</b> of ${r.nFutures} futures (P10 ${signed(g.p10, $M)}, P90 ${signed(g.p90, $M)}).</div>
      <div class="kv">
        <div>Subscribers lost by week 12</div><div>${K(s.subsLost.p50)} <span class="muted">(${K(s.subsLost.p50 - b.subsLost.p50)} extra)</span></div>
        <div>Peak monthly churn</div><div>${pct(s.peakChurn.p50, 2)} <span class="muted">vs ${pct(b.peakChurn.p50, 2)}</span></div>
        <div>Downgrades (median future)</div><div>${K(r.rep.summary.downgrades)}</div>
        <div>Saved by the 50%-off offer</div><div>${K(r.rep.summary.saves)}</div>
        <div>Moved to the ad plan by the offer</div><div>${K(r.rep.summary.offerDowngrades || 0)}</div>
        <div>Gone to Rivio at week 12</div><div>${K(s.rivioGain.p50)}</div>
      </div>`;
  } else {
    const s = r.stats;
    $('#verdict').innerHTML = `<div>Ortiz wins in</div>
      <span class="big ${r.winProb >= 0.5 ? 'good' : 'bad'}">${pct(r.winProb, 0)}</span>
      <div>of ${r.nFutures} futures (default playbook: ${pct(r.baseWin, 0)}).</div>
      <div class="kv">
        <div>Median two-party share</div><div>${s.shareA.p50.toFixed(1)}%</div>
        <div>80% range</div><div>${s.shareA.p10.toFixed(1)}–${s.shareA.p90.toFixed(1)}%</div>
        <div>Turnout</div><div>${s.turnout.p50.toFixed(1)}%</div>
        <div>Doors that answered</div><div>${K(r.rep.summary.contacted)}</div>
        <div>Shift vs default playbook</div><div>${signed(r.gain.p50, (v) => v.toFixed(2) + ' pts')}</div>
      </div>`;
  }
  // actor moves
  $('#moves').innerHTML = r.rep.actorLog.map((m) => `<li><b>Week ${m.t + 1}:</b> ${m.label} <span class="pill ${m.source === 'llm' ? 'llm' : ''}">${m.source === 'llm' ? 'Claude playbook' : 'rules'}</span>
    <div class="why">“${m.why}”</div>${m.referee ? `<div class="ref">Game-theory referee: best-response price $${m.referee.toFixed(2)}${m.drift ? ' · <span class="drift">LLM drifting toward collusion</span>' : ''}</div>` : ''}</li>`).join('');
  // charts
  const ui = UI[r.pack];
  const x = r.fans[ui.charts[0].key].p50.map((_, i) => `W${i + 1}`);
  $('#charts').innerHTML = ui.charts.map((c) => `<div class="card chart-card"><h4>${c.title}</h4><div id="c-${c.key}"></div></div>`).join('');
  for (const c of ui.charts) {
    const f = r.fans[c.key], bf = r.baseFans[c.key];
    fan($(`#c-${c.key}`), { x, bands: [{ ...f, color: c.color, label: 'This plan' }], lines: [{ values: bf.p50, color: 'var(--muted)', dash: '5 4', label: r.pack === 'streaming' ? 'No price change' : 'Default playbook' }], fmt: c.fmt, ref: c.ref, refLabel: c.refLabel });
  }
  renderEnv(r);
  stage.setFrames(r.frames, r.rep.nDisp, r.rep.series.length, r.rep);
}

// ---------------- the moving environment ----------------
const ENV_COLORS = ['#1f7a5c', '#7b61d6', '#c98a16', '#d1495b', '#2d5ba8', '#b5651d', '#4a8fa8', '#8d6e63'];
function renderEnv(r) {
  const pack = PACKS[r.pack], el = $('#env-charts');
  const procs = (pack.environment || []).filter((p) => p.show);
  const x = r.rep.series.map((_, i) => `W${i + 1}`);
  el.innerHTML = procs.map((p) => `<div class="card chart-card"><h4>${p.label} <span class="pill ${p.tag || 'guessed'}">${p.tag || 'guessed'}</span></h4><div id="e-${p.key}"></div><p class="env-basis">${p.basis || ''}</p></div>`).join('');
  procs.forEach((p, k) => {
    const box = $(`#e-${p.key}`);
    if (p.vector) {
      const ser = r.rep.series.map((s) => s[p.key]);
      fan(box, { x, lines: (p.labels || ser[0].map((_, j) => `#${j + 1}`)).map((lab, j) => ({ values: ser.map((v) => v[j]), color: ENV_COLORS[j % ENV_COLORS.length], label: lab, width: 2 })), fmt: (v) => pct(v, 0) });
      box.insertAdjacentHTML('beforeend', '<div class="small muted">Median future shown.</div>');
      return;
    }
    if (!r.fans[p.key]) { box.innerHTML = '<p class="muted small">Not recorded.</p>'; return; }
    fan(box, { x, bands: [{ ...r.fans[p.key], color: ENV_COLORS[k % ENV_COLORS.length], label: 'This plan (P10–P90)' }], lines: r.baseFans[p.key] ? [{ values: r.baseFans[p.key].p50, color: 'var(--muted)', dash: '5 4', label: r.pack === 'streaming' ? 'No price change' : 'Default playbook' }] : [], fmt: p.fmt || ((v) => v.toFixed(2)) });
  });
}

// ---------------- precomputed: search, breakpoints, segments ----------------
function renderSearch() {
  const res = S.data[S.pack], el = $('#search');
  if (!res) { el.innerHTML = '<h3>Strategy search</h3><p class="muted">Run scripts/precompute.mjs.</p>'; return; }
  const named = res.detail;
  if (S.pack === 'streaming') {
    el.innerHTML = `<div class="section-head"><h2>Scenario comparison and strategy search</h2><p class="muted">${res.all.length} strategies × ${res.futuresPerStrategy} shared futures (common random numbers), then ${res.futuresDetail} futures for the named plans.</p></div>
    <table><tr><th>Plan</th><th>Beats doing nothing</th><th class="num">Year-1 gain, median</th><th class="num">80% range</th><th class="num">Subs lost wk 12</th><th class="num">Peak churn</th><th></th></tr>
    ${named.map((p, i) => `<tr class="${p.name === 'Engine pick' ? 'best' : p.extrapolated ? 'dim' : ''}"><td><b>${p.name}</b><div class="muted small">${describe(p.levers)}</div></td><td class="num">${pct(p.pBeatsNoHike, 0)}</td><td class="num">${signed(p.gainStats.p50, $M)}</td><td class="num">${signed(p.gainStats.p10, $M)} to ${signed(p.gainStats.p90, $M)}</td><td class="num">${K(p.stats.subsLost.p50)}</td><td class="num">${pct(p.stats.peakChurn.p50, 2)}</td><td><button class="ghost" data-load="${i}">Load</button></td></tr>`).join('')}</table>
    <h4>Top of the search</h4>
    <p class="small muted">Our backtests only cover hikes up to +$3 (Standard ≤ $${res.calibratedMax ?? 15.99}). Rows marked <span class="tag">extrapolated</span> go past what the model has been checked against, so the engine pick stays inside that range. Search scores run optimistic (the winner's curse), which is why the plans above are re-run on fresh futures.</p>
    <table><tr><th>#</th><th>Strategy</th><th class="num">Year-1 revenue</th><th class="num">P10</th><th class="num">Subs lost</th></tr>
    ${res.top.slice(0, 8).map((t, i) => `<tr class="${t.extrapolated ? 'dim' : ''}"><td>${i + 1}</td><td>${describe(t.levers)}${t.extrapolated ? ' <span class="tag">extrapolated</span>' : ''}</td><td class="num">${$M(t.objective.mean)}</td><td class="num">${$M(t.objective.p10)}</td><td class="num">${K(t.metrics.subsLost.mean)}</td></tr>`).join('')}</table>`;
  } else {
    el.innerHTML = `<div class="section-head"><h2>Scenario comparison and strategy search</h2><p class="muted">${res.all.length} campaign strategies × ${res.futuresPerStrategy} shared futures, then ${res.futuresDetail} futures for the named plans.</p></div>
    <table><tr><th>Plan</th><th class="num">Win probability</th><th class="num">Median share</th><th class="num">80% range</th><th class="num">Turnout</th><th></th></tr>
    ${named.map((p, i) => `<tr class="${p.name === 'Engine pick' ? 'best' : ''}"><td><b>${p.name}</b><div class="muted small">${describe(p.levers)}</div></td><td class="num">${pct(p.winProb, 0)}</td><td class="num">${p.stats.shareA.p50.toFixed(1)}%</td><td class="num">${p.stats.shareA.p10.toFixed(1)}–${p.stats.shareA.p90.toFixed(1)}%</td><td class="num">${p.stats.turnout.p50.toFixed(1)}%</td><td><button class="ghost" data-load="${i}">Load</button></td></tr>`).join('')}</table>
    <h4>Top of the search</h4>
    <p class="small muted">Search scores use 24 futures each, so the top rows are partly lucky (the winner's curse). The plans above are re-run on ${res.futuresDetail} fresh futures, and that is the number to trust.</p>
    <table><tr><th>#</th><th>Strategy</th><th class="num">Win</th><th class="num">Margin</th></tr>
    ${res.top.slice(0, 8).map((t, i) => `<tr><td>${i + 1}</td><td>${describe(t.levers)}</td><td class="num">${pct(t.metrics.winA.mean, 0)}</td><td class="num">${t.metrics.margin.mean.toFixed(1)}</td></tr>`).join('')}</table>`;
  }
  el.querySelectorAll('[data-load]').forEach((b) => (b.onclick = () => { S.levers = { ...PACKS[S.pack].defaultLevers, ...named[+b.dataset.load].levers }; renderLevers(); run(); window.scrollTo({ top: $('.cockpit').offsetTop - 70, behavior: 'smooth' }); }));
}

function boxText(res) {
  const bp = res.breakpoints;
  if (!bp?.box) return null;
  // keep only the restrictions that really narrow the box (at most 3, narrowest first)
  const strong = bp.box.restricted.filter((r) => r.hi - r.lo < 0.8).sort((a, b) => (a.hi - a.lo) - (b.hi - b.lo)).slice(0, 3);
  return (strong.length ? strong : bp.box.restricted.slice(0, 2)).map((r) => {
    const d = bp.dims[r.j];
    if (d.choices) {
      const idx = new Set(); for (let u = r.lo + 1e-6; u < r.hi; u += 0.01) idx.add(d.choices[Math.min(d.choices.length - 1, Math.floor(u * d.choices.length))]);
      if (idx.size === new Set(d.choices).size) return null; // covers every option: says nothing
      const names = PACKS[S.pack].uncertainties.find((u) => u.key === d.key)?.choiceLabels || {};
      return `<b>${d.label}</b> is ${[...idx].map((c) => names[c] || c).join(' or ')}`;
    }
    const lo = d.lo + (d.hi - d.lo) * r.lo, hi = d.lo + (d.hi - d.lo) * r.hi;
    if (r.lo <= 0.001) return `<b>${d.label}</b> below ${hi.toFixed(2)}`;
    if (r.hi >= 0.999) return `<b>${d.label}</b> above ${lo.toFixed(2)}`;
    return `<b>${d.label}</b> between ${lo.toFixed(2)} and ${hi.toFixed(2)}`;
  }).filter(Boolean);
}
function renderBreakpoints() {
  const res = S.data[S.pack], el = $('#breakpoints');
  if (!res) { el.innerHTML = '<h3>Breakpoints</h3><p class="muted">Not computed yet.</p>'; return; }
  const bp = res.breakpoints, box = bp.box, parts = boxText(res), sp = res.signpost;
  el.innerHTML = `<h3>Breakpoints: when does the engine's pick fail?</h3>
    <p class="small muted">PRIM scenario discovery over ${res.futuresDetail} futures. Failure = ${bp.badDef}.</p>
    ${box && parts?.length ? `<div class="callout">The pick fails mostly when ${parts.join(' and ')}.<br><span class="muted small">In that region it fails ${pct(box.density, 0)} of the time (vs ${pct(box.baseRate, 0)} overall); the region holds ${pct(box.coverage, 0)} of all failures and ${pct(box.support, 0)} of futures.</span></div>` : '<div class="callout">No compact failure region: failures are spread across futures.</div>'}
    ${sp && sp.j < 0.25 ? `<h4>Signpost to watch</h4><div class="callout">No reliable early warning. The best single signal (${sp.label || (S.pack === 'streaming' ? 'month-1 churn' : 'week-6 polls')}) flags ${pct(sp.hit, 0)} of bad futures with ${pct(sp.false, 0)} false alarms, which is barely better than a coin. ${S.pack === 'streaming' && bp.badDef.startsWith('worst') ? 'The pick beats doing nothing in every future, so the downside is earning less, not losing money.' : 'Watch the drivers in the failure region instead.'}</div>` : sp ? `<h4>Signpost to watch</h4><div class="callout">${spText(sp)}, you are probably in a bad future: this flags ${pct(sp.hit, 0)} of them, with ${pct(sp.false, 0)} false alarms. ${S.pack === 'streaming' ? 'Pre-agree the fallback: switch on the save offer and pause the premium rise.' : 'Pre-agree the fallback: move budget to the ground game.'}</div>` : ''}`;
}
function renderSegments() {
  const res = S.data[S.pack], el = $('#segments');
  if (S.pack !== 'streaming') {
    const iv = S.data.ivElection;
    el.innerHTML = `<h3>What voters say (Claude interviews)</h3>${iv ? iv.rows.slice(0, 5).map((q) => `<div class="quote">“${q.reaction}”<div class="who">${nm(q.name)}, ${q.city} ${q.state} · leans ${q.lean} · top issue: ${q.top_issue}</div></div>`).join('') : '<p class="muted">Interviews not generated yet.</p>'}`;
    return;
  }
  const at = res?.attribution;
  if (!at || !res.segments) { el.innerHTML = '<h3>Who leaves</h3><p class="muted">Not computed yet.</p>'; return; }
  el.innerHTML = `<h3>Who the engine’s pick pushes out</h3>
    <p class="small muted">Twin futures share every person’s luck, so the same household can be compared with and without the plan. Averaged over ${at.futures} futures, 12 weeks.</p>
    <div class="stat-row">
      <div><span class="big">${K(at.pushedOut)}</span><span class="small muted">pushed out by the plan</span></div>
      <div><span class="big">${K(at.wouldLeaveAnyway)}</span><span class="small muted">would have left anyway</span></div>
      <div><span class="big">${K(at.keptByPlan)}</span><span class="small muted">kept by the plan</span></div>
    </div>
    <p class="small">The most exposed 10% of households carry <b>${pct(at.top10Share, 0)}</b> of the push-out, so retention offers can be narrow. About ${K(at.pushedToRivio)} of those pushed out end up at Rivio. “Kept by the plan” are people who would have left with no change but stay under the plan (its offers and content).</p>
    <div id="segbars"></div>`;
  const rows = res.segments.map((s) => ({ label: s.val, a: s.pushed, b: s.anyway, dim: s.dim }));
  const order = ['type', 'age', 'income', 'kids'];
  bars($('#segbars'), order.flatMap((d) => rows.filter((r) => r.dim === d)), { aLabel: 'Pushed out by the plan', bLabel: 'Would leave anyway' });
}

function spText(sp) {
  const v = sp.unit === 'pct' ? pct(sp.threshold, 2) : sp.unit === 'pts' ? `${sp.threshold >= 0 ? '+' : ''}${sp.threshold.toFixed(1)} pts` : sp.threshold.toFixed(2);
  return `If <b>${sp.label}</b> comes in ${sp.dir > 0 ? 'above' : 'below'} <b>${v}</b>`;
}

// ---------------- what in the moving world drives the result ----------------
function renderDrivers() {
  const res = S.data[S.pack], el = $('#drivers');
  if (!res?.drivers) { el.innerHTML = '<h3>What moves the result</h3><p class="muted">Not computed yet.</p>'; return; }
  const what = S.pack === 'streaming' ? 'the engine pick’s year-1 gain' : 'Ortiz’s margin under the engine pick';
  el.innerHTML = `<h3>What in the moving world drives the result</h3>
    <p class="small muted">Rank correlation between how the environment actually unfolded in each of ${res.futuresDetail} futures and ${what}. Right = helps, left = hurts.</p>
    ${res.drivers.map((d) => {
      const w = Math.min(50, Math.abs(d.rho) * 50), left = d.rho >= 0 ? 50 : 50 - w;
      return `<div class="rho-row"><div>${d.label}</div><div class="rho-track"><div class="mid"></div><div class="fill" style="left:${left}%;width:${w}%;background:${d.rho >= 0 ? 'var(--good)' : 'var(--bad)'}"></div></div><div class="rho-val">${d.rho >= 0 ? '+' : '−'}${Math.abs(d.rho).toFixed(2)}</div></div>`;
    }).join('')}
    <p class="small muted">Correlation, not proof of cause. The uncertain inputs behind these paths are what PRIM searches over in the breakpoints card.</p>`;
}

// ---------------- engine self-checks ----------------
function renderChecks() {
  const v = S.data.verify, el = $('#checks');
  if (!v) { el.innerHTML = '<h3>Engine self-checks</h3><p class="muted">Run npm test.</p>'; return; }
  const ok = v.passed === v.total;
  el.innerHTML = `<h3>Engine self-checks</h3>
    <div class="stat-row"><div><span class="big" style="color:var(--${ok ? 'good' : 'bad'})">${v.passed}/${v.total}</span><span class="small muted">invariants pass (npm test)</span></div></div>
    <ul class="checks">${v.results.map((r) => `<li><span class="${r.pass ? 'ok' : 'no'}">${r.pass ? '✓' : '✗'}</span><b>${r.name}</b> <span class="muted small">${r.group}</span><span class="d">${r.detail}</span></li>`).join('')}</ul>`;
}

// ---------------- stress tests ----------------
function renderStress() {
  const res = S.data[S.pack], el = $('#stress');
  if (!res?.stress) { el.innerHTML = '<h3>Stress tests</h3><p class="muted">Not computed yet.</p>'; return; }
  const st = res.stress, plans = st[0].plans.map((p) => p.name);
  const cell = (p) => (S.pack === 'streaming' ? `${signed(p.gain.p50, $M)}<div class="small muted">${pct(p.pBeats, 0)} beat it</div>` : `${pct(p.win, 0)}`);
  el.innerHTML = `<div class="section-head"><h2>Stress tests: does the answer survive a harsher world?</h2><p class="muted">${S.pack === 'streaming' ? 'Median year-1 gain vs doing nothing in the same stressed world, and how often each plan beats doing nothing.' : 'Ortiz’s win probability under each plan.'} Each row changes one thing about the world and reruns every plan.</p></div>
    <div class="stress-wrap"><table><tr><th>World</th>${plans.map((p) => `<th class="num">${p}</th>`).join('')}<th>Verdict</th></tr>
    ${st.map((s) => `<tr><td><b>${s.name}</b></td>${s.plans.map((p) => `<td class="num${p.name === s.best ? ' best-cell' : ''}">${cell(p)}</td>`).join('')}<td class="small">${s.flips.length ? `<span class="flip">${s.flips.slice(0, 2).join('; ')}</span>` : '<span class="noflip">Holds: same best plan</span>'}</td></tr>`).join('')}
    </table></div>`;
}

function renderSayDo() {
  const el = $('#saydo');
  if (S.pack === 'election') {
    const iv = S.data.ivElection;
    if (!iv) { el.innerHTML = '<h3>Interviews</h3><p class="muted">Not generated yet.</p>'; return; }
    const agree = iv.rows.filter((r) => (r.lean === 'Ortiz' && r.engineState === 0) || (r.lean === 'Hale' && r.engineState === 2) || (r.lean === 'undecided' && r.engineState === 1)).length;
    el.innerHTML = `<h3>LLM interviews vs the engine</h3><p>${iv.rows.length} Nemotron voters were interviewed by Claude. Their stated lean matches the engine's starting state for <b>${pct(agree / iv.rows.length, 0)}</b> of them. We use interviews for the <i>why</i> and for quotes, not for the vote count.</p>
      ${iv.rows.slice(5, 9).map((q) => `<div class="quote">“${q.what_would_change_my_mind}”<div class="who">${nm(q.name)} on what would change their mind</div></div>`).join('')}`;
    return;
  }
  const iv = S.data.ivStreaming, res = S.data.streaming;
  if (!iv) { el.innerHTML = '<h3>Say vs do</h3><p class="muted">Interviews not generated yet.</p>'; return; }
  const plan2 = res?.detail?.find((d) => d.name === '+$2 Standard'), base = res?.detail?.[0];
  const engine = plan2 && base ? (plan2.stats.subsLost.p50 - base.stats.subsLost.p50) / 1e7 : null;
  const st2 = iv.byHike.find((b) => b.hike === 2);
  const fr = iv.framing;
  el.innerHTML = `<h3>Say vs do</h3>
    <p>We interviewed ${iv.rows.length} Nemotron personas with Claude, each told a randomly assigned new price. What they <i>say</i> is far from what people <i>do</i>:</p>
    <div id="saybars"></div>
    <p class="small muted">That gap is the point. Surveys say the same thing (Deloitte: 60% say a $5 hike would make them cancel), yet Netflix churn rose less than a point. So interviews set only <b>relative</b> effects and the <b>why</b>; the behaviour model, calibrated on real churn, sets the size.
    ${fr ? ` One more warning sign: told the reason for the hike, the panel's stated leaving went <b>${fr[1].statedLeave > fr[0].statedLeave ? 'up' : 'down'}</b> (${pct(fr[0].statedLeave, 0)} → ${pct(fr[1].statedLeave, 0)}), while field research finds a fair reason <b>cuts</b> attrition by 29.5%. So the engine uses the published effect, not the panel's.` : ''}</p>
    ${iv.rows.filter((r) => r.action !== 'keep').slice(0, 2).concat(iv.rows.filter((r) => r.action === 'keep').slice(0, 1)).map((q) => `<div class="quote">“${q.reaction}”<div class="who">${nm(q.name)}, ${q.city} ${q.state} · ${q.plan} $${q.oldPrice}→$${q.newPrice} · says: ${q.action.replace(/_/g, ' ')}</div></div>`).join('')}`;
  const rowsB = iv.byHike.map((b) => ({ label: `+$${b.hike} (stated)`, a: b.statedLeave, b: 0 }));
  if (engine != null) rowsB.push({ label: '+$2 (engine, 12 wks)', a: Math.max(0, engine), b: 0 });
  bars($('#saybars'), rowsB, { aLabel: 'Share leaving', bLabel: '' });
}

// ---------------- assumptions (editable) ----------------
const ASSUME = {
  streaming: () => {
    const c = S.data.calibration;
    const range = (k) => { if (!c) return ''; const v = c.posterior.map((p) => p[k]).sort((a, b) => a - b); return `${v[Math.floor(v.length * 0.1)].toFixed(2)}–${v[Math.floor(v.length * 0.9)].toFixed(2)}`; };
    const cal = c ? c.prior.map((p) => ({ key: p.key, label: p.label, tag: 'calibrated', src: `ABC posterior 80%: ${range(p.key)}`, value: c.mean[p.key] })) : [];
    return [
      ...cal,
      { key: 'aPress', label: 'Reconsider rate at full press heat', tag: 'guessed', src: 'Not identifiable from churn alone', value: streaming.defaultParams.aPress },
      { key: 'aRival', label: 'Reconsider rate when Rivio advertises', tag: 'guessed', src: 'Promo response from industry anecdotes', value: streaming.defaultParams.aRival },
      { key: 'aSocial', label: 'Pull from friends who cancelled', tag: 'sourced', src: 'Nitzan & Libai 2011: +80% hazard per defecting neighbour', value: streaming.defaultParams.aSocial },
      { key: 'aBuzz', label: 'Reconsider rate at full social buzz', tag: 'guessed', src: 'Not identifiable from churn alone; stress-tested', value: streaming.defaultParams.aBuzz },
      { key: 'adArpu', label: 'Ad revenue per ad-plan member ($/mo)', tag: 'guessed', src: 'Also an uncertain input (2.5–6) across futures', value: streaming.defaultParams.adArpu },
      { label: 'Loss aversion λ', tag: 'sourced', src: 'Brown et al. 2024 meta-analysis: 1.96', fixed: '1.96 ± spread' },
      { label: 'Resubscribe hazard', tag: 'sourced', src: 'Antenna: ~25% back in 3 months', fixed: '9%/mo, then 2%' },
      { label: 'Reason framing cuts attrition', tag: 'sourced', src: 'Fairness research: −29.5%', fixed: '−29.5%' },
      { label: 'Streamly baseline churn', tag: 'guessed', src: 'Between Netflix (2%) and category (4.6%)', fixed: '3.0%/mo' },
      { label: 'Plan mix ads/standard/premium', tag: 'guessed', src: 'Netflix-like', fixed: '30 / 48 / 22%' },
      { label: 'Rivio moves', tag: 'llm', src: 'Claude playbook, 54 situations, game-theory referee', fixed: 'menu of 7' },
      { label: 'Personas', tag: 'sourced', src: 'NVIDIA Nemotron-Personas-USA, raked to a streaming age/urban mix', fixed: '12K households' },
      ...envRows(streaming),
    ];
  },
  election: () => [
    { key: 'adEff', label: 'Ad persuasion per exposure', tag: 'guessed', src: 'Scaled so a campaign moves ~1 pt', value: election.defaultParams.adEff },
    { key: 'adDecay', label: 'Weekly ad-effect retention', tag: 'sourced', src: 'Hill et al. 2013: fades in 1–2 weeks', value: election.defaultParams.adDecay },
    { key: 'canvassLift', label: 'Turnout lift if contacted', tag: 'sourced', src: 'Green & Gerber: +2–3 pts', value: election.defaultParams.canvassLift },
    { key: 'attackHit', label: 'Attack ad damage to target', tag: 'guessed', src: 'Lau et al. 2007: small, mixed', value: election.defaultParams.attackHit },
    { key: 'backlash', label: 'Attack backlash on sponsor', tag: 'guessed', src: 'Lau et al. 2007', value: election.defaultParams.backlash },
    { key: 'socialW', label: 'Pull from neighbours’ leanings', tag: 'guessed', src: 'Homophily network, 10 ties', value: election.defaultParams.socialW },
    ...election.assumptions.map(([label, tag, src]) => ({ label, tag, src, fixed: '' })),
    ...envRows(election),
  ],
};
function envRows(pack) {
  return (pack.environment || []).filter((p) => p.basis && p.kind !== 'display').map((p) => ({ label: `Environment: ${p.label}`, tag: p.tag || 'guessed', src: p.basis, fixed: { ar1: 'drifts + jumps', regime: 'switches', hawkes: 'self-exciting', ratchet: 'steps up', custom: 'moves weekly' }[p.kind] || 'moves weekly' }));
}
function renderAssumptions() {
  const rows = ASSUME[S.pack]();
  $('#assumptions').innerHTML = `<h3>Assumptions you can see and change</h3>
    <p class="small muted"><span class="pill sourced">sourced</span> from published data · <span class="pill calibrated">calibrated</span> fitted to real history · <span class="pill guessed">guessed</span> our judgment · <span class="pill llm">LLM</span> generated by Claude</p>
    <table class="assume"><tr><th>Assumption</th><th>Value</th><th>Basis</th></tr>
    ${rows.map((r) => `<tr><td>${r.label} <span class="pill ${r.tag}">${r.tag}</span></td><td>${r.key ? `<input type="number" step="any" data-k="${r.key}" value="${(S.overrides[r.key] ?? r.value)?.toFixed?.(3) ?? r.value}">` : `<span class="small">${r.fixed}</span>`}</td><td class="small muted">${r.src}</td></tr>`).join('')}</table>
    <button class="primary" id="apply-assume" style="margin-top:10px">Re-run with my assumptions</button>`;
  $('#apply-assume').onclick = () => {
    const ov = {};
    $('#assumptions').querySelectorAll('input[data-k]').forEach((i) => { const r = rows.find((x) => x.key === i.dataset.k); if (Math.abs(+i.value - r.value) > 1e-6) ov[i.dataset.k] = +i.value; });
    S.overrides = ov; run();
  };
}

// ---------------- the dot stage ----------------
const stage = (() => {
  const cv = $('#dots'), ctx = cv.getContext('2d');
  let pack = null, frames = null, nDisp = 0, weeks = 0, layouts = [], rep = null, dpr = 1, W = 0, H = 0, centers = [], counts = [];
  const GA = Math.PI * (3 - Math.sqrt(5));
  function resize() { dpr = window.devicePixelRatio || 1; W = cv.clientWidth; H = 360; cv.width = W * dpr; cv.height = H * dpr; if (frames) build(); draw(S.t); }
  window.addEventListener('resize', resize);
  function build() {
    const K = pack.stateLabels.length;
    counts = [];
    const maxC = new Array(K).fill(1);
    for (let t = 0; t <= weeks; t++) { const c = new Array(K).fill(0); for (let i = 0; i < nDisp; i++) c[frames[t * nDisp + i]]++; counts.push(c); c.forEach((v, k) => (maxC[k] = Math.max(maxC[k], v))); }
    // spacing so that the largest regions fit
    let s = 2.6;
    const fit = () => { const r = maxC.map((c) => s * Math.sqrt(c) + 4); return { r, w: r.reduce((a, b) => a + 2 * b, 0) + 18 * (K - 1), h: 2 * Math.max(...r) }; };
    while ((fit().w > W - 16 || fit().h > H - 46) && s > 0.6) s -= 0.05;
    const { r, w } = fit();
    let x = (W - w) / 2;
    centers = r.map((rk) => { const c = { x: x + rk, y: (H - 30) / 2 + 4, r: rk }; x += 2 * rk + 18; return c; });
    // arrival order: who joined each state when (newcomers land on the rim)
    const arrive = new Int16Array(nDisp);
    layouts = [];
    for (let t = 0; t <= weeks; t++) {
      const pos = new Float32Array(nDisp * 2);
      const members = Array.from({ length: K }, () => []);
      for (let i = 0; i < nDisp; i++) { const st = frames[t * nDisp + i]; if (t > 0 && frames[(t - 1) * nDisp + i] !== st) arrive[i] = t; members[st].push(i); }
      members.forEach((m, k) => {
        m.sort((a, b) => arrive[a] - arrive[b] || a - b);
        m.forEach((i, rank) => { const rr = s * Math.sqrt(rank + 0.5), th = rank * GA; pos[2 * i] = centers[k].x + rr * Math.cos(th); pos[2 * i + 1] = centers[k].y + rr * Math.sin(th); });
      });
      layouts.push(pos);
    }
  }
  function draw(tf) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!frames || !layouts.length) return;
    const t0 = Math.floor(tf), t1 = Math.min(weeks, t0 + 1), a = tf - t0;
    const e = a < 0.5 ? 2 * a * a : 1 - (-2 * a + 2) ** 2 / 2;
    const A = layouts[t0], B = layouts[t1], cur = Math.round(tf);
    const col = pack.stateColors;
    const sz = 1.8;
    for (let k = 0; k < col.length; k++) {
      ctx.fillStyle = col[k];
      for (let i = 0; i < nDisp; i++) {
        if (frames[cur * nDisp + i] !== k) continue;
        const x = A[2 * i] + (B[2 * i] - A[2 * i]) * e, y = A[2 * i + 1] + (B[2 * i + 1] - A[2 * i + 1]) * e;
        ctx.fillRect(x - sz / 2, y - sz / 2, sz, sz);
      }
    }
    if (S.sel != null) { const i = S.sel; const x = A[2 * i] + (B[2 * i] - A[2 * i]) * e, y = A[2 * i + 1] + (B[2 * i + 1] - A[2 * i + 1]) * e; ctx.strokeStyle = getComputedStyle(document.body).color; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.stroke(); }
    ctx.font = '600 12px Manrope, sans-serif'; ctx.textAlign = 'center';
    const c = counts[cur];
    const row = rep.series[Math.max(0, cur - 1)];
    centers.forEach((cn, k) => {
      ctx.fillStyle = getComputedStyle(document.body).color;
      ctx.fillText(pack.stateLabels[k], cn.x, H - 16);
      ctx.fillStyle = col[k];
      const label = pack === streaming && row ? (k < 3 ? M(row.byTier[k]) : k === 3 ? M(row.byTier[3]) : M(row.byTier[4])) : pct(c[k] / nDisp, 0);
      ctx.fillText(cur === 0 && pack === streaming ? pct(c[k] / nDisp, 0) : label, cn.x, H - 2);
    });
    $('#week-label').textContent = `Week ${cur} of ${weeks}`;
    const ev = (rep.events || []).filter((x) => x.t + 1 <= cur && x.t + 1 > cur - 2).slice(-3);
    $('#ticker').innerHTML = ev.map((x) => `<div><span class="tag ${x.type}">W${x.t + 1} ${x.type}</span>${x.text}</div>`).join('') || '<div class="muted">Press play to watch the weeks unfold.</div>';
  }
  function nearest(mx, my) {
    const P = layouts[Math.round(S.t)]; let best = -1, bd = 64;
    for (let i = 0; i < nDisp; i++) { const dx = P[2 * i] - mx, dy = P[2 * i + 1] - my, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = i; } }
    return best;
  }
  cv.addEventListener('click', (ev) => { if (!frames) return; const r = cv.getBoundingClientRect(); const i = nearest(ev.clientX - r.left, ev.clientY - r.top); if (i >= 0) { S.sel = i; draw(S.t); openPerson(i); } });
  return {
    setPack(p) { pack = p; frames = null; S.sel = null; ctx.clearRect(0, 0, cv.width, cv.height); },
    setFrames(f, n, w, r) { frames = f; nDisp = n; weeks = w; rep = r; $('#scrub').max = w; S.sel = null; resize(); setT(0); play(); },
    draw, get rep() { return rep; }, get frames() { return frames; }, get nDisp() { return nDisp; }, get weeks() { return weeks; },
  };
})();

function setT(t) { t = Math.max(0, Math.min(stage.weeks || 0, t)); S.t = t; $('#scrub').value = t; stage.draw(t); }
$('#scrub').oninput = (e) => { S.playing = false; $('#play').textContent = '▶'; setT(+e.target.value); };
let playToken = 0;
function play() {
  S.playing = true; $('#play').textContent = '❚❚';
  const token = ++playToken;
  let last = null;
  const step = (now) => {
    if (!S.playing || token !== playToken) return;
    if (last === null) last = now;
    const t = Math.min(stage.weeks, S.t + Math.max(0, now - last) / 550); last = now;
    setT(t);
    if (t >= stage.weeks) { S.playing = false; $('#play').textContent = '↺'; return; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
$('#play').onclick = () => { if (S.playing) { S.playing = false; $('#play').textContent = '▶'; } else { if (S.t >= stage.weeks) setT(0); play(); } };

// ---------------- persona drawer + live interview ----------------
async function card(src) {
  const c = Math.floor(src / 1000);
  if (!S.cards[c]) S.cards[c] = await getJSON(`../data/cards/c${c}.json`);
  return S.cards[c]?.[src % 1000];
}
function storyFor(i) {
  const f = stage.frames, n = stage.nDisp, W = stage.weeks, pack = PACKS[S.pack];
  const states = Array.from({ length: W + 1 }, (_, t) => f[t * n + i]);
  const rep = stage.rep;
  const lines = [];
  if (S.pack === 'streaming') {
    const tiers = streaming.market.tiers, L = S.levers;
    const start = states[0];
    lines.push(`You subscribe to Streamly on the ${pack.stateLabels[start]} plan ($${tiers[Math.min(start, 2)].old}/month).`);
    if (L.stdNew !== 12.99) lines.push(`Streamly announced Standard goes from $12.99 to $${L.stdNew}${L.adsNew !== 6.99 ? ` and the ad plan to $${L.adsNew}` : ''}${L.premPolicy === 'follow' ? ', with Premium rising too' : ''}.${L.framing === 'reason' ? ' The email said the money pays for new shows and live sports.' : ''}`);
    for (let t = 1; t <= W; t++) if (states[t] !== states[t - 1]) lines.push(`In week ${t} you moved from ${pack.stateLabels[states[t - 1]]} to ${pack.stateLabels[states[t]]}.`);
    if (states.every((s) => s === start)) lines.push('You have stayed on your plan through week 12.');
    const moves = rep.actorLog.filter((m) => m.action !== 'hold').map((m) => `week ${m.t + 1}: ${m.label}`);
    if (moves.length) lines.push(`Meanwhile Rivio (a rival at $13.99): ${moves.join('; ')}.`);
    const world = rep.events.filter((e) => e.type === 'world' || e.type === 'press').slice(0, 6).map((e) => `week ${e.t + 1}: ${e.text}`);
    if (world.length) lines.push(`In the news and online: ${world.join('; ')}.`);
  } else {
    lines.push(`You live in the (fictional) 9th congressional district. Elena Ortiz (Blue, former school-board chair) faces Mark Hale (Red, county commissioner).`);
    lines.push(`Twelve weeks ago you were: ${pack.stateLabels[states[0]]}. Now: ${pack.stateLabels[states[W]]}.`);
    const ev = rep.events.slice(0, 8).map((e) => `week ${e.t + 1}: ${e.text}`);
    if (ev.length) lines.push(`What happened in the campaign: ${ev.join('; ')}.`);
  }
  return { states, text: lines.join(' ') };
}
async function openPerson(i) {
  const src = S.meta.src[S.pack][i];
  const c = await card(src);
  const story = storyFor(i);
  const pack = PACKS[S.pack];
  const iv = (S.pack === 'streaming' ? S.data.ivStreaming : S.data.ivElection)?.rows.find((r) => r.src === src);
  const drawer = $('#drawer');
  drawer.hidden = false;
  $('#drawer-body').innerHTML = !c ? '<p class="muted">Persona card not found.</p>' : `
    <h2>${c.name}</h2>
    <div class="muted small">${c.age} · ${c.sex} · ${c.occupation} · ${c.city}, ${c.state}</div>
    <p>${c.persona}</p>
    <p class="small muted">${c.background}</p>
    <h4>Their 12 weeks in the simulation</h4>
    <div class="timeline">${story.states.map((s, t) => `<span title="Week ${t}: ${pack.stateLabels[s]}" style="background:${pack.stateColors[s]}"></span>`).join('')}</div>
    <p class="small">${story.text}</p>
    ${iv ? `<h4>From the offline Claude panel</h4><div class="quote">“${iv.reaction}”<div class="who">${S.pack === 'streaming' ? `told $${iv.oldPrice}→$${iv.newPrice}; says: ${iv.action.replace(/_/g, ' ')}` : `leans ${iv.lean}; would change mind if: ${iv.what_would_change_my_mind}`}</div></div>` : ''}
    <h4>Interview them live</h4>
    <input type="text" id="iv-q" placeholder="${S.pack === 'streaming' ? 'Walk me through what you decided and why.' : 'How are you thinking about this race?'}">
    <button class="primary" id="iv-go">Ask (Claude)</button>
    <div id="iv-out" class="quote" hidden></div>
    <p class="small muted">Live answers come from Claude in character, grounded in this persona and what happened to them in the simulation. They explain the <i>why</i>; the numbers come from the calibrated engine.</p>`;
  const go = $('#iv-go');
  $('#iv-q').onkeydown = (e) => { if (e.key === 'Enter' && !go.disabled) go.click(); };
  if (go) go.onclick = async () => {
    go.disabled = true; go.textContent = 'Thinking…';
    const out = $('#iv-out'); out.hidden = false; out.textContent = '';
    try {
      const r = await fetch('/api/interview', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ card: c, context: story.text, question: $('#iv-q').value || $('#iv-q').placeholder }) });
      const j = await r.json();
      out.innerHTML = j.text ? `“${j.text.replace(/</g, '&lt;')}”<div class="who">${c.name}, live</div>` : `<span class="muted">${j.error || 'No answer.'}</span>`;
    } catch { out.innerHTML = '<span class="muted">Live interviews need the local server (npm run serve).</span>'; }
    go.disabled = false; go.textContent = 'Ask again';
  };
}
$('#drawer-close').onclick = () => { $('#drawer').hidden = true; S.sel = null; stage.draw(S.t); };

// ---------------- boot ----------------
(async () => {
  const [calibration, rs, re, ivS, ivE, verify, decisionData] = await Promise.all([
    getJSON('../data/calibration.json'), getJSON('../data/results/streaming.json'), getJSON('../data/results/election.json'),
    getJSON('../data/interviews/streaming.json'), getJSON('../data/interviews/election.json'), getJSON('../data/results/verify.json'),
    getJSON('../data/results/decision_streaming.json'),
  ]);
  if (calibration) Object.assign(streaming.defaultParams, calibration.mean);
  setDecisionData(decisionData);
  S.data = { calibration, streaming: rs, election: re, ivStreaming: ivS, ivElection: ivE, verify };
  setPack('streaming');
  worker.postMessage({ type: 'init' });
})();
