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

// Regression adjustment (Beaumont, Zhang & Balding 2002). Rejection keeps draws that came CLOSE to the
// observed statistics; this corrects each kept draw for how far its statistics still missed, using a
// weighted local-linear fit of parameters on statistics. No extra simulations; lets ABC keep more draws
// (10% instead of 5%) without blurring the posterior. Parameters are fitted on a logit scale inside
// their prior bounds, so adjusted values never leave the prior.
//   accepted: [{ theta, stats, dist }]   targets: [{ key, value, scale }]   prior: [{ key, lo, hi }]
export function regressionAdjust(accepted, targets, prior) {
  const n = accepted.length, k = targets.length;
  if (n < k + 3) return accepted.map((a) => ({ ...a, thetaRaw: a.theta }));
  const dmax = Math.max(...accepted.map((a) => a.dist)) || 1;
  const w = accepted.map((a) => Math.max(1e-6, 1 - (a.dist / dmax) ** 2)); // Epanechnikov kernel
  const X = accepted.map((a) => [1, ...targets.map((t) => (a.stats[t.key] - t.value) / t.scale)]);
  // normal equations (X'WX) b = X'W z, shared left side for every parameter
  const m = k + 1, A = Array.from({ length: m }, () => new Float64Array(m));
  for (let i = 0; i < n; i++) for (let r = 0; r < m; r++) for (let c = 0; c < m; c++) A[r][c] += w[i] * X[i][r] * X[i][c];
  for (let r = 0; r < m; r++) A[r][r] += 1e-8;
  const solve = (b) => { // Gaussian elimination with partial pivoting on a copy
    const M = A.map((row, r) => [...row, b[r]]);
    for (let c = 0; c < m; c++) {
      let p = c; for (let r = c + 1; r < m; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = c + 1; r < m; r++) { const f = M[r][c] / M[c][c]; for (let j = c; j <= m; j++) M[r][j] -= f * M[c][j]; }
    }
    const x = new Float64Array(m);
    for (let r = m - 1; r >= 0; r--) { let s = M[r][m]; for (let j = r + 1; j < m; j++) s -= M[r][j] * x[j]; x[r] = s / M[r][r]; }
    return x;
  };
  const eps = 1e-4;
  const toZ = (v, p) => { const q = Math.min(1 - eps, Math.max(eps, (v - p.lo) / (p.hi - p.lo))); return Math.log(q / (1 - q)); };
  const fromZ = (z, p) => p.lo + (p.hi - p.lo) / (1 + Math.exp(-z));
  const out = accepted.map((a) => ({ ...a, thetaRaw: a.theta, theta: { ...a.theta } }));
  for (const p of prior) {
    const z = accepted.map((a) => toZ(a.theta[p.key], p));
    const b = new Float64Array(m);
    for (let i = 0; i < n; i++) for (let r = 0; r < m; r++) b[r] += w[i] * X[i][r] * z[i];
    const beta = solve(b);
    for (let i = 0; i < n; i++) {
      let adj = z[i]; for (let j = 1; j < m; j++) adj -= beta[j] * X[i][j];
      out[i].theta[p.key] = fromZ(adj, p);
    }
  }
  return out;
}
