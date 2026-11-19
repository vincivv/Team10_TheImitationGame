// Decision layer: turns paired futures into a recommendation people can challenge.
// Scenario-agnostic, and used by both the Node run and the browser. A plan is
// { id, name, value[], harm[] }: value is the net gain against the no-change twin in each
// future, harm is the extra harm in percentage points. Shares of futures are simulation
// results, never real-world probabilities.
import { makeRng } from './rng.js';

const TAIL_SHARE = 0.1;

export function quantileOf(sorted, p) {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * p, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
const meanOf = (a) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : NaN; };
const sortedCopy = (a) => Float64Array.from(a).sort();
// Moves the k smallest values to the front without sorting everything (used in resampling).
function gatherSmallest(a, k) {
  let lo = 0, hi = a.length - 1;
  while (lo < hi) {
    const p = a[(lo + hi) >> 1];
    let i = lo, j = hi;
    while (i <= j) {
      while (a[i] < p) i++;
      while (a[j] > p) j--;
      if (i <= j) { const t = a[i]; a[i] = a[j]; a[j] = t; i++; j--; }
    }
    if (k - 1 <= j) hi = j; else if (k - 1 >= i) lo = i; else break;
  }
}

export function limitsFromConfig(c) {
  return { minGainPct: c.limits.min_gain_pct, maxHarmPct: c.limits.max_harm_pct, minPassShare: c.limits.min_pass_share, tailFloor: c.limits.worst_tail_floor };
}
export function optionsFromConfig(c, overrides = {}) {
  const k = c.confidence;
  return { bootstrap: k.bootstrap, stabilityMin: k.stability_min, ruleAgreementMin: k.rule_agreement_min, tieTolerance: k.tie_tolerance, harmStress: k.harm_stress, backtestMinCoverage: k.backtest_min_coverage, seed: k.seed, stressMinPass: k.stress_min_pass ?? 0.5, ...overrides };
}

export const passes = (value, harm, baseValue, limits) => value >= (limits.minGainPct / 100) * baseValue && harm <= limits.maxHarmPct;

/** Score one plan on a set of futures. idx is an optional list of future indices. */
export function scorePlan(plan, baseValue, limits, { idx = null, harmMult = 1, full = true } = {}) {
  const n = idx ? idx.length : plan.value.length;
  const values = new Float64Array(n), harms = new Float64Array(n);
  let pass = 0;
  for (let k = 0; k < n; k++) {
    const f = idx ? idx[k] : k, h = plan.harm[f] * harmMult;
    values[k] = plan.value[f]; harms[k] = h;
    if (passes(values[k], h, baseValue[f], limits)) pass++;
  }
  const mean = meanOf(values);
  const tailN = Math.max(1, Math.ceil(n * TAIL_SHARE));
  gatherSmallest(values, tailN);
  const tail = meanOf(values.subarray(0, tailN));
  const out = { id: plan.id, passShare: n ? pass / n : 0, mean, tail, eligible: false };
  out.eligible = !plan.extrapolated && out.passShare >= limits.minPassShare && tail >= limits.tailFloor;
  if (full) {
    values.sort(); harms.sort();
    Object.assign(out, { p10: quantileOf(values, 0.1), p50: quantileOf(values, 0.5), p90: quantileOf(values, 0.9), harmMean: meanOf(harms), harmP50: quantileOf(harms, 0.5), harmP90: quantileOf(harms, 0.9) });
  }
  return out;
}

/** The primary rule: highest average value among plans that clear every limit. */
export function applyRule(plans, baseValue, limits, opts = {}) {
  const scores = plans.map((p) => scorePlan(p, baseValue, limits, opts));
  const eligible = scores.filter((s) => s.eligible).sort((a, b) => b.mean - a.mean);
  return { scores, pickId: eligible[0]?.id ?? null, eligibleIds: eligible.map((s) => s.id) };
}

export function regretP90(plans) {
  const n = plans[0]?.value.length || 0;
  const best = new Float64Array(n);
  for (let f = 0; f < n; f++) { let b = 0; for (const p of plans) b = Math.max(b, p.value[f]); best[f] = b; } // doing nothing earns 0
  return Object.fromEntries(plans.map((p) => { const r = new Float64Array(n); for (let f = 0; f < n; f++) r[f] = best[f] - p.value[f]; return [p.id, quantileOf(r.sort(), 0.9)]; }));
}

const meanArr = (a) => (a && a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
function challengers(plans, scores, pickId, tol) {
  const by = (id) => scores.find((s) => s.id === id);
  const scope = scores.filter((s) => !plans.find((p) => p.id === s.id).extrapolated);
  const regret = regretP90(plans.filter((p) => !p.extrapolated));
  const top = (metric) => scope.reduce((a, b) => (metric(b) > metric(a) ? b : a));
  const avg = top((s) => s.mean), tail = top((s) => s.tail), pass = top((s) => s.passShare + 1e-12 * s.mean);
  const regretBest = scope.reduce((a, b) => (regret[b.id] < regret[a.id] ? b : a));
  const pick = pickId ? by(pickId) : null, unit = Math.abs(avg.mean) || 1;
  const rules = [
    { id: 'average', label: 'Highest average gain', winnerId: avg.id, value: avg.mean, supports: !!pick && avg.mean - pick.mean <= tol * unit },
    { id: 'tail', label: 'Best worst 10% of futures', winnerId: tail.id, value: tail.tail, supports: !!pick && tail.tail - pick.tail <= tol * unit },
    { id: 'regret', label: 'Lowest regret (90th percentile)', winnerId: regretBest.id, value: regret[regretBest.id], supports: !!pick && regret[pickId] - regret[regretBest.id] <= tol * unit },
    { id: 'pass', label: 'Highest pass rate', winnerId: pass.id, value: pass.passShare, supports: !!pick && pass.passShare - pick.passShare <= 0.01 },
  ];
  // v8: a longer view. The limits judge the first 12 weeks; this rule asks which plan earns most over a full
  // year, counting members lost for good (plans carry `extended`, the year-one gain over the no-change twin).
  const scopePlans = plans.filter((p) => !p.extrapolated && p.extended);
  if (scopePlans.length) {
    const yearOf = Object.fromEntries(scopePlans.map((p) => [p.id, meanArr(p.extended)]));
    const yearBest = scopePlans.reduce((a, b) => (yearOf[b.id] > yearOf[a.id] ? b : a));
    const yu = Math.abs(yearOf[yearBest.id]) || 1;
    rules.push({ id: 'year', label: 'Highest gain over a full year', winnerId: yearBest.id, value: yearOf[yearBest.id], supports: !!pick && yearOf[pickId] != null && yearOf[yearBest.id] - yearOf[pickId] <= tol * yu, pickValue: pick ? yearOf[pickId] ?? null : null });
  }
  return rules.map((r) => ({ ...r, pickValue: r.pickValue !== undefined ? r.pickValue : !pick ? null : r.id === 'average' ? pick.mean : r.id === 'tail' ? pick.tail : r.id === 'regret' ? regret[pickId] : pick.passShare }));
}

function headToHead(plans, a, b) {
  if (!a || !b) return null;
  const A = plans.find((p) => p.id === a), B = plans.find((p) => p.id === b);
  let wins = 0, diff = 0;
  for (let f = 0; f < A.value.length; f++) { const d = A.value[f] - B.value[f]; diff += d; if (d >= 0) wins++; }
  return { againstId: b, winShare: wins / A.value.length, meanDifference: diff / A.value.length };
}

/** How often the same plan wins when the futures are resampled. Same seed, same answer. */
export function pickStability(plans, baseValue, limits, pickId, { bootstrap = 500, seed = 1 } = {}) {
  const n = baseValue.length, rng = makeRng(seed), counts = {}, idx = new Int32Array(n);
  for (let b = 0; b < bootstrap; b++) {
    for (let i = 0; i < n; i++) idx[i] = rng.int(n);
    const id = applyRule(plans, baseValue, limits, { idx, full: false }).pickId ?? 'hold';
    counts[id] = (counts[id] || 0) + 1;
  }
  return { share: pickId ? (counts[pickId] || 0) / bootstrap : (counts.hold || 0) / bootstrap, counts, resamples: bootstrap };
}

/** Harm multipliers to test: fixed in the config, or 'backtest' = the model's own month-1 error (1/(1+e) and 1+e). */
export function harmStressOf(opt, backtest) {
  if (opt.harmStress === 'backtest') {
    const e = backtest && Number.isFinite(backtest.meanRelErrMonth1) ? backtest.meanRelErrMonth1 : 0.5;
    return [Math.round(100 / (1 + e)) / 100, Math.round(100 * (1 + e)) / 100];
  }
  return opt.harmStress || [];
}

function sensitivity(input, limits, pickId, opt) {
  const { plans, baseValue, factors } = input, out = [];
  const holds = (r) => {
    if (!pickId) return !r.pickId;
    if (r.pickId === pickId) return true;
    const pick = r.scores.find((s) => s.id === pickId), chosen = r.scores.find((s) => s.id === r.pickId);
    return !!(pick?.eligible && chosen && chosen.mean - pick.mean <= opt.tieTolerance * Math.abs(chosen.mean));
  };
  for (const m of harmStressOf(opt, input.backtest)) {
    const r = applyRule(plans, baseValue, limits, { harmMult: m, full: false });
    out.push({ label: `Harm ×${m}`, pickId: r.pickId, holds: holds(r), passShare: r.scores.find((s) => s.id === pickId)?.passShare ?? null });
  }
  const sampled = factors?.sampled ?? 0;
  for (let d = 0; d < sampled; d++) {
    for (const side of ['lower', 'upper']) {
      const idx = [];
      factors.X.forEach((x, f) => { if ((x[d] < 0.5) === (side === 'lower')) idx.push(f); });
      if (idx.length < 20) continue;
      const r = applyRule(plans, baseValue, limits, { idx, full: false });
      out.push({ label: `${factors.dims[d].label}: ${side} half`, pickId: r.pickId, holds: holds(r), passShare: r.scores.find((s) => s.id === pickId)?.passShare ?? null });
    }
  }
  return out;
}

/**
 * v8: harsh worlds count. Each stress world re-runs the short list under a deliberately bad assumption.
 * The pick "breaks" in a world if its average gain turns negative or it clears the limits in fewer than
 * stressMinPass of that world's futures. For every broken world the fallback is the best plan that does
 * hold there (or keeping the current price).
 */
export function stressCheck(stress, plans, pickId, limits, opt = {}) {
  if (!stress || !stress.length || !pickId) return null;
  const minPass = opt.stressMinPass ?? 0.5;
  const worlds = stress.map((w) => {
    const plansIn = w.plans.map((p) => ({ ...p, extrapolated: plans.find((q) => q.id === p.id)?.extrapolated }));
    const sc = (id) => { const p = plansIn.find((x) => x.id === id); return p ? scorePlan(p, w.baseValue, limits, { full: false }) : null; };
    const s = sc(pickId);
    const breaks = !s || s.mean < 0 || s.passShare < minPass;
    let fallbackId = null;
    if (breaks) {
      const ok = plansIn.filter((p) => !p.extrapolated).map((p) => sc(p.id)).filter((x) => x && x.mean >= 0 && x.passShare >= minPass).sort((a, b) => b.mean - a.mean);
      fallbackId = ok[0]?.id ?? null;
    }
    return { key: w.key, name: w.name, mean: s?.mean ?? null, passShare: s?.passShare ?? null, breaks, fallbackId };
  });
  return { worlds, broken: worlds.filter((w) => w.breaks).length, total: worlds.length, minPass };
}

/** The smallest harm limit at which a plan would clear the other limits. */
export function harmLimitNeeded(plan, baseValue, limits) {
  const ok = [];
  for (let f = 0; f < plan.value.length; f++) if (plan.value[f] >= (limits.minGainPct / 100) * baseValue[f]) ok.push(plan.harm[f]);
  const need = Math.ceil(limits.minPassShare * plan.value.length);
  if (need === 0) return 0;
  if (ok.length < need) return null;
  return ok.sort((a, b) => a - b)[need - 1];
}

export function gradeConfidence(tests) {
  const failed = tests.filter((t) => !t.pass);
  if (!failed.length) return 'High';
  return failed.length === 1 && failed[0].id !== 'guardrails' ? 'Medium' : 'Low';
}

/** Run the full decision for one set of limits. */
export function decide(input, limits, opt) {
  const { plans, baseValue, backtest } = input;
  const rule = applyRule(plans, baseValue, limits);
  const { pickId, scores, eligibleIds } = rule;
  const pick = scores.find((s) => s.id === pickId) || null;
  const runnerUpId = eligibleIds[1] ?? [...scores].filter((s) => s.id !== pickId && !plans.find((p) => p.id === s.id).extrapolated).sort((a, b) => b.mean - a.mean)[0]?.id ?? null;
  const rules = challengers(plans, scores, pickId, opt.tieTolerance);
  const agreement = rules.filter((r) => r.supports).length;
  const stability = pickStability(plans, baseValue, limits, pickId, opt);
  const sens = sensitivity(input, limits, pickId, opt);
  const held = sens.filter((s) => s.holds).length;
  const hasBacktest = backtest && Number.isFinite(backtest.coverage);
  const stressRes = stressCheck(input.stress, plans, pickId, limits, opt);
  const tests = [
    { id: 'guardrails', label: 'Clears the limits', pass: !!pick, detail: pick ? `${(pick.passShare * 100).toFixed(1)}% of simulated futures` : 'No plan clears every limit' },
    { id: 'stability', label: 'Same pick when futures are resampled', pass: !!pick && stability.share >= opt.stabilityMin, detail: `${(stability.share * 100).toFixed(0)}% of ${stability.resamples} resamples` },
    { id: 'rules', label: 'Other decision rules agree', pass: !!pick && agreement >= opt.ruleAgreementMin, detail: `${agreement} of ${rules.length} rules` },
    { id: 'sensitivity', label: 'Survives harm error and narrower ranges', pass: !!pick && held === sens.length, detail: `${held} of ${sens.length} checks` },
    { id: 'backtest', label: 'Held-out backtest is calibrated', pass: !!hasBacktest && backtest.coverage >= opt.backtestMinCoverage, detail: hasBacktest ? `${Math.round(backtest.coverage * backtest.nPoints)} of ${backtest.nPoints} real points inside the stated range` : 'No backtest available' },
  ];
  if (stressRes) tests.push({ id: 'stress', label: 'Holds up in harsh worlds', pass: stressRes.broken === 0, detail: stressRes.broken ? `breaks in ${stressRes.broken} of ${stressRes.total}: ${stressRes.worlds.filter((w) => w.breaks).map((w) => w.name).join('; ')}` : `${stressRes.total} of ${stressRes.total} worlds hold` });
  const grade = pick ? gradeConfidence(tests) : 'Low';
  // v8 ladder: High → roll out; Medium → stage (one billing cohort first); Low → pilot (small test first); none → hold
  const action = !pick ? 'hold' : grade === 'High' ? 'roll_out' : grade === 'Medium' ? 'stage' : 'pilot';
  return {
    limits, pickId, runnerUpId, eligibleIds, scores, rules, agreement, headToHead: headToHead(plans, pickId, runnerUpId), stability, sensitivity: sens, tests, grade, action, stress: stressRes,
    harmLimitNeeded: Object.fromEntries(plans.map((p) => [p.id, harmLimitNeeded(p, baseValue, limits)])),
  };
}

export function dotQuantiles(values, dots = 50) {
  const v = sortedCopy(values);
  return Array.from({ length: dots }, (_, i) => quantileOf(v, (i + 0.5) / dots));
}

export function rivalMatrix(plan, baseValue, limits, codes, labels) {
  return labels.map((label, c) => {
    const idx = []; codes.forEach((x, f) => { if (x === c) idx.push(f); });
    if (!idx.length) return { label, n: 0, passShare: null, median: null };
    const s = scorePlan(plan, baseValue, limits, { idx });
    return { label, n: idx.length, passShare: s.passShare, median: s.p50 };
  });
}

/**
 * How the rival reacts to the pick, path by path, and how the pick's plain version (same price, no extras,
 * `plan.plainId`) does on the same paths. The rival reacts inside each future, so each plan has its own mix of
 * paths. Paths seen in fewer than minFutures futures are too thin to judge. Shares of futures, not real odds.
 */
export function rivalReaction(plans, baseValue, limits, pickId, paths) {
  const pick = plans.find((p) => p.id === pickId);
  if (!pick?.rival?.length || !paths?.length) return null;
  const plain = pick.plainId && pick.plainId !== pickId ? plans.find((p) => p.id === pick.plainId && p.rival?.length) : null;
  const mine = rivalMatrix(pick, baseValue, limits, pick.rival, paths);
  const theirs = plain ? rivalMatrix(plain, baseValue, limits, plain.rival, paths) : null;
  const futures = pick.rival.length;
  return { pickId, plainId: plain?.id ?? null, futures, minFutures: Math.max(5, Math.ceil(0.02 * futures)), rows: mine.map((m, c) => ({ ...m, plain: theirs ? theirs[c] : null })) };
}

/** Share of predefined scenario cells that received enough futures. */
export function scenarioCoverage(cellOfFuture, allCells, minFutures) {
  const counts = {}; for (const c of cellOfFuture) counts[c] = (counts[c] || 0) + 1;
  const covered = allCells.filter((c) => (counts[c] || 0) >= minFutures).length;
  return { covered, total: allCells.length, share: allCells.length ? covered / allCells.length : 0, minFutures };
}

/** Keep the narrowest few restrictions of a PRIM box and re-measure it honestly. */
export function compactBox(X, bad, box, maxFactors = 3) {
  if (!box) return null;
  const restricted = [...box.restricted].sort((a, b) => (a.hi - a.lo) - (b.hi - b.lo)).slice(0, maxFactors);
  let inside = 0, hits = 0, total = 0;
  for (let i = 0; i < X.length; i++) {
    if (bad[i]) total++;
    if (restricted.every((r) => X[i][r.j] >= r.lo && X[i][r.j] <= r.hi)) { inside++; if (bad[i]) hits++; }
  }
  return { restricted, support: inside / X.length, density: inside ? hits / inside : 0, coverage: total ? hits / total : 0, baseRate: total / X.length };
}

/** How often each factor reappears when the discovery is repeated on resampled futures. */
export function factorStability(X, bad, discover, { resamples = 100, seed = 1, maxFactors = 3 } = {}) {
  const rng = makeRng(seed), n = X.length, counts = new Array(X[0]?.length || 0).fill(0);
  let valid = 0;
  for (let b = 0; b < resamples; b++) {
    const xs = new Array(n), ys = new Array(n);
    for (let i = 0; i < n; i++) { const k = rng.int(n); xs[i] = X[k]; ys[i] = bad[k]; }
    const box = compactBox(xs, ys, discover(xs, ys), maxFactors);
    if (!box) continue;
    valid++; for (const r of box.restricted) counts[r.j]++;
  }
  return counts.map((c) => (valid ? c / valid : 0));
}

/** Best early signal by Youden's J, trying both directions. */
export function bestSignal(candidates, bad) {
  const P = bad.filter(Boolean).length, N = bad.length - P;
  if (!P || !N) return null;
  let best = null;
  for (const c of candidates) for (const dir of [1, -1]) {
    const pts = c.values.map((v, i) => [dir * v, bad[i]]).sort((a, b) => a[0] - b[0]);
    let tp = P, fp = N;
    for (const [v, isBad] of pts) {
      const j = tp / P - fp / N;
      if (!best || j > best.j) best = { key: c.key, label: c.label, unit: c.unit, dir, threshold: dir * v, detection: tp / P, falseAlarm: fp / N, j };
      if (isBad) tp--; else fp--;
    }
  }
  return best;
}

/**
 * v8: turn the verdict into steps someone can run. Uses the early-warning signal as a kill switch and the
 * stress fallbacks as the plan B. Shares of futures are simulation results, not real-world odds.
 */
export function rolloutPlan(rec, signal, planName = (id) => id) {
  const cohort = { roll_out: 1, stage: 0.1, pilot: 0.02, hold: 0 }[rec.action] ?? 0;
  const steps = [];
  if (rec.action === 'hold') steps.push('Keep the current price. No plan clears every limit; redesign the plan or the retention package and re-run.');
  else {
    steps.push(cohort >= 1 ? `Launch ${planName(rec.pickId)} to everyone.` : `Launch ${planName(rec.pickId)} to ${Math.round(cohort * 100)}% of members first (one billing cohort${rec.action === 'pilot' ? ' or one region' : ''}).`);
    if (signal && signal.usable) steps.push(`Kill switch: if ${signal.label} ${signal.dir > 0 ? 'rises above' : 'falls below'} ${signal.unit === 'pct' ? (signal.threshold * 100).toFixed(2) + '%' : signal.threshold.toFixed(2)}, stop the rollout (in the simulations this flags ${Math.round(signal.detection * 100)}% of bad futures, with ${Math.round(signal.falseAlarm * 100)}% false alarms).`);
    else steps.push('No early signal is reliable enough for an automatic kill switch; review the first full month of churn before expanding.');
    if (cohort < 1) steps.push(signal && signal.usable ? 'Expand to everyone only if the kill switch has not fired by the end of month 1.' : 'Expand to everyone only if the month-1 review shows cancellations, downgrades and switching within the simulated range.');
    for (const w of rec.stress?.worlds?.filter((x) => x.breaks) || []) steps.push(`If it looks like "${w.name}": switch to ${w.fallbackId ? planName(w.fallbackId) : 'keeping the current price'}.`);
  }
  return { cohort, steps };
}

/**
 * Plain-language account of a decision run: what was simulated, what it found, the main risks, and what
 * decision-makers should and should not do. Built only from the run's own numbers, so the words always match
 * the data. Shares of futures are simulation results, not real-world odds.
 */
export function decisionNarrative(ctx) {
  const { rec, run = {}, plans = [], baseValue = [], factors = null, signal = null, backtest = null, breaks = null, retention = null, rollout = null, config = null } = ctx;
  const labels = { value: 'Net gain', harm: 'Extra members lost', horizon: '12 weeks', rival: 'the rival', ...(ctx.labels || {}) };
  const money = (v) => `${v < 0 ? '-' : ''}$${Math.abs(v / 1e6).toFixed(1)}M`;
  const share = (v, d = 0) => `${(v * 100).toFixed(d)}%`;
  const proper = [labels.rival, ...(ctx.properNouns || [])].filter(Boolean);
  const lower = (t) => (proper.some((w) => t.startsWith(w)) ? t : t.charAt(0).toLowerCase() + t.slice(1));
  const why = { stability: 'the pick changes when the futures are resampled', rules: 'other decision rules prefer a different plan', sensitivity: 'it does not hold if real losses are higher than simulated', backtest: 'the backtest against real price changes is not well calibrated', stress: 'it breaks in at least one harsh stress world' };
  const nameOf = (id) => plans.find((p) => p.id === id)?.name || id;
  const words = { roll_out: 'Roll out', stage: 'Stage it', pilot: 'Pilot first', hold: 'Hold' };
  const pick = rec.scores.find((s) => s.id === rec.pickId) || null;
  const n = baseValue.length || run.futures || 0;
  const failing = rec.tests.filter((t) => !t.pass);
  const time = run.totalSeconds ? (run.totalSeconds < 120 ? `${Math.round(run.totalSeconds)} seconds` : `about ${Math.round(run.totalSeconds / 60)} minutes`) : null;

  const headline = `${words[rec.action] || rec.action}${pick ? `: ${nameOf(rec.pickId)}` : ''} · ${rec.grade} confidence`;
  const summary = !pick
    ? 'No plan cleared every limit in enough simulated futures. Keep the current price, then redesign the plan or the retention package and run the analysis again.'
    : rec.action === 'roll_out'
      ? `The plan cleared every limit in ${share(pick.passShare, 1)} of simulated futures and passed every confidence test, so a full rollout is supported.`
      : `The plan cleared every limit in ${share(pick.passShare, 1)} of simulated futures, but ${failing.length} of ${rec.tests.length} confidence tests failed. ${rec.action === 'pilot' ? 'Test it on a small group before any wider rollout.' : 'Roll it out to one billing cohort first, then decide on the rest.'}`;

  const simulated = [];
  if (run.strategiesSearched) simulated.push(`Screened ${run.strategiesSearched.toLocaleString()} strategies on ${run.searchFutures} simulated futures each, then re-tested the best ${run.shortList} on ${run.futures.toLocaleString()} fresh futures with ${run.households.toLocaleString()} simulated households over ${labels.horizon}.`);
  const dims = (factors?.dims || []).slice(0, factors?.sampled ?? 0).map((d) => lower(d.label));
  simulated.push(`Each future draws different uncertain conditions${dims.length ? `, such as ${dims.slice(0, 4).join(', ')}` : ''}. Every plan is compared with a no-change version of the same future, so the difference is caused by the plan.`);
  const extras = [rec.stress ? `${rec.stress.total} harsh stress worlds` : null, retention ? `${retention.futures} paired futures for each retention action` : null].filter(Boolean);
  if (extras.length || run.simulations) simulated.push(`${extras.length ? `It also ran ${extras.join(' and ')}. ` : ''}${run.simulations ? `In total, ${run.simulations.toLocaleString()} simulations${time ? ` took ${time}` : ''}.` : ''}`.trim());

  const results = [];
  if (pick) {
    results.push(`${labels.value}: median ${money(pick.p50)}, with most futures between ${money(pick.p10)} and ${money(pick.p90)}.`);
    results.push(`${labels.harm}: median ${pick.harmP50.toFixed(2)}%, and ${pick.harmP90.toFixed(2)}% in the hardest 10% of futures.`);
    results.push(`Cleared every limit in ${Math.round(pick.passShare * n).toLocaleString()} of ${n.toLocaleString()} simulated futures.`);
    results.push(`${rec.agreement} of ${rec.rules.length} decision rules chose this plan${rec.stability ? `, and resampling the futures gave the same pick ${share(rec.stability.share)} of the time` : ''}.`);
    if (rec.headToHead) results.push(`Against the runner-up, ${nameOf(rec.headToHead.againstId)}, it earned at least as much in ${share(rec.headToHead.winShare)} of futures, by ${money(rec.headToHead.meanDifference)} on average.`);
  }

  const risks = [];
  for (const s of (rec.sensitivity || []).filter((x) => !x.holds)) {
    if (s.label.startsWith('Harm ×')) risks.push(`If real losses are ${s.label.slice(6)} times the simulated level (the backtest's own month-1 error), the plan clears the limits in only ${share(s.passShare ?? 0)} of futures.`);
    else risks.push(`The pick changes when only this part of the range is used: ${lower(s.label)}.`);
  }
  for (const w of rec.stress?.worlds?.filter((x) => x.breaks) || []) risks.push(`In the "${w.name}" stress world, the plan ${w.mean < 0 ? `loses ${money(-w.mean)} on average` : `averages ${money(w.mean)}`} and clears the limits in ${share(w.passShare ?? 0)} of futures.`);
  if (backtest && Number.isFinite(backtest.coverage)) risks.push(`In held-out backtests, ${Math.round(backtest.coverage * backtest.nPoints)} of ${backtest.nPoints} real data points fell inside the stated range${Number.isFinite(backtest.meanAbsErrMonth1Pts) ? `, and the month-1 churn error averaged ${backtest.meanAbsErrMonth1Pts.toFixed(2)} points` : ''}.`);
  if (breaks?.box && breaks.lines?.length && breaks.box.baseRate && breaks.box.density / breaks.box.baseRate >= 1.5) risks.push(`${breaks.target === 'failures' ? 'Failures' : 'The weakest futures'} cluster when ${breaks.lines.map(lower).join(' and ')} (${share(breaks.box.density)} of those futures, against ${share(breaks.box.baseRate)} overall).`);
  if (signal && !signal.usable) risks.push(`No early signal is reliable. The best one, ${signal.label}, catches ${share(signal.detection)} of weak futures with ${share(signal.falseAlarm)} false alarms.`);

  // How the rival is likely to react: its most common move, how the pick does then, and the plain version.
  const rival = [];
  const rx = pick && ctx.rivalPaths ? rivalReaction(plans, baseValue, rec.limits, rec.pickId, ctx.rivalPaths) : null;
  if (rx) {
    const R = labels.rival, move = (r) => lower(r.label), ofAll = (r) => share(r.n / rx.futures);
    const solid = rx.rows.filter((r) => r.n >= rx.minFutures).sort((a, b) => b.n - a.n);
    const thin = rx.rows.filter((r) => r.n > 0 && r.n < rx.minFutures);
    const top = solid[0];
    if (top) {
      rival.push(`In the simulations, ${R} most often ${move(top)} (${ofAll(top)} of futures)${solid[1] ? `, then ${move(solid[1])} (${ofAll(solid[1])})` : ''}.`);
      const meets = top.passShare >= rec.limits.minPassShare;
      rival.push(`When it does, the pick ${meets ? 'still clears' : 'clears'} every limit in ${meets ? '' : 'only '}${share(top.passShare)} of those futures${meets ? '' : ` (the limits ask for ${share(rec.limits.minPassShare)})`}, with a median gain of ${money(top.median)}.`);
      const alt = top.plain;
      if (alt && alt.n >= rx.minFutures) {
        const gap = top.passShare - alt.passShare, altName = nameOf(rx.plainId), where = `of the futures where ${R} ${move(top)} against it`;
        rival.push(gap >= 0.1 ? `Without the extras, ${altName} clears the limits in only ${share(alt.passShare)} ${where}, so the rest of the pick's package is what keeps it inside the limits.`
          : gap <= -0.1 ? `On its own, ${altName} clears the limits in ${share(alt.passShare)} ${where}, more than the pick, so the extras do not help against this move.`
            : `On its own, ${altName} clears the limits in ${share(alt.passShare)} ${where}, so the extras make little difference against this move.`);
      }
      const weak = [...solid].sort((a, b) => a.passShare - b.passShare)[0];
      if (weak !== top && weak.passShare < top.passShare - 0.01) rival.push(`The pick's weakest case is when ${R} ${move(weak)} (${ofAll(weak)} of futures): it clears the limits in ${share(weak.passShare)} of them.`);
    }
    if (thin.length) rival.push(`${R} ${thin.map(move).join(' or ')} in only ${thin.reduce((a, r) => a + r.n, 0)} of ${rx.futures.toLocaleString()} futures, too few to judge how the pick does then.`);
    if (ctx.rivalNote) rival.push(ctx.rivalNote);
  }

  const doList = [], dontList = [];
  if (rollout?.steps?.length) doList.push(...rollout.steps);
  if (pick && rec.action !== 'roll_out') doList.push('Keep a comparison group on the current price, so the test measures the real effect of the change.');
  if (pick && rec.action !== 'roll_out') doList.push(`In the month-1 review, compare cancellations, downgrades and switches to ${labels.rival} in the test group with the comparison group.`);
  const segs = retention?.segments || [];
  if (segs.length) {
    const best = segs.map((g) => g.actions?.[0]).filter((a) => a && a.netValuePerHousehold > 0);
    const counts = {}; for (const a of best) counts[a.label] = (counts[a.label] || 0) + 1;
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    const exposed = [...segs].sort((a, b) => (b.shareOfPushedOut || 0) - (a.shareOfPushedOut || 0))[0];
    if (top) doList.push(`Use "${top[0]}": it adds the most net value in ${top[1]} of ${segs.length} customer groups. The most exposed group is ${lower(exposed.name)}, with ${share(exposed.shareOfPushedOut || 0)} of the members the plan pushes out.`);
    const losing = (segs[0].actions || []).filter((a) => segs.every((g) => (g.actions.find((x) => x.id === a.id)?.netValueTotal ?? 1) <= 0));
    for (const a of losing) dontList.push(`Don't rely on "${a.label}" to keep members: in the simulation it costs more than it saves in every customer group.`);
  }
  if (config && config.status !== 'APPROVED') doList.push(`Approve the limits before acting: at least ${config.limits.min_gain_pct}% revenue gain, at most ${config.limits.max_harm_pct}% extra members lost, in ${share(config.limits.min_pass_share)} of futures. They are still drafts.`);
  if (pick && rec.action !== 'roll_out') dontList.unshift(`Don't roll out to everyone yet. Confidence is ${rec.grade} because ${failing.map((t) => why[t.id] || lower(t.label)).join(', and ')}.`);
  if (pick) dontList.push(`Don't present "${share(pick.passShare)}" as a real chance of success. It is a share of simulated futures.`);
  if (ctx.testedRange) dontList.push(`Don't go beyond ${ctx.testedRange}. Larger increases were not checked against real price changes.`);
  if (signal && !signal.usable) dontList.push(`Don't use ${signal.label} as an automatic stop signal. It is too weak to trigger action on its own.`);
  dontList.push('Don\'t treat persona quotes or AI-written explanations as evidence of how many people will leave. They explain reasons, not size.');
  dontList.push(`Don't quote full-year figures as simulated. Only ${labels.horizon} were simulated, and later months are extrapolated.`);
  dontList.push('Don\'t change the limits after seeing results without recording who changed them and why.');

  return { headline, summary, simulated, results, risks, rival, do: doList, dont: dontList, caveat: 'These results describe simulated futures. They are not probabilities of real outcomes.' };
}
