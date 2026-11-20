// Blind test on two companies the engine has never seen: Peacock (Jul 2025, +$3) and Peloton (Jun 2022, $39 -> $44).
// Only day-0 inputs go in (prices, plan mix, normal churn, rival prices, stated reason, prior hike). Nothing about
// what happened afterwards is used. Two versions of the 9 behaviour dials:
//   A) "no history at all": dials drawn from the wide prior (what we'd know with zero past hikes)
//   B) "Netflix-trained": the 300 dial settings fitted on Netflix's 2022 + 2023 hikes (never saw Peacock or Peloton)
// Output: extra monthly churn (hike minus do-nothing twin), in percentage points.
import os from 'node:os';
import fs from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
const ROOT = new URL('../../', import.meta.url).href; // repo root
const { world, readJSON } = await import(ROOT + 'scripts/lib.mjs');
const { simulate } = await import(ROOT + 'engine/core.js');
const { makeRng, mix } = await import(ROOT + 'engine/rng.js');
const { quantile } = await import(ROOT + 'engine/futures.js');
const { streaming } = await import(ROOT + 'packs/streaming.js');

const WEEKS = 20;
const noHike = (m) => ({ ...m, tiers: m.tiers.map((t) => ({ ...t, new: t.old })) });

// ---------- Day-0 inputs (public facts at announcement time; assumptions marked) ----------
const PEACOCK_2024 = { // the previous hike, replayed so people start with what it left behind
  name: 'Peacock, Jul 2024', baselineMonthly: 0.06, month: 7,
  tiers: [
    { key: 'ads', label: 'Premium (ads)', old: 5.99, new: 7.99, ads: 1, q: 0.75, open: 1 },
    { key: 'std', label: 'Premium Plus', old: 11.99, new: 13.99, ads: 0, q: 1.0, open: 1 },
  ],
  mix: [0.7, 0.3], // assumption: most Peacock members are on the ad plan
  rival: { name: 'other services', price: 15.29, fit: 1.0, hold: 0.45, active: true, moves: false }, scale: 1,
  reason: 'content', // Olympics / NBA
};
const MARKETS = {
  peacock: {
    name: 'Peacock US, Jul 2025 (+$3 both plans)', baselineMonthly: 0.06, month: 8, // Antenna: 6% in May and June 2025
    tiers: [
      { key: 'ads', label: 'Premium (ads)', old: 7.99, new: 10.99, ads: 1, q: 0.75, open: 1 },
      { key: 'std', label: 'Premium Plus', old: 13.99, new: 16.99, ads: 0, q: 1.0, open: 1 },
    ],
    mix: [0.7, 0.3], // assumption
    // rival = average ad-free price of Netflix 17.99, Disney+ 15.99, Hulu 18.99, Max 16.99, Paramount+ 12.99 (mid-2025)
    rival: { name: 'other services', price: 16.59, fit: 1.0, hold: 0.45, active: true, moves: false }, scale: 1,
    reason: 'content', // Peacock pointed to NBA rights and new shows
    history: { env: { industry: 1.5 }, past: [{ scenario: { market: PEACOCK_2024 }, gapWeeks: 53 }] },
  },
  peloton: {
    name: 'Peloton All-Access, Jun 2022 ($39 -> $44)', baselineMonthly: 0.0075, month: 6, // Q3 FY22 churn 0.75%/mo
    tiers: [
      { key: 'std', label: 'All-Access', old: 39, new: 44, ads: 0, q: 1.0, open: 1 },
    ],
    mix: [1],
    // rival = average of the main at-home alternatives: iFit $39, Echelon $39.99, Zwift $14.99, Apple Fitness+ $9.99.
    // Members own a $1,500+ bike that only fully works with All-Access, so other options fit poorly (assumption: 0.6).
    rival: { name: 'other fitness apps', price: 26, fit: 0.6, hold: 0.45, active: true, moves: false }, scale: 1,
    reason: 'content', // first price rise ever, framed as investing in classes and the platform
    history: { env: { industry: 0 } }, // no prior hike; no clear industry-wide price rises
  },
};
// ---------- What really happened (not used by the engine) ----------
const REAL = {
  peacock: { note: 'Antenna monthly churn: 6% May, 6% Jun, 7% Jul, 8% Aug, 8% Sep 2025 (existing members billed from Aug 22)', excess: { 0: 2.0, 1: 2.0 } },
  peloton: { note: 'Peloton letters: 0.75% (Jan–Mar 22), 1.41% (Apr–Jun 22, incl. ~0.18 pts Canada one-off), 1.2% ex-Canada (Jul–Sep 22) vs 0.8% a year earlier', excess: { 0: 1.3, 1: 0.4, 2: 0.4, 3: 0.4 } },
};

const PRIOR = [
  { key: 'aEmail', lo: 0.03, hi: 0.4 }, { key: 'aBill', lo: 0.08, hi: 0.9 }, { key: 'Akeep', lo: 20, hi: 160 },
  { key: 'sigma', lo: 2.5, hi: 10 }, { key: 'kAnger', lo: 0, hi: 3 }, { key: 'altFit', lo: 0.03, hi: 0.95 },
  { key: 'rhoUp', lo: 0.003, hi: 0.06 }, { key: 'inertAct', lo: 0.015, hi: 0.1 }, { key: 'janBump', lo: 0, hi: 0.006 },
];

function twin(w, m, params, seed) {
  const A = simulate(streaming, w, { market: m, params, seed, weeks: WEEKS, keepCtx: true }).ctx;
  const B = simulate(streaming, w, { market: noHike(m), params, seed, weeks: WEEKS, keepCtx: true }).ctx;
  return A.series.map((r, t) => (r.cancels - B.series[t].cancels) / A.subs0);
}
function twinOld(w, m, params, seed) {
  const a = simulate(streaming, w, { market: m, params, seed, weeks: WEEKS }).summary.months;
  const b = simulate(streaming, w, { market: noHike(m), params, seed, weeks: WEEKS }).summary.months;
  return a.map((x, i) => x - b[i]); // not January: no calendar term
}

if (!isMainThread) {
  const { N, jobs } = workerData;
  streaming.playbook = readJSON('data/playbooks/rivio.json');
  const w = world(N);
  parentPort.postMessage(jobs.map((j) => ({ id: j.id, set: j.set, k: j.k, ex: twin(w, MARKETS[j.k], j.theta, j.seed) })));
} else {
  const N = +(process.argv[2] || 20000), DRAWS = +(process.argv[3] || 300);
  const CORES = Math.max(1, os.cpus().length - 1);
  const cal = readJSON('data/calibration.json');
  const rng = makeRng(mix(77, 2026));
  const priorDraws = Array.from({ length: DRAWS }, () => Object.fromEntries(PRIOR.map((p) => [p.key, p.lo + (p.hi - p.lo) * rng()])));
  const sets = { A_no_history: priorDraws, B_netflix_trained: cal.posterior.slice(0, DRAWS).map((p) => p.theta || p) };
  const jobs = [];
  let id = 0;
  for (const [set, thetas] of Object.entries(sets)) for (const k of Object.keys(MARKETS)) thetas.forEach((theta, j) => jobs.push({ id: id++, set, k, theta, seed: 9000 + j }));
  const t0 = Date.now();
  console.log(`${jobs.length} twin runs on ${CORES} cores, n=${N}`);
  const res = (await Promise.all(Array.from({ length: CORES }, (_, c) => new Promise((ok, bad) => {
    const wk = new Worker(new URL(import.meta.url), { workerData: { N, jobs: jobs.filter((_, i) => i % CORES === c) } });
    wk.on('message', ok); wk.on('error', bad);
  })))).flat();
  console.log(`done in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  const band = (v) => { v = [...v].sort((a, b) => a - b); return { p10: quantile(v, 0.1) * 100, p50: quantile(v, 0.5) * 100, p90: quantile(v, 0.9) * 100 }; };
  const out = {};
  for (const set of Object.keys(sets)) for (const k of Object.keys(MARKETS)) {
    const rows = res.filter((r) => r.set === set && r.k === k);
    const weekly = Array.from({ length: WEEKS }, (_, t) => band(rows.map((r) => r.ex[t])));
    const cum = Array.from({ length: WEEKS }, (_, t) => band(rows.map((r) => r.ex.slice(0, t + 1).reduce((a, b) => a + b, 0))));
    out[`${set}.${k}`] = { weekly, cum };
    console.log(`${set} ${k} cum P50 by week:`, cum.map((b) => b.p50.toFixed(2)).join(' '));
  }
  fs.writeFileSync(new URL('./results_weekly.json', import.meta.url), JSON.stringify({ N, DRAWS, inputs: MARKETS, real: REAL, out }, null, 1));
}
