// Many futures: Latin-hypercube samples over the pack's uncertain inputs.
import { makeRng, mix } from './rng.js';
import { simulate } from './core.js';
import { envKeys } from './environment.js';

export function lhs(nSamples, dims, rng) {
  const out = Array.from({ length: nSamples }, () => new Float64Array(dims));
  for (let d = 0; d < dims; d++) {
    const perm = Array.from({ length: nSamples }, (_, i) => i);
    for (let i = nSamples - 1; i > 0; i--) { const j = rng.int(i + 1); [perm[i], perm[j]] = [perm[j], perm[i]]; }
    for (let i = 0; i < nSamples; i++) out[i][d] = (perm[i] + rng()) / nSamples;
  }
  return out;
}

export function mapSample(uncertainties, u) {
  const p = {};
  uncertainties.forEach((un, d) => {
    if (un.choices) p[un.key] = un.choices[Math.min(un.choices.length - 1, Math.floor(u[d] * un.choices.length))];
    else p[un.key] = un.lo + (un.hi - un.lo) * u[d];
  });
  return p;
}

export function quantile(sorted, q) {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** Run nFutures futures for one strategy. Same seed => same futures for every strategy (CRN). */
export function runFutures(pack, world, levers, { nFutures = 40, seed = 7, weeks, baseParams = {}, posterior = null, overrides = {}, keepRuns = false, onProgress = null } = {}) {
  const U = pack.uncertainties;
  const X = lhs(nFutures, U.length, makeRng(mix(seed, 404)));
  const runs = [];
  for (let f = 0; f < nFutures; f++) {
    const params = { ...baseParams, ...(posterior ? posterior[f % posterior.length] : {}), ...mapSample(U, X[f]), ...overrides };
    const r = simulate(pack, world, { levers, params, seed: mix(seed, f), weeks });
    runs.push({ params, series: r.series, summary: r.summary, actorLog: r.actorLog, events: r.events, seed: mix(seed, f) });
    onProgress?.(f + 1, nFutures);
  }
  const keys = [...new Set([...pack.fanMetrics, ...envKeys(pack)])];
  const T = runs[0].series.length;
  const fans = {};
  for (const k of keys) {
    fans[k] = { p10: [], p50: [], p90: [] };
    for (let t = 0; t < T; t++) {
      const v = runs.map((r) => r.series[t][k]).sort((a, b) => a - b);
      fans[k].p10.push(quantile(v, 0.1)); fans[k].p50.push(quantile(v, 0.5)); fans[k].p90.push(quantile(v, 0.9));
    }
  }
  const summaries = runs.map((r) => r.summary);
  return { X, U, fans, summaries, runs: keepRuns ? runs : undefined, params: runs.map((r) => r.params) };
}

export function stats(values) {
  const v = [...values].sort((a, b) => a - b);
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  return { mean, p10: quantile(v, 0.1), p50: quantile(v, 0.5), p90: quantile(v, 0.9) };
}

// Blend with a naive forecast (v8). An engine that gets direction right but overshoots size can be
// pulled toward a simple baseline ("no change", or the average of past cases). The weight on the
// engine is learned only from OTHER held-out cases (nested leave-one-out), so the blended forecast for
// a case never sees that case's answer. cases: [{ group, pred, naive, real }]; returns the weight w in
// [0, 1] that minimizes mean absolute error of naive + w·(pred − naive) on the given cases.
export function blendWeight(cases, grid = 20) {
  let best = 1, bestErr = Infinity;
  for (let k = 0; k <= grid; k++) {
    const w = k / grid;
    let e = 0; for (const c of cases) e += Math.abs(c.naive + w * (c.pred - c.naive) - c.real);
    if (e < bestErr - 1e-12) { bestErr = e; best = w; }
  }
  return best;
}

/** Nested leave-one-group-out blend: each group's weight is fitted on the other groups only. */
export function nestedBlend(cases) {
  const groups = [...new Set(cases.map((c) => c.group))];
  return groups.map((g) => {
    const w = blendWeight(cases.filter((c) => c.group !== g));
    const mine = cases.filter((c) => c.group === g);
    const mae = (f) => mine.reduce((a, c) => a + Math.abs(f(c) - c.real), 0) / mine.length;
    return { group: g, weight: w, maeEngine: mae((c) => c.pred), maeNaive: mae((c) => c.naive), maeBlend: mae((c) => c.naive + w * (c.pred - c.naive)) };
  });
}
