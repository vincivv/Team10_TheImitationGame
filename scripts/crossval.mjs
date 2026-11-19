// Leave-one-out cross-validation on the three real Netflix US hikes.
// For each hike: fit the 7 behaviour parameters (twin-paired rejection-ABC) on the OTHER two,
// then predict the held-out hike. Reports accuracy (error vs Antenna) and precision (band width,
// and pure simulation noise from re-running the same parameters on different seeds).
// Usage: node scripts/crossval.mjs [draws=3000] [n=20000]
import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { world, writeJSON, readJSON } from './lib.mjs';
import { simulate } from '../engine/core.js';
import { makeRng, mix } from '../engine/rng.js';
import { quantile } from '../engine/futures.js';
import { regressionAdjust } from '../engine/abc.js';
import { streaming, NETFLIX_MARKETS } from '../packs/streaming.js';

const WEEKS = 20;
// v8: regression adjustment is optional (ABC_ADJUST=1). Both methods are always scored; the primary one feeds the summary.
const ADJUST = process.env.ABC_ADJUST === '1';
const noHike = (m) => ({ ...m, tiers: m.tiers.map((t) => ({ ...t, new: t.old })) });
// Same prior as scripts/calibrate.mjs (v6)
const prior = [
  { key: 'aEmail', lo: 0.03, hi: 0.4 }, { key: 'aBill', lo: 0.08, hi: 0.9 }, { key: 'Akeep', lo: 20, hi: 160 },
  { key: 'sigma', lo: 2.5, hi: 10 }, { key: 'kAnger', lo: 0, hi: 3 }, { key: 'altFit', lo: 0.03, hi: 0.95 }, { key: 'rhoUp', lo: 0.003, hi: 0.06 }, { key: 'inertAct', lo: 0.015, hi: 0.1 }, { key: 'janBump', lo: 0, hi: 0.006 },
];
// Real excess churn (Antenna), as fractions; month index -> value
const REAL = { jan2022: { 0: 0.0095 }, oct2023: { 0: 0.002, 1: 0.001 }, jan2025: { 0: 0.007, 1: 0.005, 4: 0.002 } };
const SCALE = { jan2022: { 0: 0.0015 }, oct2023: { 0: 0.0008, 1: 0.0008 }, jan2025: { 0: 0.0015, 1: 0.0012, 4: 0.0008 } };
const MARKETS = Object.keys(REAL);

function twin(w, k, params, seed) {
  const m = NETFLIX_MARKETS[k];
  const a = simulate(streaming, w, { market: m, params, seed, weeks: WEEKS }).summary.months;
  const b = simulate(streaming, w, { market: noHike(m), params, seed, weeks: WEEKS }).summary.months;
  const cal = m.month === 1 ? params.janBump || 0 : 0; // v8 calendar term (raw month-on-month targets)
  return a.map((x, i) => x - b[i] + (i === 0 ? cal : 0));
}

if (!isMainThread) {
  const { N, jobs } = workerData;
  streaming.playbook = readJSON('data/playbooks/rivio.json');
  const w = world(N);
  parentPort.postMessage(jobs.map((j) => ({ id: j.id, ex: Object.fromEntries(j.markets.map((k) => [k, twin(w, k, j.theta, j.seed)])) })));
} else {
  const DRAWS = +(process.argv[2] || 3000), N = +(process.argv[3] || 20000);
  const CORES = Math.max(1, os.cpus().length - 1);
  const parallel = (jobs) => Promise.all(Array.from({ length: CORES }, (_, c) => new Promise((res, rej) => {
    const wk = new Worker(new URL(import.meta.url), { workerData: { N, jobs: jobs.filter((_, i) => i % CORES === c) } });
    wk.on('message', res); wk.on('error', rej);
  }))).then((p) => p.flat().sort((a, b) => a.id - b.id));
  const t0 = Date.now();
  // One shared set of prior draws, each simulated on ALL three hikes once; folds reuse them.
  const rng = makeRng(mix(31, 505));
  const draws = Array.from({ length: DRAWS }, (_, id) => { const theta = {}; for (const p of prior) theta[p.key] = p.lo + (p.hi - p.lo) * rng(); return { id, theta, seed: 5 + id, markets: MARKETS }; });
  console.log(`cross-validation: ${DRAWS} draws × 3 hikes × twins on ${CORES} cores, n=${N}`);
  const sims = await parallel(draws);
  console.log(`simulated in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  const band = (vals) => { const v = [...vals].sort((a, b) => a - b); return { p10: quantile(v, 0.1), p50: quantile(v, 0.5), p90: quantile(v, 0.9) }; };
  const folds = [];
  for (const held of MARKETS) {
    const train = MARKETS.filter((k) => k !== held);
    const scored = sims.map((s) => {
      let d = 0;
      for (const k of train) for (const [m, v] of Object.entries(REAL[k])) d += ((s.ex[k][m] - v) / SCALE[k][m]) ** 2;
      return { id: s.id, d: Math.sqrt(d) };
    }).sort((a, b) => a.d - b.d);
    // v8: keep 10% and regression-adjust (Beaumont et al. 2002) on the training hikes' statistics
    const tg = train.flatMap((k) => Object.entries(REAL[k]).map(([m, v]) => ({ key: `${k}_${m}`, value: v, scale: SCALE[k][m] })));
    const kept = scored.slice(0, Math.round(DRAWS * 0.1)).map((x) => { const s = sims[x.id]; const stats = {}; for (const t of tg) { const [k, m] = t.key.split('_'); stats[t.key] = s.ex[k][+m]; } return { id: x.id, theta: draws[x.id].theta, stats, dist: x.d }; });
    const adjusted = regressionAdjust(kept, tg, prior);
    const keep = adjusted.map((a) => a.id);
    const thetaOf = Object.fromEntries(adjusted.map((a) => [a.id, a.theta]));
    // Predict the held-out hike with FRESH seeds (not the ones used in fitting)
    const pred = await parallel(keep.map((id, j) => ({ id: j, theta: thetaOf[id], seed: 7000 + j, markets: [held] })));
    // For comparison: the v7 method on the same model (closest 5%, no adjustment)
    const rawIds = scored.slice(0, Math.round(DRAWS * 0.05)).map((x) => x.id);
    const predRaw = await parallel(rawIds.map((id, j) => ({ id: j, theta: draws[id].theta, seed: 7000 + j, markets: [held] })));
    const months = Object.keys(REAL[held]).map(Number);
    const primary = ADJUST ? pred : predRaw, other = ADJUST ? predRaw : pred;
    const out = months.map((m) => {
      const b = band(primary.map((p) => p.ex[held][m]));
      const br = band(other.map((p) => p.ex[held][m]));
      const real = REAL[held][m];
      return { month: m + 1, real, ...b, absErr: Math.abs(b.p50 - real), relErr: Math.abs(b.p50 - real) / real, inBand: real >= b.p10 && real <= b.p90, width: b.p90 - b.p10,
        alt: { method: ADJUST ? 'closest 5%, raw' : 'closest 10%, regression-adjusted', ...br, absErr: Math.abs(br.p50 - real), inBand: real >= br.p10 && real <= br.p90 } };
    });
    // Pure simulation noise: posterior-mean parameters, 12 different seeds
    const thetas = ADJUST ? keep.map((id) => thetaOf[id]) : rawIds.map((id) => draws[id].theta);
    const mean = {}; for (const p of prior) mean[p.key] = thetas.reduce((s, th) => s + th[p.key], 0) / thetas.length;
    const noise = await parallel(Array.from({ length: 12 }, (_, j) => ({ id: j, theta: mean, seed: 9100 + j, markets: [held] })));
    const m1 = noise.map((x) => x.ex[held][0]);
    const mu = m1.reduce((a, b) => a + b, 0) / m1.length;
    const sd = Math.sqrt(m1.reduce((a, b) => a + (b - mu) ** 2, 0) / m1.length);
    folds.push({ held, train, kept: ADJUST ? keep.length : rawIds.length, months: out, seedNoiseSD_m1: sd, seedNoiseMean_m1: mu });
    const f = (x) => (x * 100).toFixed(2);
    console.log(`held out ${held} (fit on ${train.join('+')}):`, out.map((o) => `m${o.month} pred ${f(o.p50)} [${f(o.p10)}–${f(o.p90)}] real ${f(o.real)} err ${(o.relErr * 100).toFixed(0)}% ${o.inBand ? 'in band' : 'MISS'} (alt ${f(o.alt.p50)})`).join(' | '), `seed noise ±${f(sd)}`);
  }
  // Honest bands: widen each held-out band by the model error seen on the OTHER held-out hikes (model discrepancy).
  for (const f of folds) {
    const others = folds.filter((g) => g !== f).flatMap((g) => g.months.map((o) => o.p50 - o.real));
    const sd = Math.sqrt(others.reduce((a, r) => a + r * r, 0) / others.length);
    for (const o of f.months) { const half = Math.sqrt(((o.p90 - o.p10) / 2) ** 2 + (1.28 * sd) ** 2); o.cal = { lo: o.p50 - half, hi: o.p50 + half, inBand: o.real >= o.p50 - half && o.real <= o.p50 + half }; }
  }
  const all = folds.flatMap((f) => f.months);
  const m1 = folds.map((f) => f.months[0]);
  const summary = {
    meanRelErrM1: m1.reduce((a, o) => a + o.relErr, 0) / m1.length,
    meanAbsErrM1: m1.reduce((a, o) => a + o.absErr, 0) / m1.length,
    meanRelErrAll: all.reduce((a, o) => a + o.relErr, 0) / all.length,
    coverage: all.filter((o) => o.inBand).length / all.length, nPoints: all.length,
    coverageHonest: all.filter((o) => o.cal.inBand).length / all.length,
    naiveMaeM1: folds.reduce((a, f) => a + Math.abs(f.train.reduce((s, k) => s + REAL[k][0], 0) / f.train.length - REAL[f.held][0]), 0) / folds.length,
    meanBandWidthM1: m1.reduce((a, o) => a + o.width, 0) / m1.length,
    method: ADJUST ? 'closest 10%, regression-adjusted' : 'closest 5%, raw',
    altMethod: ADJUST ? 'closest 5%, raw' : 'closest 10%, regression-adjusted',
    altMeanAbsErrM1: m1.reduce((a, o) => a + o.alt.absErr, 0) / m1.length,
    altCoverage: all.filter((o) => o.alt.inBand).length / all.length,
    meanSeedNoiseM1: folds.reduce((a, f) => a + f.seedNoiseSD_m1, 0) / folds.length,
  };
  console.log('SUMMARY', JSON.stringify(summary));
  writeJSON('data/results/crossval_netflix.json', { created: new Date().toISOString(), draws: DRAWS, n: N, folds, summary });
  console.log(`total ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
