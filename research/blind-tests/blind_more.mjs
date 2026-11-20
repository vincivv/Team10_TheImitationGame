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
const WEEKS = 36;
const noHike = (m) => ({ ...m, tiers: m.tiers.map((t) => ({ ...t, new: t.old })) });

const PEACOCK_2024 = { name: 'Peacock, Jul 2024', baselineMonthly: 0.06, month: 7,
  tiers: [ { key: 'ads', label: 'Premium (ads)', old: 5.99, new: 7.99, ads: 1, q: 0.75, open: 1 },
           { key: 'std', label: 'Premium Plus', old: 11.99, new: 13.99, ads: 0, q: 1.0, open: 1 } ],
  mix: [0.7, 0.3], rival: { name: 'other services', price: 15.29, fit: 1.0, hold: 0.45, active: true, moves: false }, scale: 1, reason: 'content' };

const APPLE_2022 = { name: 'Apple TV+, Oct 2022', baselineMonthly: 0.06, month: 10,
  tiers: [ { key: 'std', label: 'Apple TV+', old: 4.99, new: 6.99, ads: 0, q: 1.0, open: 1 } ], mix: [1],
  rival: { name: 'other services', price: 12.6, fit: 1.0, hold: 0.45, active: true, moves: false }, scale: 1, reason: 'content' };
const MARKETS = {
  apple: { name: 'Apple TV+ US, Oct 2023 ($6.99 -> $9.99)', baselineMonthly: 0.0604, month: 10, // Parrot Analytics: 6.04% in Q3 2023
    tiers: [ { key: 'std', label: 'Apple TV+', old: 6.99, new: 9.99, ads: 0, q: 1.0, open: 1 } ], mix: [1],
    // rival = avg ad-free price, Oct 2023: Netflix 15.49, Disney+ 13.99, Max 15.99, Peacock Plus 11.99, Paramount+ w/ Showtime 11.99
    rival: { name: 'other services', price: 13.89, fit: 1.0, hold: 0.45, active: true, moves: false }, scale: 1,
    reason: 'content', // Apple: launched cheap with few shows, library now much bigger
    history: { env: { industry: 1.6 }, past: [{ scenario: { market: APPLE_2022 }, gapWeeks: 52 }] } },
  tmobile: { name: 'T-Mobile, Jun 2024 (older plans +$2-5 a line)', baselineMonthly: 0.0086, month: 6, // Q1 2024 postpaid phone churn 0.86%
    tiers: [ { key: 'legacy', label: 'Older plans', old: 40, new: 43.5, ads: 0, q: 1.0, open: 0 },
             { key: 'cur', label: 'Current plans', old: 45, new: 45, ads: 0, q: 1.1, open: 1 } ],
    mix: [0.3, 0.7], // assumption: 30% of lines on the affected older plans
    rival: { name: 'Verizon / AT&T', price: 45, fit: 0.8, hold: 0.45, active: true, moves: false }, scale: 1,
    reason: 'costs', // T-Mobile pointed to rising costs
    history: { env: { industry: 1 } } }, // Verizon and AT&T had raised older plans in the year before
};
const PRIOR = [
  { key: 'aEmail', lo: 0.03, hi: 0.4 }, { key: 'aBill', lo: 0.08, hi: 0.9 }, { key: 'Akeep', lo: 20, hi: 160 },
  { key: 'sigma', lo: 2.5, hi: 10 }, { key: 'kAnger', lo: 0, hi: 3 }, { key: 'altFit', lo: 0.03, hi: 0.95 },
  { key: 'rhoUp', lo: 0.003, hi: 0.06 }, { key: 'inertAct', lo: 0.015, hi: 0.1 }, { key: 'janBump', lo: 0, hi: 0.006 },
];
function twin(w, m, params, seed) {
  const A = simulate(streaming, w, { market: m, params, seed, weeks: WEEKS, keepCtx: true }).ctx;
  const B = simulate(streaming, w, { market: noHike(m), params, seed, weeks: WEEKS, keepCtx: true }).ctx;
  return A.series.map((r, t) => (r.cancels - B.series[t].cancels) / A.subs0); // weekly extra cancels, share of members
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
    out[`${set}.${k}`] = rows.map((r) => r.map((x) => +(x * 100).toFixed(5)));
  }
  fs.writeFileSync(new URL('./results_more.json', import.meta.url), JSON.stringify(out));
}
