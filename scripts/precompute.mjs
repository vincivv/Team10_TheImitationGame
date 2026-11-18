// Heavy offline runs: strategy search (all CPU cores, common random numbers), many futures for the
// named plans, PRIM breakpoints, signposts, twin attribution ("who did the plan push out?"),
// which parts of the moving world drive the result, and stress tests.
// Run: node scripts/precompute.mjs [streaming|election|all]
import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { world, writeJSON, readJSON } from './lib.mjs';
import { simulate } from '../engine/core.js';
import { runFutures, stats, lhs, mapSample } from '../engine/futures.js';
import { grid, searchStrategies, prim } from '../engine/decide.js';
import { envKeys } from '../engine/environment.js';
import { makeRng, mix } from '../engine/rng.js';
import { ageBucket } from '../engine/population.js';
import { streaming } from '../packs/streaming.js';
import { election } from '../packs/election.js';

const PACKS = { streaming, election };
const QUICK = !!process.env.QUICK; // smoke-test mode: tiny grid and few futures, writes to data/results/quick_*
function loadInputs() {
  streaming.playbook = readJSON('data/playbooks/rivio.json');
  streaming.headlines = readJSON('data/playbooks/headlines.json');
  election.playbook = readJSON('data/playbooks/opponent.json');
  const cal = readJSON('data/calibration.json');
  if (cal) Object.assign(streaming.defaultParams, cal.mean);
  return cal;
}
const worldFor = (packId, n) => (packId === 'election' ? world(100000, { filter: election.filter }) : world(n));


async function parallelSearch(packId, n, strategies, opts) {
  const CORES = Math.max(1, os.cpus().length - 1);
  const tagged = strategies.map((s, i) => ({ ...s, __i: i }));
  const parts = await Promise.all(Array.from({ length: CORES }, (_, c) => new Promise((res, rej) => {
    const wk = new Worker(new URL(import.meta.url), { workerData: { packId, n, strategies: tagged.filter((_, i) => i % CORES === c), opts } });
    wk.on('message', res); wk.on('error', rej);
  })));
  const rows = parts.flat().map((r) => { const { __i, ...levers } = r.levers; return { ...r, levers }; });
  rows.sort((a, b) => b.score - a.score);
  return rows;
}

const r2 = (x) => Math.round(x * 100) / 100;
const lite = (fut) => ({ fans: fut.fans, summaries: fut.summaries, X: fut.X.map((x) => Array.from(x, r2)), params: fut.params });

function signpost(values, bad) {
  // best single threshold on an early indicator (max Youden's J); high values = bad
  const pts = values.map((v, i) => [v, bad[i]]).sort((a, b) => a[0] - b[0]);
  const P = bad.filter(Boolean).length, N = bad.length - P;
  if (!P || !N) return null;
  let best = null, tp = P, fp = N;
  for (let k = 0; k < pts.length; k++) {
    const j = tp / P - fp / N;
    if (!best || j > best.j) best = { threshold: pts[k][0], j, hit: tp / P, false: fp / N };
    if (pts[k][1]) tp--; else fp--;
  }
  return best;
}
// Try several early indicators (people and environment) in both directions; keep the most informative.
function bestSignpost(candidates, bad) {
  let best = null;
  for (const c of candidates) {
    for (const dir of [1, -1]) {
      const s = signpost(c.values.map((v) => dir * v), bad);
      if (s && (!best || s.j > best.j)) best = { ...s, threshold: dir * s.threshold, dir, key: c.key, label: c.label, unit: c.unit };
    }
  }
  return best;
}

// Spearman rank correlation
function spearman(a, b) {
  const rank = (v) => { const o = v.map((x, i) => [x, i]).sort((p, q) => p[0] - q[0]); const r = new Array(v.length); o.forEach(([, i], k) => (r[i] = k)); return r; };
  const ra = rank(a), rb = rank(b), n = a.length, ma = (n - 1) / 2;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { num += (ra[i] - ma) * (rb[i] - ma); da += (ra[i] - ma) ** 2; db += (rb[i] - ma) ** 2; }
  return da && db ? num / Math.sqrt(da * db) : 0;
}

// Which features of the realized environment path move the plan's gain?
function envDrivers(runs, gain, features) {
  return features.map((f) => ({ key: f.key, label: f.label, rho: spearman(runs.map((r) => f.of(r)), gain) }))
    .sort((a, b) => Math.abs(b.rho) - Math.abs(a.rho));
}

async function main() {
  const which = process.argv[2] || 'all';
  const cal = loadInputs();
  if (which === 'streaming' || which === 'all') await doStreaming(cal);
  if (which === 'election' || which === 'all') await doElection();
}

async function doStreaming(cal) {
  const posterior = cal?.posterior || null;
  const wS = 10000, wB = world(20000);
  const t0 = Date.now();
  const noHike = { stdNew: 12.99, adsNew: 6.99, premPolicy: 'hold' };
  const space = {
    stdNew: [12.99, 13.99, 14.49, 14.99, 15.49, 15.99, 16.99, 17.99, 18.99, 19.99], premPolicy: ['follow', 'hold'], adsNew: [6.99, 7.99],
    framing: ['none', 'reason'], grandfather: ['none', 'tenure2y'], saveOffer: ['none', 'targeted', 'downgrade', 'ladder'], contentDrop: ['none', 'week3'],
  };
  const strategies = QUICK ? grid({ ...space, stdNew: [12.99, 15.99], framing: ['none'], grandfather: ['none'], contentDrop: ['none'] }) : grid(space);
  const FS = QUICK ? 4 : 24;
  console.log(`streaming: ${strategies.length} strategies × ${FS} futures on all cores`);
  const results = await parallelSearch('streaming', wS, strategies, { nFutures: FS, seed: 31 });
  console.log(`  search done ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  const isBase = (l) => l.stdNew === 12.99 && l.adsNew === 6.99 && l.premPolicy === 'hold' && l.framing === 'none' && l.grandfather === 'none' && l.saveOffer === 'none' && l.contentDrop === 'none';
  const baseRow = results.find((r) => isBase(r.levers));
  // The backtests only cover hikes up to +$3; bigger hikes are extrapolation.
  const CAL_MAX = 15.99;
  const inRange = (r) => r.levers.stdNew <= CAL_MAX + 1e-9;
  const best = results.find(inRange), bestAny = results[0];
  const named = [
    { name: 'Do nothing', levers: noHike },
    { name: '+$2 Standard', levers: { stdNew: 14.99 } },
    { name: '+$3 Standard', levers: { stdNew: 15.99 } },
    { name: '+$3 with a tentpole show', levers: { stdNew: 15.99, contentDrop: 'week3' } },
    { name: '+$3 with save-offer credits', levers: { stdNew: 15.99, saveOffer: 'targeted' } },
    { name: '+$3 with an ad-plan offer', levers: { stdNew: 15.99, saveOffer: 'downgrade' } },
    ...(inRange(bestAny) ? [] : [{ name: 'Search top (beyond tested range)', levers: bestAny.levers, extrapolated: true }]),
    { name: 'Engine pick', levers: best.levers },
  ];
  const F = QUICK ? 20 : 160;
  const detail = named.map((p) => {
    const fut = runFutures(streaming, wB, { ...streaming.defaultLevers, ...p.levers }, { nFutures: F, seed: 97, posterior, keepRuns: true });
    const out = { ...p, levers: { ...streaming.defaultLevers, ...p.levers }, ...lite(fut) };
    out.actorSamples = fut.runs.slice(0, 6).map((r) => r.actorLog);
    out.stats = Object.fromEntries([...streaming.summaryMetrics, 'offerDowngrades', 'saves'].map((k) => [k, stats(fut.summaries.map((s) => s[k] || 0))]));
    out.early = fut.runs.map((r) => ({ churnM1: r.summary.months[0], press1: r.series[0].press, buzz3: r.series[2].buzz, econ4: r.series[3].econ, cancel2: r.series[1].cancelRate }));
    out._runs = fut.runs;
    return out;
  });
  const base = detail[0];
  for (const d of detail) {
    d.gain = d.summaries.map((s, f) => s.year1 - base.summaries[f].year1);
    d.gainStats = stats(d.gain);
    d.pBeatsNoHike = d.gain.filter((g) => g > 0).length / d.gain.length;
  }
  console.log(`  named plans done ${((Date.now() - t0) / 1000).toFixed(0)}s`);

  // ---- breakpoints + signpost for the engine's pick ----
  const pick = detail[detail.length - 1];
  let bad = pick.gain.map((g) => g < 0);
  let badDef = 'earns less in year 1 than not raising prices';
  if (bad.filter(Boolean).length < F * 0.08) {
    const cut = [...pick.gain].sort((a, b) => a - b)[Math.floor(F * 0.2)];
    bad = pick.gain.map((g) => g <= cut); badDef = 'worst 20% of futures for year-1 gain';
  }
  const box = prim(pick.X, bad);
  const sp = bestSignpost([
    { key: 'churnM1', label: 'month-1 churn', unit: 'pct', values: pick.early.map((e) => e.churnM1) },
    { key: 'cancel2', label: 'week-2 cancellations', unit: 'pct', values: pick.early.map((e) => e.cancel2) },
    { key: 'buzz3', label: 'week-3 social buzz', unit: 'idx', values: pick.early.map((e) => e.buzz3) },
    { key: 'econ4', label: 'week-4 budget stress', unit: 'idx', values: pick.early.map((e) => e.econ4) },
  ], bad);

  // ---- which parts of the moving world drive the pick's gain? ----
  const avg = (r, k) => r.series.reduce((a, x) => a + x[k], 0) / r.series.length;
  const drivers = envDrivers(pick._runs, pick.gain, [
    { key: 'econ', label: 'Average budget stress', of: (r) => avg(r, 'econ') },
    { key: 'buzz', label: 'Peak social buzz', of: (r) => Math.max(...r.series.map((x) => x.buzz)) },
    { key: 'press', label: 'Peak press heat', of: (r) => Math.max(...r.series.map((x) => x.press)) },
    { key: 'newsLoad', label: 'Average outside-news crowding', of: (r) => avg(r, 'newsLoad') },
    { key: 'industry', label: 'Other streamers’ price rises', of: (r) => r.series[r.series.length - 1].industry },
    { key: 'slateS', label: 'Streamly catalog buzz', of: (r) => avg(r, 'slateS') },
    { key: 'slateR', label: 'Rivio catalog buzz', of: (r) => avg(r, 'slateR') },
    { key: 'rivalPrice', label: 'Rivio’s price at week 12', of: (r) => r.series[r.series.length - 1].rivalPrice },
  ]);

  // ---- twin attribution: who did the pick push out, versus who would have left anyway? ----
  const K = QUICK ? 4 : 40;
  const U = streaming.uncertainties, X = lhs(K, U.length, makeRng(mix(77, 404)));
  const n = wB.n;
  const pushed = new Float64Array(n), anyway = new Float64Array(n), keptBy = new Float64Array(n), toRival = new Float64Array(n);
  let d0 = null;
  for (let f = 0; f < K; f++) {
    const params = { ...(posterior ? posterior[f % posterior.length] : {}), ...mapSample(U, X[f]) };
    const seed = mix(77, f);
    const a = simulate(streaming, wB, { levers: { ...streaming.defaultLevers, ...pick.levers }, params, seed, keepCtx: true }).ctx;
    const b = simulate(streaming, wB, { levers: { ...streaming.defaultLevers, ...noHike }, params, seed, keepCtx: true }).ctx;
    d0 = a.data;
    for (let i = 0; i < n; i++) {
      const la = a.state.everCancel[i], lb = b.state.everCancel[i];
      if (la && !lb) { pushed[i]++; if (a.state.s[i] === a.T + 1) toRival[i]++; } else if (la && lb) anyway[i]++; else if (!la && lb) keptBy[i]++;
    }
  }
  const wt = d0.weight;
  let W = 0, Wp = 0, Wa = 0, Wk = 0, Wr = 0;
  for (let i = 0; i < n; i++) { W += wt[i]; Wp += wt[i] * pushed[i] / K; Wa += wt[i] * anyway[i] / K; Wk += wt[i] * keptBy[i] / K; Wr += wt[i] * toRival[i] / K; }
  const order = Array.from({ length: n }, (_, i) => i).sort((p, q) => pushed[q] - pushed[p]);
  let cumW = 0, cumP = 0, top10 = 0;
  for (const i of order) { cumW += wt[i]; cumP += wt[i] * pushed[i] / K; if (cumW <= 0.1 * W) top10 = cumP; }
  const segOf = (i) => ({
    age: ['18-34', '35-54', '55+'][ageBucket(wB.age[i])],
    income: wB.income[i] < 50000 ? 'under $50K' : wB.income[i] < 110000 ? '$50-110K' : 'over $110K',
    type: ['loyal', 'content rotator', 'serial churner'][d0.type[i]],
    kids: wB.kids[i] ? 'kids at home' : 'no kids',
  });
  const segAcc = {};
  for (let i = 0; i < n; i++) {
    for (const [dim, v] of Object.entries(segOf(i))) {
      const k = `${dim}|${v}`;
      const s = (segAcc[k] = segAcc[k] || { dim, val: v, w: 0, pushed: 0, anyway: 0 });
      s.w += wt[i]; s.pushed += wt[i] * pushed[i] / K; s.anyway += wt[i] * anyway[i] / K;
    }
  }
  const dimTot = {}; for (const s of Object.values(segAcc)) dimTot[s.dim] = (dimTot[s.dim] || 0) + s.w;
  const segments = Object.values(segAcc).map((s) => ({ dim: s.dim, val: s.val, share: s.w / dimTot[s.dim], pushed: s.pushed / s.w, anyway: s.anyway / s.w }));
  const scale = 1e7 / W;
  const attribution = {
    futures: K, pushedOut: Wp * scale, wouldLeaveAnyway: Wa * scale, keptByPlan: Wk * scale, pushedToRivio: Wr * scale,
    top10Share: Wp ? top10 / Wp : 0,
  };
  console.log(`  attribution done ${((Date.now() - t0) / 1000).toFixed(0)}s`, JSON.stringify(attribution));

  // ---- stress tests: same plans, harsher worlds; does the verdict flip? ----
  const wT = world(12000);
  const P0 = streaming.defaultParams;
  const scenarios = [
    { key: 'base', name: 'As fitted', over: {} },
    { key: 'wom3', name: 'Word of mouth ×3', over: { aSocial: P0.aSocial * 3, contagionK: P0.contagionK * 3 } },
    { key: 'wom6', name: 'Word of mouth ×6', over: { aSocial: P0.aSocial * 6, contagionK: P0.contagionK * 6 } },
    { key: 'viral', name: 'Backlash goes viral', over: { virality: 3, aBuzz: P0.aBuzz * 5, contagionK: P0.contagionK * 2 } },
    { key: 'recession', name: 'Recession starts in week 1', over: { econStart: 1.2, downturnRisk: 1 } },
    { key: 'vacuum', name: 'Slow news week (nothing crowds the story out)', over: { newsMu: 0 } },
    { key: 'everyone', name: 'Every streamer hikes too', over: { industryP: 0.35 } },
    { key: 'altfit', name: 'Rivio is a near-perfect substitute', over: { altFit: 0.9 } },
  ];
  const SF = QUICK ? 6 : 40;
  const stressPlans = detail.filter((d) => !d.extrapolated && d.name !== 'Do nothing');
  const stress = scenarios.map((sc) => {
    const runPlan = (lev) => runFutures(streaming, wT, { ...streaming.defaultLevers, ...lev }, { nFutures: SF, seed: 55, posterior, overrides: sc.over }).summaries;
    const b = runPlan(noHike);
    const plans = stressPlans.map((p) => {
      const s = runPlan(p.levers);
      const g = s.map((x, f) => x.year1 - b[f].year1);
      return { name: p.name, gain: stats(g), pBeats: g.filter((x) => x > 0).length / g.length, lost: stats(s.map((x) => x.subsLost)).p50 };
    });
    const ranked = [...plans].sort((a, b2) => b2.gain.p50 - a.gain.p50);
    return { ...sc, plans, best: ranked[0].name, baseLost: stats(b.map((x) => x.subsLost)).p50 };
  });
  const baseBest = stress[0].best;
  for (const s of stress) {
    const pk = s.plans.find((p) => p.name === 'Engine pick');
    s.flips = [];
    if (s.best !== baseBest) s.flips.push(`best plan becomes “${s.best}”`);
    if (pk && pk.gain.p50 < 0) s.flips.push('the engine pick loses money');
    for (const p of s.plans) if (p.pBeats < 0.5) s.flips.push(`“${p.name}” no longer beats doing nothing`);
  }
  console.log(`  stress done ${((Date.now() - t0) / 1000).toFixed(0)}s`, stress.map((s) => `${s.key}: best ${s.best}`).join(' | '));

  for (const d of detail) delete d._runs;
  writeJSON(QUICK ? 'data/results/quick_streaming.json' : 'data/results/streaming.json', {
    created: new Date().toISOString(), nSearch: wS, nDetail: wB.n, futuresPerStrategy: FS, futuresDetail: F,
    space, calibratedMax: CAL_MAX, top: results.slice(0, 25).map((r) => ({ ...r, extrapolated: !inRange(r) })), topInRange: results.filter(inRange).slice(0, 10), base: baseRow,
    all: results.map((r) => ({ levers: r.levers, mean: r.objective.mean, p10: r.objective.p10, score: r.score, subsLost: r.metrics.subsLost.mean, peakChurn: r.metrics.peakChurn.mean })),
    detail, envKeys: envKeys(streaming),
    breakpoints: { badDef, box, dims: streaming.uncertainties.map((u) => ({ key: u.key, label: u.label, lo: u.lo, hi: u.hi, choices: u.choices })) },
    signpost: sp, drivers, attribution, segments, stress,
  });
  console.log('streaming done', ((Date.now() - t0) / 1000).toFixed(0) + 's', 'best', JSON.stringify(best.levers), (best.objective.mean / 1e6).toFixed(0) + 'M', 'P(beats)', pick.pBeatsNoHike, 'prim', JSON.stringify(box?.restricted), 'signpost', JSON.stringify(sp));
}

async function doElection() {
  const w = worldFor('election');
  const t0 = Date.now();
  const space = { focus: ['economy', 'healthcare', 'education', 'immigration', 'safety'], tone: ['positive', 'contrast', 'attack'], budget: ['tv', 'balanced', 'digital', 'field'], canvass: ['base', 'persuadables', 'none'], debate: ['accept', 'decline'] };
  const strategies = QUICK ? grid({ ...space, focus: ['economy', 'healthcare'], budget: ['tv'] }) : grid(space);
  const FS = QUICK ? 4 : 32;
  console.log(`election: ${strategies.length} strategies × ${FS} futures, ${w.n} voters`);
  const results = await parallelSearch('election', 0, strategies, { nFutures: FS, seed: 41 });
  const best = results[0];
  const named = [
    { name: 'Default playbook', levers: election.defaultLevers },
    { name: 'Go negative', levers: { ...election.defaultLevers, tone: 'attack' } },
    { name: 'Ground game', levers: { ...election.defaultLevers, budget: 'field', canvass: 'base' } },
    { name: 'Engine pick', levers: best.levers },
  ];
  const F = QUICK ? 20 : 200;
  const detail = named.map((p) => {
    const fut = runFutures(election, w, p.levers, { nFutures: F, seed: 99, keepRuns: true });
    const out = { ...p, ...lite(fut) };
    out.stats = Object.fromEntries(election.summaryMetrics.map((k) => [k, stats(fut.summaries.map((s) => s[k]))]));
    out.winProb = fut.summaries.filter((s) => s.winA).length / F;
    out.actorSamples = fut.runs.slice(0, 6).map((r) => r.actorLog);
    out.early = fut.runs.map((r) => ({ poll6: r.series[5].pollA - r.series[5].pollB, mood6: r.series[5].mood, enth6: r.series[5].enthGap }));
    out._runs = fut.runs;
    return out;
  });
  const pick = detail[detail.length - 1];
  const bad = pick.summaries.map((s) => !s.winA);
  const box = prim(pick.X, bad);
  const sp = bestSignpost([
    { key: 'poll6', label: 'Ortiz’s week-6 poll lead', unit: 'pts', values: pick.early.map((e) => e.poll6) },
    { key: 'mood6', label: 'week-6 national mood', unit: 'pts', values: pick.early.map((e) => e.mood6) },
    { key: 'enth6', label: 'week-6 enthusiasm gap', unit: 'idx', values: pick.early.map((e) => e.enth6) },
  ], bad);
  const margin = pick.summaries.map((s) => s.margin);
  const ISS = ['economy', 'healthcare', 'education', 'immigration', 'safety'];
  const fi = ISS.indexOf(pick.levers.focus);
  const drivers = envDrivers(pick._runs, margin, [
    { key: 'moodDrift', label: 'How far the national mood drifted', of: (r) => r.series[r.series.length - 1].mood - r.series[0].mood },
    { key: 'enthGap', label: 'Late enthusiasm gap', of: (r) => r.series[r.series.length - 1].enthGap },
    { key: 'salOwn', label: `Salience of Ortiz’s issue (${pick.levers.focus})`, of: (r) => r.series.reduce((a, x) => a + x.salience[fi], 0) / r.series.length },
    { key: 'salImm', label: 'Salience of immigration + safety', of: (r) => r.series.reduce((a, x) => a + x.salience[3] + x.salience[4], 0) / r.series.length },
    { key: 'heat', label: 'Average media heat', of: (r) => r.series.reduce((a, x) => a + x.heat, 0) / r.series.length },
    { key: 'newsLoad', label: 'Average outside-news crowding', of: (r) => r.series.reduce((a, x) => a + x.newsLoad, 0) / r.series.length },
  ]);
  const scenarios = [
    { key: 'base', name: 'As modelled', over: {} },
    { key: 'volatile', name: 'National mood swings fast', over: { moodVol: 0.6 } },
    { key: 'ads', name: 'Ads work twice as well', over: { adMult: 2 } },
    { key: 'lowturn', name: 'Low-turnout year', over: { turnoutEnv: 0.88 } },
    { key: 'scandalA', name: 'Scandal hits Ortiz', over: { scandal: 'A' } },
  ];
  const SF = QUICK ? 6 : 80;
  const stress = scenarios.map((sc) => {
    const plans = named.map((p) => {
      const s = runFutures(election, w, p.levers, { nFutures: SF, seed: 57, overrides: sc.over }).summaries;
      return { name: p.name, win: s.filter((x) => x.winA).length / s.length, share: stats(s.map((x) => x.shareA)).p50 };
    });
    const ranked = [...plans].sort((a, b) => b.win - a.win);
    return { ...sc, plans, best: ranked[0].name };
  });
  for (const s of stress) { s.flips = []; if (s.best !== stress[0].best) s.flips.push(`best plan becomes “${s.best}”`); }
  for (const d of detail) delete d._runs;
  writeJSON(QUICK ? 'data/results/quick_election.json' : 'data/results/election.json', {
    created: new Date().toISOString(), n: w.n, futuresPerStrategy: FS, futuresDetail: F, space, envKeys: envKeys(election),
    top: results.slice(0, 25), all: results.map((r) => ({ levers: r.levers, mean: r.objective.mean, win: r.metrics.winA.mean, margin: r.metrics.margin.mean })),
    detail, breakpoints: { badDef: 'Ortiz loses', box, dims: election.uncertainties.map((u) => ({ key: u.key, label: u.label, lo: u.lo, hi: u.hi, choices: u.choices })) },
    signpost: sp, drivers, stress,
  });
  console.log('election done', ((Date.now() - t0) / 1000).toFixed(0) + 's', 'best', JSON.stringify(best.levers), 'win', best.metrics.winA.mean.toFixed(2), detail.map((d) => `${d.name}: ${(d.winProb * 100).toFixed(0)}%`).join(' | '), 'prim', JSON.stringify(box?.restricted), 'sp', JSON.stringify(sp));
}

// ---------------- worker: evaluate a slice of the strategy grid ----------------
if (!isMainThread) {
  const { packId, n, strategies, opts } = workerData;
  const cal = loadInputs();
  const w = worldFor(packId, n);
  const rows = searchStrategies(PACKS[packId], w, strategies, { ...opts, posterior: packId === 'streaming' ? cal?.posterior : null });
  parentPort.postMessage(rows.map((r) => ({ ...r, i: r.levers.__i })));
} else {
  await main();
}
