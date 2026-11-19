// Decision-layer checks. Run: npm test (or node scripts/verify_decision.mjs)
// Uses small hand-calculated cases first, then checks the saved decision file if it exists.
import fs from 'node:fs';
import { world, readJSON } from './lib.mjs';
import { simulate } from '../engine/core.js';
import { streaming } from '../packs/streaming.js';
import { applyRule, scorePlan, regretP90, harmLimitNeeded, gradeConfidence, decide, limitsFromConfig, optionsFromConfig, pickStability, compactBox, bestSignal, dotQuantiles, stressCheck, harmStressOf, rolloutPlan, rivalReaction } from '../engine/decision.js';

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`); if (ok) passed++; else failed++; };
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;

// Hand-calculated case: 4 futures, base value 100 each, limits +10% and harm <= 1, pass share >= 75%.
const baseValue = [100, 100, 100, 100];
const limits = { minGainPct: 10, maxHarmPct: 1, minPassShare: 0.75, tailFloor: 0 };
const plans = [
  { id: 'A', value: [20, 20, 20, -40], harm: [0.5, 0.5, 0.5, 0.5] }, // passes 3/4, mean 5, tail -40
  { id: 'B', value: [15, 15, 15, 15], harm: [0.2, 0.2, 0.2, 2] },   // passes 3/4, mean 15, tail 15
  { id: 'C', value: [30, 30, 30, 30], harm: [2, 2, 2, 2] },         // passes 0/4, mean 30
];
const rule = applyRule(plans, baseValue, limits), score = (id) => rule.scores.find((s) => s.id === id);
check('Pass rate is hand-correct', near(score('A').passShare, 0.75) && near(score('B').passShare, 0.75) && score('C').passShare === 0);
check('Mean and worst-10% are hand-correct', near(score('A').mean, 5) && near(score('A').tail, -40) && near(score('B').tail, 15));
check('Worst-tail floor removes plan A', !score('A').eligible && score('B').eligible);
check('Rule picks the best eligible plan, not the highest average', rule.pickId === 'B');
const reg = regretP90(plans);
// Best value is 30 in every future. A's regrets are 10, 10, 10, 70, so P90 interpolates to 52.
check('Regret is hand-correct', near(reg.A, 52, 1e-9) && near(reg.B, 15) && near(reg.C, 0), `A ${reg.A}, B ${reg.B}, C ${reg.C}`);
check('Harm limit needed is hand-correct', near(harmLimitNeeded(plans[1], baseValue, limits), 0.2) && harmLimitNeeded({ value: [0, 0, 0, 0], harm: [0, 0, 0, 0] }, baseValue, limits) === null);
// Rival paths: B (the pick) sees the rival hold in futures 0-2 and promote in 3; its plain version A sees one hold and three promotions.
const rx = rivalReaction([{ ...plans[1], rival: [0, 0, 0, 1], plainId: 'A' }, { ...plans[0], rival: [0, 1, 1, 1] }], baseValue, limits, 'B', ['Holds', 'Runs a promotion']);
check('Rival reaction splits the pick and its plain version by path', rx.plainId === 'A' && rx.rows[0].n === 3 && near(rx.rows[0].passShare, 1) && rx.rows[1].n === 1 && rx.rows[1].passShare === 0 && rx.rows[0].plain.n === 1 && near(rx.rows[1].plain.passShare, 2 / 3));
check('Confidence grades follow the rule', gradeConfidence([{ id: 'guardrails', pass: true }, { id: 'x', pass: true }]) === 'High' && gradeConfidence([{ id: 'guardrails', pass: true }, { id: 'x', pass: false }]) === 'Medium' && gradeConfidence([{ id: 'guardrails', pass: false }]) === 'Low' && gradeConfidence([{ id: 'x', pass: false }, { id: 'y', pass: false }]) === 'Low');
const opt = { bootstrap: 50, seed: 3, stabilityMin: 0.8, ruleAgreementMin: 3, tieTolerance: 0.01, harmStress: [1.5], backtestMinCoverage: 0.6 };
const none = decide({ plans, baseValue, backtest: { coverage: 1, nPoints: 3 } }, { ...limits, maxHarmPct: 0.01 }, opt);
check('No qualifying plan means hold', none.action === 'hold' && none.pickId === null && none.grade === 'Low');
const bad = decide({ plans, baseValue, backtest: { coverage: 0, nPoints: 3 } }, limits, opt);
check('A qualifying plan with weak confidence is staged or piloted, not rolled out', bad.pickId === 'B' && (bad.action === 'stage' || bad.action === 'pilot'), `${bad.action}, ${bad.grade}`);
// v8: harsh worlds. In world W the pick B loses money; A holds there, so A is the plan B.
const stress = [{ key: 'W', name: 'Harsh world', baseValue: [100, 100, 100, 100], plans: [{ id: 'A', value: [15, 15, 15, 15], harm: [0.1, 0.1, 0.1, 0.1] }, { id: 'B', value: [-10, -10, 5, -10], harm: [0.1, 0.1, 0.1, 0.1] }, { id: 'C', value: [-5, -5, -5, -5], harm: [3, 3, 3, 3] }] }];
const sc = stressCheck(stress, plans, 'B', limits, { stressMinPass: 0.5 });
check('A world where the pick loses money counts as a break, with a plan B', sc.broken === 1 && sc.worlds[0].fallbackId === 'A', JSON.stringify(sc.worlds[0]));
const withStress = decide({ plans, baseValue, backtest: { coverage: 1, nPoints: 3 }, stress }, limits, opt);
check('A broken harsh world stops a full rollout', withStress.action !== 'roll_out' && withStress.tests.some((t) => t.id === 'stress' && !t.pass));
check('Confidence ladder: Low with a qualifying plan means pilot', gradeConfidence([{ id: 'guardrails', pass: true }, { id: 'a', pass: false }, { id: 'b', pass: false }]) === 'Low' && withStress.grade !== 'Low' || withStress.action === 'pilot');
const hs = harmStressOf({ harmStress: 'backtest' }, { meanRelErrMonth1: 0.5 });
check('Harm stress can come from the backtest error', hs[0] === 0.67 && hs[1] === 1.5, JSON.stringify(hs));
const rp = rolloutPlan({ action: 'stage', pickId: 'B', stress: sc }, { label: 'month-1 churn', dir: 1, unit: 'pct', threshold: 0.03, detection: 0.9, falseAlarm: 0.2, usable: true });
check('Rollout plan has a cohort, a kill switch and a plan B', rp.cohort === 0.1 && rp.steps.some((x) => x.startsWith('Kill switch')) && rp.steps.some((x) => x.includes('switch to A')), rp.steps.join(' | '));
check('Bootstrap is reproducible', JSON.stringify(pickStability(plans, baseValue, limits, 'B', opt)) === JSON.stringify(pickStability(plans, baseValue, limits, 'B', opt)));
check('Quantile dots are ordered', dotQuantiles([5, 1, 9, 3], 10).every((v, i, a) => i === 0 || v >= a[i - 1]));
const X = [[0.1, 0.5], [0.2, 0.5], [0.8, 0.5], [0.9, 0.5]], flag = [true, true, false, false];
const box = compactBox(X, flag, { restricted: [{ j: 0, lo: 0, hi: 0.3 }, { j: 1, lo: 0, hi: 1 }] }, 1);
check('Compact failure box is re-measured', box.restricted.length === 1 && box.coverage === 1 && box.density === 1 && box.support === 0.5);
const sig = bestSignal([{ key: 's', values: [3, 4, 1, 2] }], flag);
check('Early signal measures detection and false alarms', sig.detection === 1 && sig.falseAlarm === 0 && sig.dir === 1);

const engineText = fs.readdirSync(new URL('../engine/', import.meta.url)).map((f) => fs.readFileSync(new URL('../engine/' + f, import.meta.url), 'utf8')).join('\n');
check('Engine stays scenario-agnostic', !/soda|tax|streaming|Streamly|Netflix|election|Ortiz/i.test(engineText));

// Streamly connection
const cal = readJSON('data/calibration.json');
if (cal) Object.assign(streaming.defaultParams, cal.mean);
streaming.playbook = readJSON('data/playbooks/rivio.json');
const w = world(4000), D = streaming.decision;
const run = (levers) => simulate(streaming, w, { levers: { ...streaming.defaultLevers, ...levers }, seed: 77, keepCtx: true });
const planned = run({ stdNew: 15.99, saveOffer: 'targeted', contentDrop: 'week3' }), twin = run(D.baseline), ctx = planned.ctx;
let paid = 0; for (let i = 0; i < ctx.n; i++) paid += ctx.data.weight[i] * ctx.wscale * ctx.state.paid[i];
check('Household payments add up to 12-week revenue', Math.abs(paid - planned.summary.rev12) / planned.summary.rev12 < 1e-9);
check('Net value subtracts the tentpole cost', near(planned.summary.rev12Net, planned.summary.rev12 - 25e6, 1e-3));
check('No-change plan has no harm against itself', D.harm(twin.summary, twin.summary) === 0 && twin.summary.contentCost === 0);
const seen = new Set(); for (let i = 0; i < ctx.n; i++) seen.add(D.segment(ctx, i));
check('Segments are exclusive and all used', seen.size === D.segments.length && [...seen].every((s) => s >= 0 && s < D.segments.length));
check('Rival paths classify moves', D.rivalPath([{ action: 'hold' }]) === 0 && D.rivalPath([{ action: 'follow_up' }]) === 1 && D.rivalPath([{ action: 'price_cut' }]) === 2 && D.rivalPath([{ action: 'bundle' }]) === 3 && D.rivalPath([{ action: 'ad_blitz' }]) === 4);

// Saved decision file
const out = readJSON('data/results/decision_streaming.json');
if (!out) console.log('SKIP  Saved decision file checks: run npm run decide first');
else {
  const n = out.baseValue.length, cfg = readJSON('data/decision_config.json');
  check('Every plan has every future', out.plans.every((p) => p.value.length === n && p.harm.length === n && p.rival.length === n), `${out.plans.length} plans × ${n} futures`);
  check('Confirmation seeds are separate from the search and re-test seeds', ![31, 97, 55].includes(out.run.seed));
  check('Short list stays inside the tested price range', out.plans.every((p) => p.levers.stdNew <= D.maxTestedPrice + 1e-9));
  const again = decide({ plans: out.plans, baseValue: out.baseValue, factors: out.factors, backtest: out.backtest, stress: out.stress }, limitsFromConfig(cfg), optionsFromConfig(cfg));
  check('Saved recommendation can be reproduced', again.pickId === out.recommendation.pickId && again.action === out.recommendation.action && again.grade === out.recommendation.grade, `${again.action}, ${again.grade}`);
  const story = out.narrative;
  check('Saved narrative explains the run, the risks and what to do and not do', !!story && story.simulated.length >= 2 && story.results.length >= 3 && story.do.length >= 3 && story.dont.length >= 3 && /simulated futures/.test(story.caveat), story ? story.headline : 'missing');
  const pickName = out.plans.find((p) => p.id === out.recommendation.pickId)?.name;
  check('Narrative names the saved pick and its confidence', !!story && (!pickName || story.headline.includes(pickName)) && story.headline.includes(out.recommendation.grade));
  check('Narrative says how Rivio is likely to react', !!story && Array.isArray(story.rival) && story.rival.length >= 2 && /most often/.test(story.rival[0]), story?.rival?.[0] || 'missing');
  check('Narrative never mentions a kill switch that does not exist', !story || out.signal?.usable || ![...story.do, ...out.rollout.steps].some((x) => /kill switch has not fired/.test(x)));
  let monotone = true; const L = limitsFromConfig(cfg);
  for (const p of out.plans) { let last = -1; for (const h of [0.25, 0.5, 1, 1.5, 2, 3, 5]) { const s = scorePlan(p, out.baseValue, { ...L, maxHarmPct: h }, { full: false }).passShare; if (s < last) monotone = false; last = s; } }
  check('A looser harm limit never lowers a pass rate', monotone);
  const total = out.retention.segments.reduce((a, s) => a + s.households, 0);
  check('Retention segments add up to the subscriber base', Math.abs(total - 1e7) < 10, `${Math.round(total).toLocaleString()} households`);
}

console.log(`\n${passed}/${passed + failed} decision checks passed`);
if (failed) process.exitCode = 1;
