// Out-of-domain test #2: US presidential elections, state by state, leave-one-election-out.
// Five transitions (2004→08, 08→12, 12→16, 16→20, 20→24). For each held-out election: fit the
// 8 behaviour parameters (rejection-ABC) on the OTHER transitions' real state swings, then predict
// the held-out one with fresh seeds. The headline fold is 2024, fit only on 2008–2020: a true
// look-ahead. Every run starts from the REAL previous result (history replay of that campaign) and
// moves only through public pre-election facts (approval, incumbency, inflation since last time).
// Usage: node scripts/president_test.mjs [draws=1500]
import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { writeJSON } from './lib.mjs';
import { makeRng, mix } from '../engine/rng.js';
import { quantile } from '../engine/futures.js';
import { STATES, ELECTIONS } from '../packs/president.js';
import { usWorld, runElection, REAL } from './president_lib.mjs';

export const prior = [
  { key: 'kApp', lo: 0, hi: 0.4, label: 'pull of presidential approval (lean per 10 pts)' },
  { key: 'kOpen', lo: 0, hi: 0.4, label: '"time for change" penalty in an open seat' },
  { key: 'kInfl', lo: 0, hi: 2, label: 'anger at prices (per unit of felt loss)' },
  { key: 'trendEdu', lo: 0, hi: 0.15, label: 'education realignment per cycle' },
  { key: 'trendEth', lo: -0.1, hi: 0.2, label: 'Black/Hispanic drift to the GOP per cycle' },
  { key: 'kTurn', lo: 0, hi: 0.2, label: 'out-party turnout boost per 10 pts of low approval' },
  { key: 'attn', lo: 0.05, hi: 0.6, label: 'weekly attention to the campaign' },
  { key: 'stick', lo: 0, hi: 0.9, label: 'share of last campaign’s pull that sticks (vote habit)' },
];
const YEARS = [2008, 2012, 2016, 2020, 2024];
const SWING = ['AZ', 'GA', 'MI', 'NV', 'NC', 'PA', 'WI'];
const SCALE = 0.02; // 2 pts of two-party share per state
// Electoral votes (2024 apportionment, 2012–2020 apportionment) for winner counts
const EV24 = { AL: 9, AK: 3, AZ: 11, AR: 6, CA: 54, CO: 10, CT: 7, DE: 3, DC: 3, FL: 30, GA: 16, HI: 4, ID: 4, IL: 19, IN: 11, IA: 6, KS: 6, KY: 8, LA: 8, ME: 4, MD: 10, MA: 11, MI: 15, MN: 10, MS: 6, MO: 10, MT: 4, NE: 5, NV: 6, NH: 4, NJ: 14, NM: 5, NY: 28, NC: 16, ND: 3, OH: 17, OK: 7, OR: 8, PA: 19, RI: 4, SC: 9, SD: 3, TN: 11, TX: 40, UT: 6, VT: 3, VA: 13, WA: 12, WV: 4, WI: 10, WY: 3 };

const swingOf = (out) => { // model: state swings, and the turnout-weighted national swing
  const sw = {}; for (const s of STATES) sw[s] = out.rShare[s] - REAL.states[s][out.year - 4];
  return sw;
};
if (!isMainThread) {
  const w = usWorld();
  parentPort.postMessage(workerData.jobs.map((j) => ({ id: j.id, out: Object.fromEntries(j.years.map((y) => { const o = runElection(w, y, j.theta, j.seed); return [y, { r: o.rShare, nat: o.national, natPrev: null }]; })) })));
} else {
  const DRAWS = +(process.argv[2] || 1500);
  const CORES = Math.max(1, os.cpus().length - 1);
  const parallel = (jobs) => Promise.all(Array.from({ length: CORES }, (_, c) => new Promise((res, rej) => {
    const wk = new Worker(new URL(import.meta.url), { workerData: { jobs: jobs.filter((_, i) => i % CORES === c) } });
    wk.on('message', res); wk.on('error', rej);
  }))).then((p) => p.flat().sort((a, b) => a.id - b.id));
  const t0 = Date.now();
  const rng = makeRng(mix(88, 2024));
  const draws = Array.from({ length: DRAWS }, (_, id) => { const theta = {}; for (const p of prior) theta[p.key] = p.lo + (p.hi - p.lo) * rng(); return { id, theta, seed: 21 + id, years: YEARS }; });
  console.log(`president test: ${DRAWS} draws × ${YEARS.length} elections × 51 states on ${CORES} cores`);
  const sims = await parallel(draws);
  console.log(`simulated in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  const realSw = (y) => Object.fromEntries(STATES.map((s) => [s, REAL.states[s][y] - REAL.states[s][y - 4]]));
  const realNat = (y) => REAL.national[y] - REAL.national[y - 4];
  // national swing in the model: the swing of each state weighted by its real two-party vote size proxy (EV)
  const natSwing = (r, y) => { let a = 0, b = 0; for (const s of STATES) { a += EV24[s] * (r[s] - REAL.states[s][y - 4]); b += EV24[s]; } return a / b; };
  const dist = (s, years) => Math.sqrt(years.reduce((d, y) => d + STATES.reduce((a, st) => a + ((s.out[y].r[st] - REAL.states[st][y]) / SCALE) ** 2, 0) / STATES.length, 0));
  const band = (v) => { v = [...v].sort((a, b) => a - b); return { p10: quantile(v, 0.1), p50: quantile(v, 0.5), p90: quantile(v, 0.9) }; };
  const keepN = Math.max(20, Math.round(DRAWS * 0.05));
  const folds = [];
  for (const held of YEARS) {
    const train = YEARS.filter((y) => y !== held);
    const keep = sims.map((s) => ({ id: s.id, d: dist(s, train) })).sort((a, b) => a.d - b.d).slice(0, keepN).map((x) => x.id);
    const pred = await parallel(keep.map((id, j) => ({ id: j, theta: draws[id].theta, seed: 7000 + j, years: [held] })));
    const rs = realSw(held);
    const states = Object.fromEntries(STATES.map((s) => {
      const b = band(pred.map((p) => p.out[held].r[s] - REAL.states[s][held - 4]));
      return [s, { real: rs[s], ...b, absErr: Math.abs(b.p50 - rs[s]), inBand: rs[s] >= b.p10 && rs[s] <= b.p90, rWinPred: REAL.states[s][held - 4] + b.p50 > 0.5, rWinReal: REAL.states[s][held] > 0.5 }];
    }));
    const nat = { real: realNat(held), ...band(pred.map((p) => natSwing(p.out[held].r, held))) };
    const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const sv = Object.values(states);
    const corr = (() => { const x = sv.map((v) => v.p50), y = sv.map((v) => v.real); const mx = mean(x), my = mean(y); let a = 0, b = 0, c = 0; for (let i = 0; i < x.length; i++) { a += (x[i] - mx) * (y[i] - my); b += (x[i] - mx) ** 2; c += (y[i] - my) ** 2; } return a / Math.sqrt(b * c); })();
    // naive benchmarks: (1) nothing changes — repeat last result; (2) every state swings by the average past national swing
    const avgPast = mean(train.map(realNat));
    const naive0 = mean(STATES.map((s) => Math.abs(rs[s])));
    const naiveU = mean(STATES.map((s) => Math.abs(avgPast - rs[s])));
    const winners = sv.filter((v) => v.rWinPred === v.rWinReal).length;
    const swingRight = SWING.filter((s) => states[s].rWinPred === states[s].rWinReal).length;
    const ev = (pick) => STATES.reduce((a, s) => a + (pick(states[s]) ? EV24[s] : 0), 0);
    const posterior = {}; for (const p of prior) posterior[p.key] = mean(keep.map((id) => draws[id].theta[p.key]));
    folds.push({ held, train, facts: ELECTIONS[held], states, national: nat, mae: mean(sv.map((v) => v.absErr)), naiveNoChange: naive0, naiveUniform: naiveU, corr, winners, swingRight, evR: ev((v) => v.rWinPred), evRreal: ev((v) => v.rWinReal), coverage: sv.filter((v) => v.inBand).length / sv.length, posterior });
    const f = (x) => (x * 100).toFixed(1);
    console.log(`held out ${held}: national swing to GOP ${f(nat.p50)} [${f(nat.p10)}–${f(nat.p90)}] real ${f(nat.real)} | state swing MAE ${f(folds.at(-1).mae)} pts (no-change ${f(naive0)}, uniform ${f(naiveU)}) | corr ${corr.toFixed(2)} | winners ${winners}/51, swing states ${swingRight}/7 | GOP EV ${folds.at(-1).evR} (real ${folds.at(-1).evRreal}) | in band ${sv.filter((v) => v.inBand).length}/51`);
  }
  // honest bands: widen by the state-swing error seen in the OTHER folds
  for (const f of folds) {
    const others = folds.filter((g) => g !== f).flatMap((g) => Object.values(g.states).map((v) => v.p50 - v.real));
    const sd = Math.sqrt(others.reduce((a, r) => a + r * r, 0) / others.length);
    for (const v of Object.values(f.states)) { const half = Math.sqrt(((v.p90 - v.p10) / 2) ** 2 + (1.28 * sd) ** 2); v.cal = { lo: v.p50 - half, hi: v.p50 + half, inBand: v.real >= v.p50 - half && v.real <= v.p50 + half }; }
    f.coverageHonest = Object.values(f.states).filter((v) => v.cal.inBand).length / 51;
    const nsd = Math.sqrt(folds.filter((g) => g !== f).reduce((a, g) => a + (g.national.p50 - g.national.real) ** 2, 0) / (folds.length - 1));
    const nh = Math.sqrt(((f.national.p90 - f.national.p10) / 2) ** 2 + (1.28 * nsd) ** 2);
    f.national.cal = { lo: f.national.p50 - nh, hi: f.national.p50 + nh, inBand: Math.abs(f.national.real - f.national.p50) <= nh };
    console.log(`  ${f.held}: honest band covers ${(f.coverageHonest * 100).toFixed(0)}% of states; national ${(f.national.cal.lo * 100).toFixed(1)}…${(f.national.cal.hi * 100).toFixed(1)} ${f.national.cal.inBand ? 'in' : 'MISS'}`);
  }
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const summary = {
    blind2024: (({ national, mae, naiveNoChange, naiveUniform, corr, winners, swingRight, evR, evRreal, coverage, coverageHonest, posterior }) => ({ national, mae, naiveNoChange, naiveUniform, corr, winners, swingRight, evR, evRreal, coverage, coverageHonest, posterior }))(folds.find((f) => f.held === 2024)),
    allFolds: { mae: mean(folds.map((f) => f.mae)), naiveNoChange: mean(folds.map((f) => f.naiveNoChange)), naiveUniform: mean(folds.map((f) => f.naiveUniform)), natDirectionRight: folds.filter((f) => Math.sign(f.national.p50) === Math.sign(f.national.real)).length, natAbsErr: mean(folds.map((f) => Math.abs(f.national.p50 - f.national.real))), coverage: mean(folds.map((f) => f.coverage)), coverageHonest: mean(folds.map((f) => f.coverageHonest)), winners: mean(folds.map((f) => f.winners)) },
  };
  console.log('SUMMARY', JSON.stringify(summary));
  writeJSON('data/results/president_test.json', { created: new Date().toISOString(), draws: DRAWS, prior, years: YEARS, facts: ELECTIONS, folds, summary, source: REAL.source });
  console.log(`total ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
