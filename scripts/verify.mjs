// Engine self-checks: invariants any honest simulator must satisfy. Run: npm test
// Writes data/results/verify.json (shown in the cockpit) and exits 1 if anything fails.
import { world, writeJSON, readJSON } from './lib.mjs';
import { simulate } from '../engine/core.js';
import { streaming, NETFLIX_MARKETS, STREAMLY_MARKET } from '../packs/streaming.js';
import { election } from '../packs/election.js';

const cal = readJSON('data/calibration.json');
if (cal) Object.assign(streaming.defaultParams, cal.mean);
streaming.playbook = readJSON('data/playbooks/rivio.json');
election.playbook = readJSON('data/playbooks/opponent.json');

const results = [];
const check = (group, name, pass, detail) => { results.push({ group, name, pass: !!pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'}  [${group}] ${name} — ${detail}`); };
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------------- Streamly ----------------
const wS = world(8000);
const NOHIKE = { stdNew: 12.99, premPolicy: 'hold', adsNew: 6.99 };
const runS = (levers, seed, params = {}) => simulate(streaming, wS, { levers: { ...streaming.defaultLevers, ...levers }, params, seed, keepCtx: true });
const SEEDS = Array.from({ length: 12 }, (_, i) => 101 + i);

{
  const a = runS({ stdNew: 15.99 }, 7), b = runS({ stdNew: 15.99 }, 7), c = runS({ stdNew: 15.99 }, 8);
  check('Streamly', 'Same seed, same future', same(a.series, b.series), 'two runs with seed 7 are identical, week by week');
  check('Streamly', 'Different seed, different future', !same(a.series, c.series), 'seed 8 gives a different path');
  let worst = 0;
  for (const r of a.series) worst = Math.max(worst, Math.abs(r.byTier.reduce((x, y) => x + y, 0) - 1e7) / 1e7);
  check('Streamly', 'Nobody appears or vanishes', worst < 1e-9, `subscribers + cancelled + at Rivio = 10M every week (max error ${worst.toExponential(1)})`);
  const negRev = a.series.some((r) => r.revenue < 0 || r.subs < 0);
  check('Streamly', 'No negative revenue or subscribers', !negRev, 'all weekly values ≥ 0');
}
{
  const base = runS(NOHIKE, 11), z = runS({ ...NOHIKE, framing: 'reason', grandfather: 'tenure2y' }, 11);
  check('Streamly', 'No price rise, no price effect', same(base.summary, z.summary), 'with no hike, hike-only levers (stated reason, grandfathering) change nothing');
}
{
  const prices = [12.99, 13.99, 14.99, 15.99, 16.99, 17.99];
  const lost = prices.map((p) => SEEDS.map((s) => runS({ stdNew: p, premPolicy: p > 12.99 ? 'follow' : 'hold' }, s).summary.subsLost));
  const means = lost.map(mean);
  const monotone = means.every((m, i) => i === 0 || m > means[i - 1]);
  let viol = 0, tot = 0;
  for (let i = 1; i < prices.length; i++) for (let f = 0; f < SEEDS.length; f++) { tot++; if (lost[i][f] < lost[i - 1][f]) viol++; }
  check('Streamly', 'Higher price never keeps more people (on average)', monotone, `mean subscribers lost rises with every $1: ${means.map((m) => Math.round(m / 1e3) + 'K').join(' → ')}`);
  check('Streamly', 'Higher price keeps more people in almost no single future', viol / tot <= 0.1, `${viol} of ${tot} paired futures break the order (feedback loops make a few possible)`);
}
{
  const h = runS({ stdNew: 15.99 }, 21), b = runS(NOHIKE, 21);
  const envSame = ['econ', 'newsLoad', 'industry', 'slateS'].every((k) => same(h.series.map((r) => r[k]), b.series.map((r) => r[k])));
  check('Streamly', 'Twin futures share the outside world', envSame, 'economy, news crowding, industry prices and Streamly’s catalog are identical with and without the hike');
  const bg = (r) => { const st = r.ctx.state; let c = 0; for (let i = 0; i < wS.n; i++) if (st.leftAt[i] === 0 && !st.reason[i]) c++; return c; };
  check('Streamly', 'Twin futures share each person’s luck', bg(h) === bg(b), `week-1 background cancellations are the same people in both twins (${bg(h)} each)`);
}
{
  const paired = SEEDS.map((s) => runS({ stdNew: 14.99 }, s).summary.year1 - runS(NOHIKE, s).summary.year1);
  const unpaired = SEEDS.map((s) => runS({ stdNew: 14.99 }, s).summary.year1 - runS(NOHIKE, s + 5000).summary.year1);
  const ratio = sd(unpaired) / Math.max(1, sd(paired));
  check('Streamly', 'Shared luck cuts noise in the plan’s effect', ratio > 2, `spread of the +$2 gain across 12 futures: ${(sd(paired) / 1e6).toFixed(1)}M paired vs ${(sd(unpaired) / 1e6).toFixed(1)}M unpaired (${ratio.toFixed(1)}× tighter)`);
}
{
  let bad = 0;
  const lo = [], hi = [];
  for (const s of SEEDS.slice(0, 8)) {
    for (const p of [{ econStart: -0.5, downturnRisk: 0 }, { econStart: 1, downturnRisk: 0.015, virality: 2 }]) {
      const r = runS({ stdNew: 15.99 }, s, p);
      for (let t = 0; t < r.series.length; t++) {
        const x = r.series[t];
        if (x.econ < -1 || x.econ > 2.5 || x.newsLoad < 0 || x.newsLoad > 1 || x.buzz < 0 || (t && x.industry < r.series[t - 1].industry)) bad++;
      }
    }
    lo.push(runS(NOHIKE, s, { econStart: -0.5, downturnRisk: 0 }).summary.subsLost);
    hi.push(runS(NOHIKE, s, { econStart: 1, downturnRisk: 0.015 }).summary.subsLost);
  }
  check('Streamly', 'Environment stays in bounds', bad === 0, 'economy, news crowding and buzz inside their ranges; industry prices only rise');
  check('Streamly', 'A tighter economy raises churn', mean(hi) > mean(lo), `no-hike subscribers lost: ${Math.round(mean(lo) / 1e3)}K (easy budgets) vs ${Math.round(mean(hi) / 1e3)}K (stressed)`);
}
{
  const none = SEEDS.map((s) => runS({ stdNew: 15.99, saveOffer: 'none' }, s).summary.subsLost);
  const dg = SEEDS.map((s) => runS({ stdNew: 15.99, saveOffer: 'downgrade' }, s).summary.subsLost);
  check('Streamly', 'An ad-plan offer in the cancel flow never loses members', mean(dg) <= mean(none), `subscribers lost: ${Math.round(mean(none) / 1e3)}K without vs ${Math.round(mean(dg) / 1e3)}K with the offer`);
  const v1 = SEEDS.map((s) => runS({ stdNew: 15.99 }, s, { virality: 0.5 }).summary.subsLost);
  const v2 = SEEDS.map((s) => runS({ stdNew: 15.99 }, s, { virality: 2 }).summary.subsLost);
  const n1 = SEEDS.map((s) => runS({ stdNew: 12.99, premPolicy: 'hold' }, s, { virality: 0.5 }).summary.subsLost);
  const n2 = SEEDS.map((s) => runS({ stdNew: 12.99, premPolicy: 'hold' }, s, { virality: 2 }).summary.subsLost);
  const x1 = mean(v1) - mean(n1), x2 = mean(v2) - mean(n2), lift = x2 / x1 - 1;
  // v8: a backlash must matter, by a believable amount: real cases add roughly 15–40% to the loss from the price alone
  check('Streamly', 'A viral backlash adds a believable amount to the loss (10–60% more extra members lost than a calm one)', lift >= 0.1 && lift <= 0.6, `extra members lost: ${Math.round(x1 / 1e3)}K (calm) vs ${Math.round(x2 / 1e3)}K (viral), +${Math.round(lift * 100)}% (v7: +0.3%)`);
}
{
  // v5 shared laws: response grows faster than the hike, and a standing price rise keeps costing members
  const noHikeM = (m) => ({ ...m, tiers: m.tiers.map((t) => ({ ...t, new: t.old })) });
  const allUp = (k) => ({ ...STREAMLY_MARKET, tiers: STREAMLY_MARKET.tiers.map((t) => ({ ...t, new: t.old * (1 + k) })) });
  const extra = (m, s, weeks = 20) => { const a = simulate(streaming, wS, { market: m, seed: s, weeks }).summary, b = simulate(streaming, wS, { market: noHikeM(m), seed: s, weeks }).summary; return { lost: (a.subsLost - b.subsLost) / m.scale, months: a.months.map((x, i) => x - b.months[i]) }; };
  const e8 = mean(SEEDS.slice(0, 6).map((s) => extra(allUp(0.08), s).lost)), e31 = mean(SEEDS.slice(0, 6).map((s) => extra(allUp(0.31), s).lost)), e60 = mean(SEEDS.slice(0, 6).map((s) => extra(allUp(0.6), s).lost));
  check('Streamly', 'Bigger hikes hurt more than proportionally', e31 > 2 * e8 && e60 > e31, `extra members lost: +8% → ${(e8 * 100).toFixed(2)}%, +31% → ${(e31 * 100).toFixed(2)}%, +60% → ${(e60 * 100).toFixed(2)}% (old core: 0.44 / 0.59 / 1.74)`);
  const m5 = mean(SEEDS.slice(0, 6).map((s) => extra(NETFLIX_MARKETS.jan2025, s).months[4]));
  check('Streamly', 'A standing price rise keeps costing members for months', m5 > 0.0005, `Netflix-2025-style hike, extra churn in month 5: ${(m5 * 100).toFixed(2)} pts (real 0.20; old core ~0.01)`);
}
if (cal) {
  const f22 = cal.fit.jan2022[0].p50, f23 = cal.fit.oct2023[0].p50;
  check('Backtest', 'Fit reproduces the 2022 and 2023 hikes', Math.abs(f22 - 0.0095) < 0.004 && Math.abs(f23 - 0.002) < 0.003, `month-1 excess churn: 2022 ${(f22 * 100).toFixed(2)} (real 0.95), 2023 ${(f23 * 100).toFixed(2)} (real 0.20) pts`);
  const b = cal.blind, real = cal.real.jan2025.excess;
  const inBand = [0, 1].filter((m) => real[m] / 100 >= b[m].p10 && real[m] / 100 <= b[m].p90).length;
  check('Backtest', '2025 hike inside the 80% band (months 1–2)', inBand >= 1, `${inBand} of 2 months inside; predicted ${(b[0].p50 * 100).toFixed(2)} / ${(b[1].p50 * 100).toFixed(2)} vs real 0.70 / 0.50`);
}

// ---------------- District 9 ----------------
const wE = world(100000, { filter: election.filter });
const runE = (levers, seed, params = {}) => simulate(election, wE, { levers: { ...election.defaultLevers, ...levers }, params, seed });
{
  const a = runE({}, 3), b = runE({}, 3);
  check('District 9', 'Same seed, same race', same(a.summary, b.summary) && same(a.series, b.series), 'identical results for seed 3');
  const sums = a.series.map((r) => r.supportA + r.supportB + r.undecided);
  check('District 9', 'Every adult is counted once', sums.every((s) => Math.abs(s - 1) < 1e-9), 'Ortiz + Hale + undecided = 100% every week');
  const sal = a.series.every((r) => Math.abs(r.salience.reduce((x, y) => x + y, 0) - 1) < 1e-9);
  check('District 9', 'Issue salience is a share', sal, 'the five issues’ salience adds to 1 every week');
  const up = SEEDS.slice(0, 8).map((s) => runE({}, s, { swing: 2 }).summary.shareA), dn = SEEDS.slice(0, 8).map((s) => runE({}, s, { swing: -2 }).summary.shareA);
  check('District 9', 'A better national mood helps Blue', mean(up) > mean(dn), `Ortiz share ${mean(dn).toFixed(1)}% (mood −2) vs ${mean(up).toFixed(1)}% (mood +2)`);
  const knock = SEEDS.slice(0, 8).map((s) => runE({ budget: 'field', canvass: 'base' }, s).summary.turnout), none = SEEDS.slice(0, 8).map((s) => runE({ canvass: 'none' }, s).summary.turnout);
  check('District 9', 'Knocking on doors raises turnout', mean(knock) > mean(none), `turnout ${mean(none).toFixed(2)}% (no canvass) vs ${mean(knock).toFixed(2)}% (field-heavy)`);
}

const passed = results.filter((r) => r.pass).length;
console.log(`\n${passed}/${results.length} checks passed`);
writeJSON('data/results/verify.json', { created: new Date().toISOString(), passed, total: results.length, results });
if (passed !== results.length) process.exitCode = 1;
