// Out-of-domain test: four real US soda taxes, leave-one-city-out.
// For each city: fit the 5 shared behaviour parameters (rejection-ABC) on the OTHER three cities'
// published outcomes, then predict the held-out city blind with fresh seeds. Every city is a
// tax-vs-no-tax twin pair on the same seed, the way the studies compare against a control city.
// Usage: node scripts/sodatax_test.mjs [draws=1500]
import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { world, writeJSON, readJSON } from './lib.mjs';
import { simulate } from '../engine/core.js';
import { makeRng, mix } from '../engine/rng.js';
import { quantile } from '../engine/futures.js';
import { sodatax, CITIES, REAL } from '../packs/sodatax.js';

export const prior = [
  { key: 'alpha', lo: 0.2, hi: 2.0, label: 'price sensitivity (per ¢/oz)' },
  { key: 'kappa', lo: 0.1, hi: 2.5, label: 'cost of a trip out of the city (per km)' },
  { key: 'taxAv', lo: 0, hi: 1.5, label: 'extra dislike of a visible tax' },
  { key: 'subPen', lo: 0.5, hi: 5, label: 'reluctance to switch to an untaxed drink' },
  { key: 'habit', lo: 0, hi: 3, label: 'pull of last week’s routine' },
];
const SCALE = { vol: 0.06, offset: 0.12, pt: 0.12 }; // roughly the studies' own uncertainty
const KEYS = Object.keys(CITIES);
const N_MAX = 3000;

export function outcome(w, key, params, seed) {
  const c = CITIES[key];
  const A = simulate(sodatax, w, { market: c, params, seed, weeks: c.weeks }).summary;
  const B = simulate(sodatax, w, { market: { ...c, tax: 0 }, params, seed, weeks: c.weeks }).summary;
  return {
    vol: A.volChain / B.volChain - 1,
    offset: (A.volOut - B.volOut) / Math.max(1e-9, B.volChain - A.volChain),
    pt: (A.priceChain - B.priceChain) / c.tax,
    drink: (A.volChain + A.volIndep + A.volOut) / (B.volChain + B.volIndep + B.volOut) - 1, // total taxed-drink buying, anywhere
  };
}
export const cityWorld = (key) => world(N_MAX, { filter: (cols, i, meta) => meta.states[cols.state[i]] === CITIES[key].state });

if (!isMainThread) {
  const worlds = Object.fromEntries(KEYS.map((k) => [k, cityWorld(k)]));
  parentPort.postMessage(workerData.jobs.map((j) => ({ id: j.id, out: Object.fromEntries(j.cities.map((k) => [k, outcome(worlds[k], k, j.theta, j.seed)])) })));
} else {
  const DRAWS = +(process.argv[2] || 1500);
  const CORES = Math.max(1, os.cpus().length - 1);
  const parallel = (jobs) => Promise.all(Array.from({ length: CORES }, (_, c) => new Promise((res, rej) => {
    const wk = new Worker(new URL(import.meta.url), { workerData: { jobs: jobs.filter((_, i) => i % CORES === c) } });
    wk.on('message', res); wk.on('error', rej);
  }))).then((p) => p.flat().sort((a, b) => a.id - b.id));
  const t0 = Date.now();
  const rng = makeRng(mix(77, 2017));
  const shared = { rhoUp: readJSON('data/calibration.json')?.mean?.rhoUp ?? 0.025 }; // engine law learned on Netflix, carried over
  console.log('shared engine law carried over from the Netflix fit:', shared);
  const draws = Array.from({ length: DRAWS }, (_, id) => { const theta = { ...shared }; for (const p of prior) theta[p.key] = p.lo + (p.hi - p.lo) * rng(); return { id, theta, seed: 11 + id, cities: KEYS }; });
  console.log(`soda-tax test: ${DRAWS} draws × 4 cities × twins on ${CORES} cores`);
  const sims = await parallel(draws);
  console.log(`simulated in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  const dist = (s, cities) => Math.sqrt(cities.reduce((d, k) => d + ['vol', 'offset', 'pt'].reduce((a, m) => a + ((s.out[k][m] - REAL[k][m]) / SCALE[m]) ** 2, 0), 0));
  const band = (v) => { v = [...v].sort((a, b) => a - b); return { p10: quantile(v, 0.1), p50: quantile(v, 0.5), p90: quantile(v, 0.9) }; };
  const keepN = Math.max(20, Math.round(DRAWS * 0.05));
  const folds = [];
  for (const held of KEYS) {
    const train = KEYS.filter((k) => k !== held);
    const keep = sims.map((s) => ({ id: s.id, d: dist(s, train) })).sort((a, b) => a.d - b.d).slice(0, keepN).map((x) => x.id);
    const pred = await parallel(keep.map((id, j) => ({ id: j, theta: draws[id].theta, seed: 9000 + j, cities: [held] })));
    const metrics = {};
    for (const m of ['vol', 'offset', 'pt']) {
      const b = band(pred.map((p) => p.out[held][m]));
      const real = REAL[held][m];
      metrics[m] = { real, ...b, absErr: Math.abs(b.p50 - real), inBand: real >= b.p10 && real <= b.p90, width: b.p90 - b.p10 };
    }
    metrics.drink = band(pred.map((p) => p.out[held].drink));
    // naive benchmark: "it will look like the average of the other cities"
    const naive = Object.fromEntries(['vol', 'offset', 'pt'].map((m) => [m, train.reduce((a, k) => a + REAL[k][m], 0) / train.length]));
    const mean = { ...shared }; for (const p of prior) mean[p.key] = keep.reduce((s, id) => s + draws[id].theta[p.key], 0) / keep.length;
    const noise = await parallel(Array.from({ length: 12 }, (_, j) => ({ id: j, theta: mean, seed: 9500 + j, cities: [held] })));
    const seedSD = Object.fromEntries(['vol', 'offset', 'pt'].map((m) => { const v = noise.map((x) => x.out[held][m]); const mu = v.reduce((a, b) => a + b, 0) / v.length; return [m, Math.sqrt(v.reduce((a, b) => a + (b - mu) ** 2, 0) / v.length)]; }));
    folds.push({ held, train, kept: keep.length, metrics, naive, posteriorMean: mean, seedSD });
    const f = (x) => (x * 100).toFixed(0);
    console.log(`held out ${CITIES[held].name}:`, ['vol', 'offset', 'pt'].map((m) => `${m} ${f(metrics[m].p50)}% [${f(metrics[m].p10)}–${f(metrics[m].p90)}] real ${f(metrics[m].real)}% ${metrics[m].inBand ? 'in' : 'MISS'} (naive ${f(naive[m])}%)`).join(' | '));
  }
  // Honest bands: widen each held-out band by the model error seen on the OTHER held-out cities (model discrepancy).
  for (const f of folds) for (const m of ['vol', 'offset', 'pt']) {
    const others = folds.filter((g) => g !== f).map((g) => g.metrics[m].p50 - g.metrics[m].real);
    const sd = Math.sqrt(others.reduce((a, r) => a + r * r, 0) / others.length);
    const x = f.metrics[m], half = Math.sqrt(((x.p90 - x.p10) / 2) ** 2 + (1.28 * sd) ** 2);
    x.cal = { lo: x.p50 - half, hi: x.p50 + half, inBand: x.real >= x.p50 - half && x.real <= x.p50 + half };
  }
  const pts = folds.flatMap((f) => ['vol', 'offset', 'pt'].map((m) => ({ m, ...f.metrics[m], naiveErr: Math.abs(f.naive[m] - f.metrics[m].real) })));
  const by = (m) => pts.filter((p) => p.m === m);
  const avg = (a, k) => a.reduce((s, p) => s + p[k], 0) / a.length;
  const summary = {
    maeVol: avg(by('vol'), 'absErr'), maeOffset: avg(by('offset'), 'absErr'), maePt: avg(by('pt'), 'absErr'),
    naiveMaeVol: avg(by('vol'), 'naiveErr'), naiveMaeOffset: avg(by('offset'), 'naiveErr'), naiveMaePt: avg(by('pt'), 'naiveErr'),
    coverage: pts.filter((p) => p.inBand).length / pts.length, nPoints: pts.length,
    coverageHonest: pts.filter((p) => p.cal.inBand).length / pts.length,
    medianRelErr: (() => { const r = pts.filter((p) => Math.abs(p.real) > 0.01).map((p) => p.absErr / Math.abs(p.real)).sort((a, b) => a - b); return r[Math.floor(r.length / 2)]; })(),
    directionRight: pts.filter((p) => Math.abs(p.real) < 0.01 || Math.sign(p.p50) === Math.sign(p.real)).length,
    widthVol: avg(by('vol'), 'width'), widthOffset: avg(by('offset'), 'width'), widthPt: avg(by('pt'), 'width'),
    seedVol: folds.reduce((a, f) => a + f.seedSD.vol, 0) / folds.length, seedOffset: folds.reduce((a, f) => a + f.seedSD.offset, 0) / folds.length, seedPt: folds.reduce((a, f) => a + f.seedSD.pt, 0) / folds.length,
    beatsNaive: pts.filter((p) => p.absErr < p.naiveErr).length,
  };
  console.log('SUMMARY', JSON.stringify(summary));
  // all-four fit (for the checks script and the cockpit)
  const keepAll = sims.map((s) => ({ id: s.id, d: dist(s, KEYS) })).sort((a, b) => a.d - b.d).slice(0, keepN).map((x) => x.id);
  const meanAll = { ...shared }; for (const p of prior) meanAll[p.key] = keepAll.reduce((s, id) => s + draws[id].theta[p.key], 0) / keepAll.length;
  writeJSON('data/results/sodatax_test.json', { created: new Date().toISOString(), draws: DRAWS, prior, cities: CITIES, real: REAL, folds, summary, fitAll: meanAll });
  console.log(`total ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
