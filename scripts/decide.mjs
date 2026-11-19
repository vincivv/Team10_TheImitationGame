// Decision run: builds a rule-based short list from the strategy search, confirms it on fresh
// futures, then adds stress tests, retention twins and failure patterns for the cockpit.
// Run after precompute: npm run decide      Quick test: QUICK=1 npm run decide
import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { world, readJSON, writeJSON } from './lib.mjs';
import { simulate } from '../engine/core.js';
import { lhs, mapSample } from '../engine/futures.js';
import { prim } from '../engine/decide.js';
import { makeRng, mix, clamp } from '../engine/rng.js';
import { decide, limitsFromConfig, optionsFromConfig, compactBox, factorStability, bestSignal, quantileOf, rolloutPlan, decisionNarrative } from '../engine/decision.js';
import { streaming } from '../packs/streaming.js';

const pack = streaming, D = pack.decision;
const QUICK = !!process.env.QUICK;
const config = readJSON('data/decision_config.json');
const cal = readJSON('data/calibration.json');
if (cal) Object.assign(pack.defaultParams, cal.mean);
pack.playbook = readJSON('data/playbooks/rivio.json');
pack.headlines = readJSON('data/playbooks/headlines.json');
const posterior = cal?.posterior || [{}];
const R = { ...config.run, ...(QUICK ? { futures: 40, stress_futures: 6, retention_futures: 4 } : {}) };
const fullLevers = (l) => ({ ...pack.defaultLevers, ...l });
const leverKey = (l) => { const f = fullLevers(l); return pack.levers.map((x) => f[x.key]).join('|'); };
const futureParams = (X, f, over = {}) => ({ ...posterior[f % posterior.length], ...mapSample(pack.uncertainties, X[f]), ...over });

// ---------------- worker tasks ----------------
const worlds = {};
const getWorld = (n) => (worlds[n] ||= world(n));

function confirmTask({ start, end, plans, baseline, X }) {
  const w = getWorld(R.households), out = [];
  for (let f = start; f < end; f++) {
    const params = futureParams(X, f), seed = mix(R.seed, f);
    const base = simulate(pack, w, { levers: fullLevers(baseline), params, seed }).summary;
    const row = { f, base: { value: D.value(base), extended: D.extended(base) }, plans: [] };
    for (const p of plans) {
      const r = simulate(pack, w, { levers: p.levers, params, seed });
      row.plans.push({ value: D.value(r.summary) - row.base.value, harm: D.harm(r.summary, base), extended: D.extended(r.summary) - row.base.extended, rival: D.rivalPath(r.actorLog), signals: D.signals(r).map((s) => s.value) });
    }
    out.push(row);
  }
  return out;
}

function stressTask({ scenario, start, end, plans, baseline, X }) {
  const w = getWorld(R.stress_households), out = [];
  for (let f = start; f < end; f++) {
    const params = futureParams(X, f, scenario.over), seed = mix(R.stress_seed, f);
    const base = simulate(pack, w, { levers: fullLevers(baseline), params, seed }).summary;
    out.push({ f, baseValue: D.value(base), plans: plans.map((p) => { const s = simulate(pack, w, { levers: p.levers, params, seed }).summary; return { value: D.value(s) - D.value(base), harm: D.harm(s, base) }; }) });
  }
  return { key: scenario.key, rows: out };
}

function segmentTotals(ctx, twin) {
  const n = D.segments.length, t = Array.from({ length: n }, () => ({ households: 0, lost: 0, paid: 0, pushed: 0 })), k = ctx.wscale;
  for (let i = 0; i < ctx.n; i++) {
    const s = t[D.segment(ctx, i)], w = ctx.data.weight[i] * k, o = D.outcome(ctx, i);
    s.households += w; s.paid += w * o.paid;
    if (o.lost) s.lost += w;
    if (twin && o.left && !D.outcome(twin, i).left) s.pushed += w;
  }
  const all = t.reduce((a, s) => a + s.households, 0), fixed = D.fixedCost(ctx);
  return t.map((s) => ({ households: s.households, churn: s.lost / s.households, value: s.paid - (fixed * s.households) / all, pushed: s.pushed }));
}

function retentionTask({ f, levers, baseline, X }) {
  const w = getWorld(R.households), params = futureParams(X, f), seed = mix(R.retention_seed, f);
  const run = (l) => simulate(pack, w, { levers: fullLevers(l), params, seed, keepCtx: true }).ctx;
  const twin = run(baseline), off = { ...levers, ...D.noRetention };
  const out = { f, twin: segmentTotals(twin), planned: segmentTotals(run(levers), twin), off: segmentTotals(run(off), twin), actions: {} };
  for (const a of D.actions) out.actions[a.id] = segmentTotals(run({ ...off, ...a.levers }), twin);
  return out;
}

// ---------------- main ----------------
function runPool(jobs, onDone) {
  const n = Math.min(jobs.length, Math.max(1, os.cpus().length - 1)), results = new Array(jobs.length);
  let next = 0, done = 0;
  return new Promise((resolve, reject) => {
    const workers = Array.from({ length: n }, () => new Worker(new URL(import.meta.url), { env: process.env }));
    const give = (w) => { if (next < jobs.length) { const id = next++; w.postMessage({ id, ...jobs[id] }); } };
    workers.forEach((w) => {
      w.on('error', reject);
      w.on('message', ({ id, result }) => {
        results[id] = result; done++; onDone?.(done, jobs.length);
        if (done === jobs.length) { workers.forEach((x) => x.terminate()); resolve(results); } else give(w);
      });
      give(w);
    });
  });
}

const chunks = (n, size) => Array.from({ length: Math.ceil(n / size) }, (_, i) => [i * size, Math.min(n, (i + 1) * size)]);
const round = (v, d = 0) => { const m = 10 ** d; return Math.round(v * m) / m; };
const progress = (label) => (d, n) => { if (d === n || d % Math.max(1, Math.floor(n / 5)) === 0) console.log(`  ${label}: ${d}/${n}`); };

function buildShortlist(res) {
  const isBase = (l) => leverKey(l) === leverKey(D.baseline);
  const rows = res.all.filter((r) => !isBase(r.levers) && r.levers.stdNew <= D.maxTestedPrice + 1e-9).sort((a, b) => b.score - a.score);
  const base = res.all.find((r) => isBase(r.levers));
  const list = [];
  const add = (levers, name, why) => {
    const key = leverKey(levers), hit = list.find((p) => p.key === key);
    if (hit) hit.why.push(why); else list.push({ key, id: `P${list.length + 1}`, name, levers: fullLevers(levers), description: D.describe(fullLevers(levers)), why: [why] });
  };
  for (const d of res.detail) if (d.name !== 'Do nothing' && !d.extrapolated) add(d.levers, d.name === 'Engine pick' ? 'Top search plan' : d.name, 'Named plan');
  rows.slice(0, R.search_ties).forEach((r, i) => add(r.levers, D.shortName(fullLevers(r.levers)), i ? 'Near-tie in the search' : 'Top of the search'));
  const safest = [...rows.slice(0, R.safest_from_top)].sort((a, b) => a.subsLost - b.subsLost)[0];
  add(safest.levers, D.shortName(fullLevers(safest.levers)), `Lowest subscriber loss among the top ${R.safest_from_top}`);
  return { plans: list.map(({ key, ...p }) => p), inRange: rows.length, searchBaseMean: base?.mean ?? null };
}

function boxText(box, dims) {
  if (!box) return [];
  return box.restricted.map((r) => {
    const d = dims[r.j];
    if (d.choices) {
      const hit = new Set(); for (let u = r.lo + 1e-6; u < r.hi; u += 0.01) hit.add(d.choices[Math.min(d.choices.length - 1, Math.floor(u * d.choices.length))]);
      return hit.size === d.choices.length ? null : `${d.label} is ${[...hit].join(' or ')}`;
    }
    const lo = d.lo + (d.hi - d.lo) * r.lo, hi = d.lo + (d.hi - d.lo) * r.hi;
    if (r.lo <= 0.001) return `${d.label} is below ${hi.toFixed(2)}`;
    if (r.hi >= 0.999) return `${d.label} is above ${lo.toFixed(2)}`;
    return `${d.label} is between ${lo.toFixed(2)} and ${hi.toFixed(2)}`;
  }).filter(Boolean);
}

function retentionSummary(rows, plan) {
  const seg = D.segments.map((name, s) => {
    const each = (fn) => rows.map(fn), mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, q = (a, p) => quantileOf([...a].sort((x, y) => x - y), p);
    const households = mean(each((r) => r.planned[s].households));
    const actions = D.actions.map((a) => {
      const reduced = each((r) => (r.off[s].churn - r.actions[a.id][s].churn) * 100);
      const net = each((r) => (r.actions[a.id][s].value - r.off[s].value) / r.off[s].households);
      return { id: a.id, label: a.label, churnReducedPts: round(mean(reduced), 3), churnReducedP10: round(q(reduced, 0.1), 3), churnReducedP90: round(q(reduced, 0.9), 3), netValuePerHousehold: round(mean(net), 3), netValueP10: round(q(net, 0.1), 3), netValueP90: round(q(net, 0.9), 3), netValueTotal: round(mean(net) * households) };
    }).sort((a, b) => b.netValuePerHousehold - a.netValuePerHousehold);
    return { name, households: round(households), churnPct: round(mean(each((r) => r.planned[s].churn)) * 100, 3), extraChurnPts: round(mean(each((r) => (r.planned[s].churn - r.twin[s].churn) * 100)), 3), pushedOut: round(mean(each((r) => r.planned[s].pushed))), actions };
  });
  const total = seg.reduce((a, s) => a + s.pushedOut, 0);
  seg.forEach((s) => { s.shareOfPushedOut = total ? round(s.pushedOut / total, 4) : 0; });
  return { planId: plan.id, planName: plan.name, futures: rows.length, segments: seg.sort((a, b) => b.pushedOut - a.pushedOut), pushedOutTotal: round(total) };
}

async function main() {
  const t0 = Date.now();
  const res = readJSON('data/results/streaming.json');
  if (!res) throw new Error('Run npm run precompute first: data/results/streaming.json is missing.');
  const crossval = readJSON('data/results/crossval_netflix.json');
  const { plans, inRange } = buildShortlist(res);
  const baseline = fullLevers(D.baseline);
  const U = pack.uncertainties, n = R.futures;
  const toPlain = (rows) => rows.map((x) => Array.from(x));
  const X = toPlain(lhs(n, U.length, makeRng(mix(R.seed, 404))));
  console.log(`decision run: ${plans.length} plans + no change × ${n} futures, ${R.households.toLocaleString()} households`);

  const conf = (await runPool(chunks(n, 10).map(([start, end]) => ({ kind: 'confirm', data: { start, end, plans, baseline, X } })), progress('confirmation'))).flat().sort((a, b) => a.f - b.f);
  const tConfirm = (Date.now() - t0) / 1000;
  const baseValue = conf.map((r) => round(r.base.value));
  const output = plans.map((p, k) => ({
    ...p, value: conf.map((r) => round(r.plans[k].value)), harm: conf.map((r) => round(r.plans[k].harm, 4)),
    extended: conf.map((r) => round(r.plans[k].extended)), rival: conf.map((r) => r.plans[k].rival),
  }));
  // The plain version of each plan: same Standard price, nothing else changed (used to show what the extras buy).
  for (const p of output) { const q = output.find((x) => leverKey(x.levers) === leverKey({ stdNew: p.levers.stdNew })); p.plainId = q && q.id !== p.id ? q.id : null; }

  // Sampled inputs plus the fitted parameters that also differ across futures, all scaled to 0..1.
  const prior = cal?.prior || [];
  const dims = [...U.map((u) => ({ key: u.key, label: u.label, lo: u.lo, hi: u.hi, choices: u.choices })), ...prior.map((p) => ({ key: p.key, label: p.label, lo: p.lo, hi: p.hi }))];
  const fullX = X.map((x, f) => [...x, ...prior.map((p) => clamp(((posterior[f % posterior.length][p.key] ?? p.lo) - p.lo) / (p.hi - p.lo), 0, 1))]);
  const factors = { sampled: U.length, dims, X: fullX.map((x) => x.map((v) => round(v, 3))) };
  const cells = X.map((x) => D.scenarioCell(mapSample(U, x)));
  const backtest = crossval ? { coverage: crossval.summary.coverage, nPoints: crossval.summary.nPoints, meanRelErrMonth1: crossval.summary.meanRelErrM1, meanAbsErrMonth1Pts: crossval.summary.meanAbsErrM1 * 100 } : null;
  const SX = toPlain(lhs(R.stress_futures, U.length, makeRng(mix(R.stress_seed, 404))));
  const scenarios = D.stressScenarios(pack.defaultParams);
  const stressRaw = await runPool(scenarios.flatMap((scenario) => chunks(R.stress_futures, 4).map(([start, end]) => ({ kind: 'stress', data: { scenario, start, end, plans, baseline, X: SX } }))), progress('stress tests'));
  const stress = scenarios.map((sc) => {
    const rows = stressRaw.filter((r) => r.key === sc.key).flatMap((r) => r.rows).sort((a, b) => a.f - b.f);
    return { key: sc.key, name: sc.name, baseValue: rows.map((r) => round(r.baseValue)), plans: plans.map((p, k) => ({ id: p.id, value: rows.map((r) => round(r.plans[k].value)), harm: rows.map((r) => round(r.plans[k].harm, 4)) })) };
  });
  const limits = limitsFromConfig(config), opt = optionsFromConfig(config);
  // v8: harsh worlds are part of the decision (a world where the pick breaks lowers confidence and names a plan B)
  const input = { plans: output, baseValue, factors, backtest, stress };
  const recommendation = decide(input, limits, opt);
  const pickPlan = output.find((p) => p.id === recommendation.pickId) || output.find((p) => p.id === recommendation.runnerUpId);
  console.log(`  rule result: ${recommendation.action}, ${pickPlan.name}, confidence ${recommendation.grade}`);


  const RX = toPlain(lhs(R.retention_futures, U.length, makeRng(mix(R.retention_seed, 404))));
  const retentionRows = await runPool(Array.from({ length: R.retention_futures }, (_, f) => ({ kind: 'retention', data: { f, levers: pickPlan.levers, baseline, X: RX } })), progress('retention twins'));
  const retention = retentionSummary(retentionRows.sort((a, b) => a.f - b.f), pickPlan);

  const B = config.where_it_breaks, thresholds = limits;
  const fails = pickPlan.value.map((v, f) => !(v >= (thresholds.minGainPct / 100) * baseValue[f] && pickPlan.harm[f] <= thresholds.maxHarmPct));
  const failCount = fails.filter(Boolean).length;
  const sorted = [...pickPlan.value].sort((a, b) => a - b), cut = sorted[Math.max(0, Math.ceil(n * B.weakest_share) - 1)];
  const useFailures = failCount >= (QUICK ? 3 : B.min_failures);
  const bad = useFailures ? fails : pickPlan.value.map((v) => v <= cut);
  const box = compactBox(fullX, bad, prim(fullX, bad), B.max_factors);
  const stability = factorStability(fullX, bad, (x, y) => prim(x, y), { resamples: QUICK ? 5 : B.stability_resamples, seed: R.seed, maxFactors: B.max_factors });
  const pickIndex = output.indexOf(pickPlan);
  const signalInfo = D.signals({ summary: { months: [0] }, series: [{ press: 0 }, { cancelRate: 0 }, { buzz: 0 }] });
  const signal = bestSignal(signalInfo.map((s, j) => ({ key: s.key, label: s.label, unit: s.unit, values: conf.map((r) => r.plans[pickIndex].signals[j]) })), bad);

  const rollout = rolloutPlan(recommendation, signal ? { ...signal, usable: signal.j >= B.usable_signal_j } : null, (id) => output.find((p) => p.id === id)?.name || id);
  console.log('  rollout:', rollout.steps.join(' | '));
  const seconds = (Date.now() - t0) / 1000;
  const simulations = n * (plans.length + 1) + R.stress_futures * scenarios.length * (plans.length + 1) + R.retention_futures * (3 + D.actions.length);
  const runInfo = { households: R.households, futures: n, seed: R.seed, strategiesSearched: res.all.length, testedRangeStrategies: inRange, searchFutures: res.futuresPerStrategy, shortList: plans.length, simulations, confirmationSeconds: round(tConfirm, 1), totalSeconds: round(seconds, 1), quick: QUICK };
  const breaksOut = { target: useFailures ? 'failures' : 'weakest', definition: useFailures ? 'futures where the plan misses a limit' : `the weakest ${Math.round(B.weakest_share * 100)}% of futures by net gain`, failures: failCount, box, lines: boxText(box, dims), factors: box?.restricted.map((r) => ({ label: dims[r.j].label, stability: round(stability[r.j], 3) })) || [] };
  const signalOut = signal ? { ...signal, usable: signal.j >= B.usable_signal_j, plan: pickPlan.id } : null;
  // Plain-language account for decision-makers, built from the same numbers (engine/decision.js).
  const rivalNote = `Rivio's moves follow ${pack.playbook ? 'a playbook of odds that Claude wrote for each situation' : 'built-in rules of thumb for each situation'}, so these figures show how the plan holds up if Rivio behaves that way, not a forecast of what it will do. No other streamer is simulated as a separate competitor.`;
  const narrative = decisionNarrative({
    rec: recommendation, run: runInfo, plans: output, baseValue, factors, signal: signalOut, backtest, breaks: breaksOut, retention, rollout, config,
    labels: { value: 'Net revenue gain over 12 weeks', harm: 'Extra subscribers lost by week 12', horizon: '12 weeks', rival: 'Rivio' },
    testedRange: D.testedRange, rivalPaths: D.rivalPaths, rivalNote,
  });
  console.log('  narrative:', narrative.headline);
  writeJSON(QUICK ? 'data/results/quick_decision_streaming.json' : 'data/results/decision_streaming.json', {
    created: new Date().toISOString(), config,
    source: { searchCreated: res.created, calibrationCreated: cal?.created, calibrationVersion: cal?.version },
    run: runInfo,
    labels: { value: D.valueLabel, harm: D.harmLabel }, rivalPaths: D.rivalPaths, rivalNote, cells, allCells: D.rivalPaths.flatMap((r) => D.scenarioCells.map((c) => `${r} · ${c}`)),
    baseValue, plans: output, factors, backtest, recommendation,
    breaks: breaksOut,
    signal: signalOut,
    stress, retention, rollout, narrative,
  });
  console.log(`decision run done in ${seconds.toFixed(0)}s: ${simulations.toLocaleString()} simulations`);
}

if (!isMainThread) {
  const tasks = { confirm: confirmTask, stress: stressTask, retention: retentionTask };
  parentPort.on('message', ({ id, kind, data }) => parentPort.postMessage({ id, result: tasks[kind](data) }));
} else {
  await main();
}
