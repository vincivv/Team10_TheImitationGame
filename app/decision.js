// Executive decision view. Uses the same engine/decision.js as the offline run, so moving a
// limit recalculates the recommendation in the browser.
import { decide, limitsFromConfig, optionsFromConfig, scorePlan, dotQuantiles, rivalMatrix, scenarioCoverage, quantileOf, rolloutPlan, decisionNarrative } from '../engine/decision.js';
import { dotplot } from './charts.js';

const $ = (s) => document.querySelector(s);
const money = (v, d = 1) => `${v < 0 ? '−' : ''}$${Math.abs(v / 1e6).toFixed(d)}M`;
const signedMoney = (v, d = 1) => `${v > 0 ? '+' : ''}${money(v, d)}`;
const pct = (v, d = 0) => (v == null ? '—' : `${(v * 100).toFixed(d)}%`);
const pts = (v, d = 2) => (v == null ? '—' : `${v.toFixed(d)}%`);
const K = (v) => `${Math.round(v / 1e3).toLocaleString()}K`;
const ACTION = {
  roll_out: { label: 'Roll out', tone: 'good', text: 'The plan clears the limits and every confidence test.' },
  stage: { label: 'Stage it', tone: 'warn', text: 'The plan clears the limits, but confidence is not high enough for a full rollout. Start with a limited billing cohort, then decide on the rest.' },
  pilot: { label: 'Pilot first', tone: 'warn', text: 'The plan clears the limits, but two or more confidence tests fail. Test it on a small cohort or one region before any wider rollout.' },
  hold: { label: 'Hold', tone: 'bad', text: 'No plan clears every limit. Keep the current price and redesign the plan or retention package.' },
};

let data = null, limits = null, defaults = null, options = null, input = null, last = null, timer = null;

export function setDecisionData(json) {
  data = json;
  if (!data) return;
  defaults = limitsFromConfig(data.config); limits = { ...defaults }; options = optionsFromConfig(data.config);
  input = { plans: data.plans, baseValue: data.baseValue, factors: data.factors, backtest: data.backtest, stress: data.stress };
}

export function showDecision(packId) {
  const el = $('#decision');
  el.hidden = packId !== 'streaming';
  if (el.hidden) return;
  if (!data) { el.innerHTML = '<div class="card"><h3>Decision</h3><p class="muted">Run npm run decide to create the recommendation.</p></div>'; return; }
  el.innerHTML = shell();
  bindControls();
  render();
}

const planOf = (id) => data.plans.find((p) => p.id === id);
const scoreOf = (r, id) => r.scores.find((s) => s.id === id);

function shell() {
  const status = data.config.status === 'APPROVED' ? '<span class="pill sourced">approved limits</span>' : '<span class="pill guessed">draft limits</span>';
  return `<div class="section-head"><h2>Decision</h2><p class="muted">Results describe simulated futures. They are not probabilities of real outcomes. ${status}</p></div>
    <div id="d-banner"></div><div id="d-tiles" class="tile-grid"></div>
    <div class="decision-main">
      <div class="card"><h3>Net gain across simulated futures</h3><p class="small muted">Each dot is 2% of ${data.baseValue.length.toLocaleString()} futures.</p><div id="d-dots"></div></div>
      <div class="card" id="d-controls">${controls()}</div>
    </div>
    <div class="card" id="d-plans"></div>
    <section class="two inner"><div class="card" id="d-rival"></div><div class="card" id="d-breaks"></div></section>
    <div class="card" id="d-retention"></div>
    <section class="two inner"><div class="card" id="d-confidence"></div><div class="card" id="d-stress"></div></section>
    <div class="card brief" id="d-brief"></div>`;
}

function controls() {
  const row = (k, label, min, max, step) => `<label class="limit"><span>${label}</span><output id="o-${k}"></output><input type="range" id="l-${k}" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${limits[k]}"></label>`;
  return `<h3>Challenge the limits</h3><p class="small muted">Move a limit to see whether the recommendation changes.</p>
    ${row('minGainPct', 'Minimum 12-week revenue gain', 0, 15, 0.5)}
    ${row('maxHarmPct', 'Maximum extra subscribers lost', 0.25, 5, 0.25)}
    ${row('minPassShare', 'Required share of futures', 0.5, 1, 0.05)}
    ${row('tailFloor', 'Worst 10% average gain floor', -20e6, 40e6, 5e6)}
    <button class="ghost" id="l-reset">Reset to saved limits</button>`;
}

function limitText(k, v) {
  return k === 'minGainPct' ? `+${v}%` : k === 'maxHarmPct' ? `${v}% of base` : k === 'minPassShare' ? `${Math.round(v * 100)}%` : money(v, 0);
}
function bindControls() {
  document.querySelectorAll('#d-controls input').forEach((i) => (i.oninput = () => { limits[i.dataset.k] = +i.value; schedule(); }));
  $('#l-reset').onclick = () => { limits = { ...defaults }; document.querySelectorAll('#d-controls input').forEach((i) => { i.value = limits[i.dataset.k]; }); schedule(); };
}
function showLimits() { for (const k of Object.keys(limits)) $(`#o-${k}`).textContent = limitText(k, limits[k]); }
function schedule() { showLimits(); clearTimeout(timer); timer = setTimeout(render, 70); }

function render() {
  const r = last = decide(input, limits, options);
  showLimits();
  renderBanner(r); renderTiles(r); renderDots(r); renderPlans(r); renderRival(r); renderBreaks(r); renderRetention(r); renderConfidence(r); renderStress(r); renderBrief(r);
}

function renderBanner(r) {
  const a = ACTION[r.action], p = planOf(r.pickId);
  const moved = data.recommendation.pickId !== r.pickId || data.recommendation.action !== r.action;
  $('#d-banner').innerHTML = `<div class="card banner ${a.tone}"><div><div class="eyebrow">Recommendation</div><div class="decision-word">${a.label}</div></div>
    <div class="banner-body"><div class="banner-plan">${p ? p.name : 'No qualifying plan'}</div>${p ? `<div class="small muted">${p.description}</div>` : ''}<p>${a.text}</p></div>
    <div class="banner-side"><span class="eyebrow">Decision confidence</span><b>${r.grade}</b><span class="small muted">${r.tests.filter((t) => t.pass).length} of ${r.tests.length} tests pass</span>${moved ? '<span class="pill guessed">changed by your limits</span>' : ''}</div></div>`;
}

function renderTiles(r) {
  const s = scoreOf(r, r.pickId), p = planOf(r.pickId);
  if (!s) { $('#d-tiles').innerHTML = ''; return; }
  const ext = [...p.extended].sort((a, b) => a - b), netSubs = -s.harmMean * 1e5;
  const tile = (label, big, small) => `<div class="card tile"><span class="small muted">${label}</span><b>${big}</b><span class="small muted">${small}</span></div>`;
  $('#d-tiles').innerHTML = tile('Net gain over 12 weeks', signedMoney(s.p50), `${signedMoney(s.p10)} to ${signedMoney(s.p90)} (P10–P90)`)
    + tile('Extra subscribers lost', pts(s.harmMean), `P90 ${pts(s.harmP90)} of the base`)
    + tile('Net subscribers vs no change', `${netSubs >= 0 ? '+' : '−'}${K(Math.abs(netSubs))}`, 'average at week 12')
    + tile('Cleared both limits', pct(s.passShare, s.passShare === 1 ? 0 : 1), `of ${data.baseValue.length.toLocaleString()} simulated futures`)
    + tile('Year-1 estimate', signedMoney(quantileOf(ext, 0.5), 0), 'extrapolated beyond week 12');
}

function renderDots(r) {
  const ids = [r.pickId, r.runnerUpId].filter(Boolean), colors = ['var(--accent)', 'var(--accent-2)'];
  const base = data.baseValue.reduce((a, b) => a + b, 0) / data.baseValue.length;
  dotplot($('#d-dots'), { series: ids.map((id, i) => ({ label: `${i ? 'Runner-up' : 'Pick'}: ${planOf(id).name}`, color: colors[i], values: dotQuantiles(planOf(id).value, 50) })), ref: (limits.minGainPct / 100) * base, refLabel: 'minimum gain', fmt: (v) => money(v, 0) });
}

function statusOf(r, id) {
  if (id === r.pickId) return '<span class="pill sourced">pick</span>';
  if (r.eligibleIds.includes(id)) return '<span class="pill calibrated">qualifies</span>';
  return '<span class="pill">misses a limit</span>';
}
function renderPlans(r) {
  const rows = [...r.scores].sort((a, b) => (b.id === r.pickId) - (a.id === r.pickId) || b.mean - a.mean);
  $('#d-plans').innerHTML = `<h3>Plan comparison</h3><p class="small muted">${data.run.strategiesSearched.toLocaleString()} strategies searched, ${data.plans.length} confirmed on ${data.baseValue.length.toLocaleString()} fresh futures with ${data.run.households.toLocaleString()} households. Gains compare each plan with its no-change twin.</p>
    <div class="stress-wrap"><table><tr><th>Plan</th><th>Status</th><th class="num">Cleared limits</th><th class="num">Median gain</th><th class="num">P10–P90</th><th class="num">Worst 10%</th><th class="num">Extra lost, P90</th><th class="num">Loss limit needed</th></tr>
    ${rows.map((s) => { const p = planOf(s.id), need = r.harmLimitNeeded[s.id]; return `<tr class="${s.id === r.pickId ? 'best' : ''}"><td><b>${p.name}</b><div class="small muted">${p.description}</div></td><td>${statusOf(r, s.id)}</td><td class="num">${pct(s.passShare)}</td><td class="num">${signedMoney(s.p50)}</td><td class="num">${signedMoney(s.p10)} to ${signedMoney(s.p90)}</td><td class="num">${signedMoney(s.tail)}</td><td class="num">${pts(s.harmP90)}</td><td class="num">${need == null ? 'none' : pts(need)}</td></tr>`; }).join('')}
    <tr class="dim"><td><b>No change</b><div class="small muted">Baseline in every future</div></td><td></td><td class="num">—</td><td class="num">$0.0M</td><td class="num">—</td><td class="num">—</td><td class="num">0.00%</td><td class="num">—</td></tr></table></div>`;
}

function renderRival(r) {
  const p = planOf(r.pickId) || planOf(r.runnerUpId);
  const m = rivalMatrix(p, data.baseValue, limits, p.rival, data.rivalPaths);
  const cells = p.rival.map((c, f) => `${data.rivalPaths[c]} · ${data.cells[f]}`), cov = scenarioCoverage(cells, data.allCells, data.config.coverage.min_futures_per_cell);
  $('#d-rival').innerHTML = `<h3>How Rivio changes the answer</h3><p class="small muted">${p.name}. Rivio reacts inside each simulated future.</p>
    <div class="stress-wrap"><table><tr><th>Rivio's path</th><th class="num">Futures</th><th class="num">Cleared limits</th><th class="num">Median gain</th></tr>${m.map((x) => `<tr><td>${x.label}</td><td class="num">${x.n}</td><td class="num">${pct(x.passShare)}</td><td class="num">${x.n ? signedMoney(x.median) : '—'}</td></tr>`).join('')}</table></div>
    <p class="small muted"><b>Scenario coverage:</b> ${cov.covered} of ${cov.total} defined rival, budget and backlash combinations have at least ${cov.minFutures} futures (${pct(cov.share)}).</p>`;
}

function samePick(r) { return r.pickId === data.recommendation.pickId; }
const inSentence = (s) => (/^Rivio/.test(s) ? s : s[0].toLowerCase() + s.slice(1));
function breakLine() {
  const b = data.breaks, box = b.box;
  if (!box || !b.lines.length) return `No compact pattern explains ${b.definition}.`;
  const lift = box.baseRate ? box.density / box.baseRate : 0;
  if (lift < 1.5) return `No strong pattern explains ${b.definition}; the best description only raises the rate from ${pct(box.baseRate)} to ${pct(box.density)}.`;
  return `${b.target === 'failures' ? 'The plan is most likely to miss a limit' : 'The weakest futures are most likely'} when ${b.lines.map(inSentence).join(' and ')}. In that pattern, ${pct(box.density)} of futures are affected, against ${pct(box.baseRate)} overall. It captures ${pct(box.coverage)} of them.`;
}
function watchLine() {
  const s = data.signal;
  if (!s?.usable) return { text: 'No single early signal is reliable enough to trigger an action.', detail: s ? `Best candidate: ${s.label}, ${pct(s.detection)} detection and ${pct(s.falseAlarm)} false alarms.` : '' };
  const v = s.unit === 'pct' ? pct(s.threshold, 2) : s.threshold.toFixed(2);
  return { text: `Watch ${s.label}: ${s.dir > 0 ? 'above' : 'below'} ${v}.`, detail: `${pct(s.detection)} of the weakest or failing futures are detected, with ${pct(s.falseAlarm)} false alarms.` };
}
function renderBreaks(r) {
  const b = data.breaks, w = watchLine();
  $('#d-breaks').innerHTML = `<h3>Where it breaks and what to watch</h3>${samePick(r) ? `<div class="callout">${breakLine()}</div>
    <p class="small muted">${b.failures} of ${data.baseValue.length.toLocaleString()} futures missed the saved limits.${b.factors.length ? ` Factor repeatability: ${b.factors.map((f) => `${f.label} ${pct(f.stability)}`).join(', ')}.` : ''} These are patterns, not proven causes.</p><h4>Early signal</h4><div class="callout">${w.text}<br><span class="small muted">${w.detail}</span></div>`
    : `<div class="callout">Your limits changed the pick. Run <code>npm run decide</code> with these limits saved to analyze where this plan breaks.</div>`}
    <p class="small muted">If a signal is reached, the pre-agreed response should be to pause remaining billing cohorts and use the retention action below. The engine has not simulated that mid-run response.</p>`;
}

function bestAction(s) { const a = s.actions[0]; return a && a.netValuePerHousehold > 0 ? a : null; }
function renderRetention(r) {
  const t = data.retention;
  $('#d-retention').innerHTML = `<h3>Who is exposed and what to offer</h3><p class="small muted">${t.planName}, ${t.futures} paired futures. Actions are compared with the same prices and no retention action, so net value includes offers given to people who would have stayed.</p>
    ${samePick(r) ? '' : '<p class="small muted"><b>This table still describes the saved pick.</b></p>'}
    <div class="stress-wrap"><table><tr><th>Segment</th><th class="num">Households</th><th class="num">Extra churn</th><th class="num">Share pushed out</th><th>Best action by net value</th><th class="num">Churn reduced (P10–P90)</th><th class="num">Net value</th></tr>
    ${t.segments.map((s) => { const a = bestAction(s); return `<tr><td><b>${s.name}</b></td><td class="num">${K(s.households)}</td><td class="num">${s.extraChurnPts.toFixed(2)} pts</td><td class="num">${pct(s.shareOfPushedOut)}</td><td>${a ? a.label : '<span class="muted">No action adds value</span>'}</td><td class="num">${a ? `${a.churnReducedPts.toFixed(2)} pts (${a.churnReducedP10.toFixed(2)} to ${a.churnReducedP90.toFixed(2)})` : '—'}</td><td class="num">${a ? `${signedMoney(a.netValueTotal)}` : '—'}</td></tr>`; }).join('')}</table></div>`;
}

function renderConfidence(r) {
  const h = r.headToHead;
  $('#d-confidence').innerHTML = `<h3>Decision confidence: ${r.grade}</h3><ul class="checks">${r.tests.map((t) => `<li><span class="${t.pass ? 'ok' : 'no'}">${t.pass ? '✓' : '✗'}</span><b>${t.label}</b><span class="d">${t.detail}</span></li>`).join('')}</ul>
    <h4>Other decision rules</h4><ul class="checks">${r.rules.map((x) => `<li><span class="${x.supports ? 'ok' : 'no'}">${x.supports ? '✓' : '✗'}</span><b>${x.label}</b><span class="d">${planOf(x.winnerId).name}</span></li>`).join('')}</ul>
    ${h ? `<p class="small muted">Against ${planOf(h.againstId).name}, the pick earns at least as much in ${pct(h.winShare)} of futures, by ${signedMoney(h.meanDifference)} on average.</p>` : ''}`;
}

function renderStress(r) {
  const id = r.pickId || r.runnerUpId;
  const rows = data.stress.map((s) => { const p = s.plans.find((x) => x.id === id), score = scorePlan({ id, value: p.value, harm: p.harm }, s.baseValue, limits); return { name: s.name, pass: score.passShare, gain: score.p50, ok: score.passShare >= limits.minPassShare }; });
  const ok = rows.filter((x) => x.ok).length;
  const broken = (r.stress?.worlds || []).filter((w) => w.breaks);
  $('#d-stress').innerHTML = `<h3>Stress tests: ${ok} of ${rows.length} clear</h3><p class="small muted">${planOf(id).name}, ${data.config.run.stress_futures} futures per world.</p>
    ${broken.length ? `<p class="small"><b>Breaks in:</b> ${broken.map((w) => `${w.name} (plan B: ${w.fallbackId ? planOf(w.fallbackId).name : 'keep the current price'})`).join('; ')}. This counts against confidence.</p>` : ''}
    <div class="stress-wrap"><table><tr><th>World</th><th class="num">Cleared limits</th><th class="num">Median gain</th></tr>${rows.map((x) => `<tr><td>${x.name}</td><td class="num ${x.ok ? '' : 'stress-miss'}">${pct(x.pass)}</td><td class="num">${signedMoney(x.gain)}</td></tr>`).join('')}</table></div>
    <h4>Evaluation effort</h4><p class="small">${data.run.simulations.toLocaleString()} simulations took ${Math.round(data.run.totalSeconds)} seconds in the latest decision run.</p>`;
}

function renderBrief(r) {
  const a = ACTION[r.action], p = planOf(r.pickId), s = scoreOf(r, r.pickId), w = watchLine();
  const others = r.rules.filter((x) => x.winnerId !== r.pickId).map((x) => `${x.label}: ${planOf(x.winnerId).name}`);
  const harmStress = r.sensitivity.filter((x) => x.label.startsWith('Harm ×')).sort((a, b) => parseFloat(b.label.slice(6)) - parseFloat(a.label.slice(6)))[0];
  const plan = rolloutPlan(r, data.signal, (id) => planOf(id)?.name || id);
  // Same plain-language account the offline run saves, recomputed for the limits on screen.
  const story = decisionNarrative({ rec: r, run: data.run, plans: data.plans, baseValue: data.baseValue, factors: data.factors, signal: data.signal, backtest: data.backtest, breaks: samePick(r) ? data.breaks : null, retention: samePick(r) ? data.retention : null, rollout: plan, config: data.config, labels: { value: 'Net revenue gain over 12 weeks', harm: 'Extra subscribers lost by week 12', horizon: '12 weeks', rival: 'Rivio' }, testedRange: 'a +$3 Standard increase ($15.99)', rivalPaths: data.rivalPaths, rivalNote: data.rivalNote });
  const acts = samePick(r) ? data.retention.segments.slice(0, 3).map((g) => { const x = bestAction(g); return `${g.name}: ${x ? `${x.label}, ${signedMoney(x.netValueTotal)} net` : 'no action adds value'}`; }) : ['Re-run the decision analysis for this plan.'];
  const li = (x) => `<li>${x}</li>`;
  $('#d-brief').innerHTML = `<div class="brief-head"><h3>One-page decision brief</h3><button class="ghost" id="d-print">Print brief</button></div>
    <h2>${a.label}${p ? `: ${p.name}` : ''}</h2><p><b>Confidence: ${r.grade}.</b> ${a.text}</p>
    ${s ? `<div class="brief-grid"><section><h4>Recommendation</h4><ul>${[`Median net gain over 12 weeks: ${signedMoney(s.p50)}, range ${signedMoney(s.p10)} to ${signedMoney(s.p90)}`, `Extra subscribers lost: ${pts(s.harmMean)} average, ${pts(s.harmP90)} at P90`, `Cleared both limits in ${Math.round(s.passShare * data.baseValue.length).toLocaleString()} of ${data.baseValue.length.toLocaleString()} simulated futures`].map(li).join('')}</ul></section>
    <section><h4>What must be true</h4><ul>${[`Extra loss stays at or below ${pts(limits.maxHarmPct)} of subscribers`, `Net gain stays above ${limits.minGainPct}% of no-change revenue`, harmStress ? `At ${harmStress.label.slice(6)}× the simulated loss (the backtest's own month-1 error), this plan clears the limits in ${pct(harmStress.passShare)} of futures` : ''].filter(Boolean).map(li).join('')}</ul></section>
    <section><h4>Alternatives</h4><ul>${(others.length ? others : ['All challenger rules selected this plan']).map(li).join('')}${r.runnerUpId ? li(`Runner-up: ${planOf(r.runnerUpId).name}`) : ''}</ul></section>
    <section><h4>Where it breaks</h4><p>${samePick(r) ? breakLine() : 'Re-run the decision analysis for this plan.'}</p></section>
    ${story.rival.length ? `<section><h4>How Rivio is likely to react</h4><ul>${story.rival.map(li).join('')}</ul></section>` : ''}
    <section><h4>What to watch</h4><p>${w.text} ${w.detail}</p></section>
    <section><h4>What we simulated</h4><ul>${story.simulated.map(li).join('')}</ul></section>
    <section><h4>Main risks</h4><ul>${story.risks.map(li).join('')}</ul></section>
    <section><h4>Do</h4><ol>${story.do.map(li).join('')}</ol><p class="small muted">Owner: Head of Retention. The fallback responses themselves have not been simulated mid-course.</p></section>
    <section><h4>Don't</h4><ul>${story.dont.map(li).join('')}</ul></section>
    <section><h4>Retention actions</h4><ul>${acts.map(li).join('')}</ul></section>
    <section><h4>Key assumptions</h4><ul>${[`Limits: ${limitText('minGainPct', limits.minGainPct)} gain, ${limitText('maxHarmPct', limits.maxHarmPct)}, ${limitText('minPassShare', limits.minPassShare)} of futures`, 'No new sign-ups are simulated', 'Year-1 figures are extrapolated from week 12', data.backtest ? `${Math.round(data.backtest.coverage * data.backtest.nPoints)} of ${data.backtest.nPoints} held-out backtest points fell inside the stated range` : ''].filter(Boolean).map(li).join('')}</ul></section></div>` : '<p>No plan clears every limit under these settings.</p>'}
    <p class="small muted">These results describe simulated futures. They are not probabilities of real outcomes.</p>`;
  $('#d-print').onclick = () => { document.body.classList.add('print-brief'); window.print(); document.body.classList.remove('print-brief'); };
}

export const latestDecision = () => last;
