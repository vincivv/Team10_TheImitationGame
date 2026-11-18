// Decision layer: strategy search over levers (common random numbers) + PRIM breakpoints.
import { runFutures, stats } from './futures.js';

export function grid(space) {
  // space: { leverKey: [values...] } -> array of lever objects (cartesian product)
  let out = [{}];
  for (const [k, vals] of Object.entries(space)) {
    const next = [];
    for (const o of out) for (const v of vals) next.push({ ...o, [k]: v });
    out = next;
  }
  return out;
}

/** Evaluate every strategy on the same futures and rank by the pack's objective. */
export function searchStrategies(pack, world, strategies, opts = {}, onProgress = null) {
  const results = [];
  strategies.forEach((levers, s) => {
    const fut = runFutures(pack, world, levers, opts);
    const obj = fut.summaries.map((x) => pack.objective(x));
    const o = stats(obj);
    const row = { levers, objective: o, score: o.mean - (pack.riskAversion || 0) * (o.mean - o.p10), metrics: {} };
    for (const k of pack.summaryMetrics) row.metrics[k] = stats(fut.summaries.map((x) => x[k]));
    results.push(row);
    onProgress?.(s + 1, strategies.length);
  });
  results.sort((a, b) => b.score - a.score);
  return results;
}

/**
 * PRIM (Friedman & Fisher 1999): peel the box of futures where `bad` is true.
 * X: array of [0,1]^d samples, bad: boolean array. Returns the box with the best
 * density/coverage trade-off and the dimensions it restricts.
 */
export function prim(X, bad, { alpha = 0.06, minSupport = 0.08 } = {}) {
  const d = X[0].length, N = X.length;
  const totalBad = bad.filter(Boolean).length;
  if (!totalBad) return null;
  let inBox = X.map(() => true);
  const box = Array.from({ length: d }, () => [0, 1]);
  const traj = [];
  const measure = () => {
    let m = 0, b = 0;
    for (let i = 0; i < N; i++) if (inBox[i]) { m++; if (bad[i]) b++; }
    return { support: m / N, density: m ? b / m : 0, coverage: b / totalBad };
  };
  traj.push({ box: box.map((r) => [...r]), ...measure() });
  while (true) {
    const cur = measure();
    if (cur.support <= minSupport) break;
    let best = null;
    for (let j = 0; j < d; j++) {
      const vals = X.filter((_, i) => inBox[i]).map((x) => x[j]).sort((a, b) => a - b);
      const qLo = vals[Math.floor(alpha * (vals.length - 1))];
      const qHi = vals[Math.ceil((1 - alpha) * (vals.length - 1))];
      for (const [side, cut] of [['lo', qLo], ['hi', qHi]]) {
        let m = 0, b = 0;
        for (let i = 0; i < N; i++) {
          if (!inBox[i]) continue;
          const v = X[i][j];
          if (side === 'lo' ? v < cut : v > cut) continue;
          m++; if (bad[i]) b++;
        }
        if (m / N < minSupport || m === 0) continue;
        const dens = b / m;
        if (!best || dens > best.dens) best = { j, side, cut, dens };
      }
    }
    if (!best || best.dens <= cur.density + 1e-9) break;
    for (let i = 0; i < N; i++) {
      if (!inBox[i]) continue;
      const v = X[i][best.j];
      if (best.side === 'lo' ? v < best.cut : v > best.cut) inBox[i] = false;
    }
    if (best.side === 'lo') box[best.j][0] = best.cut; else box[best.j][1] = best.cut;
    traj.push({ box: box.map((r) => [...r]), ...measure() });
  }
  // Pick the box maximizing density * sqrt(coverage) with coverage >= 0.4 if possible.
  const cands = traj.filter((b) => b.coverage >= 0.4);
  const pool = cands.length ? cands : traj;
  const chosen = pool.reduce((a, b) => (b.density * Math.sqrt(b.coverage) > a.density * Math.sqrt(a.coverage) ? b : a));
  const restricted = chosen.box.map((r, j) => ({ j, lo: r[0], hi: r[1] })).filter((r) => r.lo > 0.001 || r.hi < 0.999);
  return { ...chosen, restricted, baseRate: totalBad / N };
}
