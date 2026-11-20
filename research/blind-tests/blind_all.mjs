// Blind test on 4 price rises the engine was never fitted on. Only day-0 inputs go in.
// Output per company: extra monthly churn (hike minus do-nothing twin), months 1..7 after bills start.
import os from 'node:os';
import fs from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
const ROOT = new URL('../../', import.meta.url).href; // repo root
const { world, readJSON } = await import(ROOT + 'scripts/lib.mjs');
const { simulate } = await import(ROOT + 'engine/core.js');
const { makeRng, mix } = await import(ROOT + 'engine/rng.js');
const { quantile } = await import(ROOT + 'engine/futures.js');
const { streaming, NETFLIX_MARKETS } = await import(ROOT + 'packs/streaming.js');
const WEEKS = 28;
const noHike = (m) => ({ ...m, tiers: m.tiers.map((t) => ({ ...t, new: t.old })) });

const PEACOCK_2024 = { name: 'Peacock, Jul 2024', baselineMonthly: 0.06, month: 7,
  tiers: [ { key: 'ads', label: 'Premium (ads)', old: 5.99, new: 7.99, ads: 1, q: 0.75, open: 1 },
           { key: 'std', label: 'Premium Plus', old: 11.99, new: 13.99, ads: 0, q: 1.0, open: 1 } ],
  mix: [0.7, 0.3], rival: { name: 'other services', price: 15.29, fit: 1.0, hold: 0.45, active: true, moves: false }, scale: 1, reason: 'content' };

const MARKETS = {
  netflix: NETFLIX_MARKETS.jan2025, // Jan 2025, fitted only on 2022 + 2023
  peacock: { name: 'Peacock US, Jul 2025', baselineMonthly: 0.06, month: 8,
    tiers: [ { key: 'ads', label: 'Premium (ads)', old: 7.99, new: 10.99, ads: 1, q: 0.75, open: 1 },
             { key: 'std', label: 'Premium Plus', old: 13.99, new: 16.99, ads: 0, q: 1.0, open: 1 } ],
    mix: [0.7, 0.3], rival: { name: 'other services', price: 16.59, fit: 1.0, hold: 0.45, active: true, moves: false }, scale: 1,
    reason: 'content', history: { env: { industry: 1.5 }, past: [{ scenario: { market: PEACOCK_2024 }, gapWeeks: 53 }] } },
  peloton: { name: 'Peloton All-Access, Jun 2022', baselineMonthly: 0.0075, month: 6,
    tiers: [ { key: 'std', label: 'All-Access', old: 39, new: 44, ads: 0, q: 1.0, open: 1 } ], mix: [1],
    rival: { name: 'other fitness apps', price: 26, fit: 0.6, hold: 0.45, active: true, moves: false }, scale: 1,
    reason: 'content', history: { env: { industry: 0 } } },
  att: { name: 'AT&T wireless, Jun 2022 (older unlimited plans +$6 a line)', baselineMonthly: 0.0079, month: 6, // Q1 2022 postpaid phone churn 0.79%
    tiers: [ { key: 'legacy', label: 'Older unlimited plans', old: 65, new: 71, ads: 0, q: 1.0, open: 0 },
             { key: 'cur', label: 'Current unlimited plans', old: 75, new: 75, ads: 0, q: 1.1, open: 1 } ],
    mix: [0.4, 0.6], // assumption: 40% of lines on the older plans
    rival: { name: 'Verizon / T-Mobile', price: 70, fit: 0.8, hold: 0.45, active: true, moves: false }, scale: 1,
    reason: 'costs', // AT&T pointed to inflation
    history: { env: { industry: 0 } } },
};
const PRIOR = [
  { key: 'aEmail', lo: 0.03, hi: 0.4 }, { key: 'aBill', lo: 0.08, hi: 0.9 }, { key: 'Akeep', lo: 20, hi: 160 },
  { key: 'sigma', lo: 2.5, hi: 10 }, { key: 'kAnger', lo: 0, hi: 3 }, { key: 'altFit', lo: 0.03, hi: 0.95 },
  { key: 'rhoUp', lo: 0.003, hi: 0.06 }, { key: 'inertAct', lo: 0.015, hi: 0.1 }, { key: 'janBump', lo: 0, hi: 0.006 },
];
function twin(w, m, params, seed) {
  const a = simulate(streaming, w, { market: m, params, seed, weeks: WEEKS }).summary.months;
  const b = simulate(streaming, w, { market: noHike(m), params, seed, weeks: WEEKS }).summary.months;
  const cal = m.month === 1 ? params.janBump || 0 : 0; // same calendar term the fit uses (Antenna's raw January)
  return a.map((x, i) => x - b[i] + (i === 0 ? cal : 0));
}
if (!isMainThread) {
  const { N, jobs } = workerData;
  streaming.playbook = readJSON('data/playbooks/rivio.json');
  const w = world(N);
  parentPort.postMessage(jobs.map((j) => ({ set: j.set, k: j.k, ex: twin(w, MARKETS[j.k], j.theta, j.seed) })));
} else {
  const N = +(process.argv[2] || 20000), DRAWS = +(process.argv[3] || 300);
  const CORES = Math.max(1, os.cpus().length - 1);
  const cal = readJSON('data/calibration.json');
  const rng = makeRng(mix(77, 2026));
  const sets = { A: Array.from({ length: DRAWS }, () => Object.fromEntries(PRIOR.map((p) => [p.key, p.lo + (p.hi - p.lo) * rng()]))),
                 B: cal.posterior.slice(0, DRAWS).map((p) => p.theta || p) };
  const jobs = [];
  for (const [set, th] of Object.entries(sets)) for (const k of Object.keys(MARKETS)) th.forEach((theta, j) => jobs.push({ set, k, theta, seed: 9000 + j }));
  const t0 = Date.now();
  const res = (await Promise.all(Array.from({ length: CORES }, (_, c) => new Promise((ok, bad) => {
    const wk = new Worker(new URL(import.meta.url), { workerData: { N, jobs: jobs.filter((_, i) => i % CORES === c) } });
    wk.on('message', ok); wk.on('error', bad);
  })))).flat();
  console.log(`${jobs.length} twin runs in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  const q = (v) => { v = [...v].sort((a, b) => a - b); return [quantile(v, 0.1) * 100, quantile(v, 0.5) * 100, quantile(v, 0.9) * 100].map((x) => +x.toFixed(3)); };
  const out = {};
  for (const set of Object.keys(sets)) for (const k of Object.keys(MARKETS)) {
    const rows = res.filter((r) => r.set === set && r.k === k).map((r) => r.ex);
    out[`${set}.${k}`] = { months: Array.from({ length: 7 }, (_, m) => q(rows.map((r) => r[m]))), raw: rows.map((r) => r.slice(0, 7).map((x) => +(x * 100).toFixed(4))) };
    console.log(set, k, out[`${set}.${k}`].months.map((b) => b[1].toFixed(2)).join(' '));
  }
  fs.writeFileSync(new URL('./results_all.json', import.meta.url), JSON.stringify(out));
}
