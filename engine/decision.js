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
  return { bootstrap: k.bootstrap, stabilityMin: k.stability_min, ruleAgreementMin: k.rule_agreement_min, tieTolerance: k.tie_tolerance, harmStress: k.harm_stress, backtestMinCoverage: k.backtest_min_coverage, seed: k.seed, ...overrides };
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

function challengers(plans, scores, pickId, tol) {
  const by = (id) => scores.find((s) => s.id === id);
  const scope = scores.filter((s) => !plans.find((p) => p.id === s.id).extrapolated);
  const regret = regretP90(plans.filter((p) => !p.extrapolated));
  const top = (metric) => scope.reduce((a, b) => (metric(b) > metric(a) ? b : a));
  const avg = top((s) => s.mean), tail = top((s) => s.tail), pass = top((s) => s.passShare + 1e-12 * s.mean);
  const regretBest = scope.reduce((a, b) => (regret[b.id] < regret[a.id] ? b : a));
  const pick = pickId ? by(pickId) : null, unit = Math.abs(avg.mean) || 1;
  return [
    { id: 'average', label: 'Highest average gain', winnerId: avg.id, value: avg.mean, supports: !!pick && avg.mean - pick.mean <= tol * unit },
    { id: 'tail', label: 'Best worst 10% of futures', winnerId: tail.id, value: tail.tail, supports: !!pick && tail.tail - pick.tail <= tol * unit },
    { id: 'regret', label: 'Lowest regret (90th percentile)', winnerId: regretBest.id, value: regret[regretBest.id], supports: !!pick && regret[pickId] - regret[regretBest.id] <= tol * unit },
    { id: 'pass', label: 'Highest pass rate', winnerId: pass.id, value: pass.passShare, supports: !!pick && pass.passShare - pick.passShare <= 0.01 },
  ].map((r) => ({ ...r, pickValue: !pick ? null : r.id === 'average' ? pick.mean : r.id === 'tail' ? pick.tail : r.id === 'regret' ? regret[pickId] : pick.passShare }));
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

function sensitivity(input, limits, pickId, opt) {
  const { plans, baseValue, factors } = input, out = [];
  const holds = (r) => {
    if (!pickId) return !r.pickId;
    if (r.pickId === pickId) return true;
    const pick = r.scores.find((s) => s.id === pickId), chosen = r.scores.find((s) => s.id === r.pickId);
    return !!(pick?.eligible && chosen && chosen.mean - pick.mean <= opt.tieTolerance * Math.abs(chosen.mean));
  };
  for (const m of opt.harmStress || []) {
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
  const tests = [
    { id: 'guardrails', label: 'Clears the limits', pass: !!pick, detail: pick ? `${(pick.passShare * 100).toFixed(1)}% of simulated futures` : 'No plan clears every limit' },
    { id: 'stability', label: 'Same pick when futures are resampled', pass: !!pick && stability.share >= opt.stabilityMin, detail: `${(stability.share * 100).toFixed(0)}% of ${stability.resamples} resamples` },
    { id: 'rules', label: 'Other decision rules agree', pass: !!pick && agreement >= opt.ruleAgreementMin, detail: `${agreement} of ${rules.length} rules` },
    { id: 'sensitivity', label: 'Survives harm error and narrower ranges', pass: !!pick && held === sens.length, detail: `${held} of ${sens.length} checks` },
    { id: 'backtest', label: 'Held-out backtest is calibrated', pass: !!hasBacktest && backtest.coverage >= opt.backtestMinCoverage, detail: hasBacktest ? `${Math.round(backtest.coverage * backtest.nPoints)} of ${backtest.nPoints} real points inside the stated range` : 'No backtest available' },
  ];
  const grade = pick ? gradeConfidence(tests) : 'Low';
  const action = !pick ? 'hold' : grade === 'High' ? 'roll_out' : 'stage';
  return {
    limits, pickId, runnerUpId, eligibleIds, scores, rules, agreement, headToHead: headToHead(plans, pickId, runnerUpId), stability, sensitivity: sens, tests, grade, action,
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
