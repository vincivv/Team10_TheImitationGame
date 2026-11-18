// Rejection ABC: draw parameters from the prior, simulate, keep the draws closest to history.
import { makeRng, mix } from './rng.js';

export function rejectionABC({ prior, simulateStats, targets, nDraws = 600, acceptFrac = 0.05, seed = 11, onProgress }) {
  const rng = makeRng(mix(seed, 505));
  const draws = [];
  for (let d = 0; d < nDraws; d++) {
    const theta = {};
    for (const p of prior) theta[p.key] = p.lo + (p.hi - p.lo) * rng();
    const st = simulateStats(theta, d);
    let dist = 0;
    for (const t of targets) dist += ((st[t.key] - t.value) / t.scale) ** 2;
    draws.push({ theta, stats: st, dist: Math.sqrt(dist) });
    onProgress?.(d + 1, nDraws);
  }
  draws.sort((a, b) => a.dist - b.dist);
  const keep = draws.slice(0, Math.max(5, Math.round(nDraws * acceptFrac)));
  const mean = {};
  for (const p of prior) mean[p.key] = keep.reduce((s, k) => s + k.theta[p.key], 0) / keep.length;
  return { accepted: keep, best: draws[0], mean, allDists: draws.map((d) => d.dist) };
}
