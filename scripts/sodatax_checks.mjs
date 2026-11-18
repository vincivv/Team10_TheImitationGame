// Does the soda-tax world behave like real life? Behaviour checks at the parameters fitted on all four
// cities. None of these patterns were targets in the fit. Run after scripts/sodatax_test.mjs.
import fs from 'node:fs';
import { readJSON, writeJSON } from './lib.mjs';
import { simulate } from '../engine/core.js';
import { sodatax, CITIES } from '../packs/sodatax.js';
import { cityWorld, outcome } from './sodatax_lib.mjs';

const fit = readJSON('data/results/sodatax_test.json')?.fitAll || {};
const results = [];
const check = (name, pass, detail) => { results.push({ name, pass: !!pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name} — ${detail}`); };
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const SEEDS = [1, 2, 3, 4, 5, 6];
const pct = (x) => `${(x * 100).toFixed(0)}%`;

const wP = cityWorld('philadelphia');
const PH = CITIES.philadelphia;
const run = (market, seed, keepCtx = false) => simulate(sodatax, wP, { market, params: fit, seed, weeks: market.weeks, keepCtx });

// 1. Engine is scenario-agnostic
{
  const src = fs.readdirSync(new URL('../engine/', import.meta.url)).map((f) => fs.readFileSync(new URL('../engine/' + f, import.meta.url), 'utf8')).join('\n');
  const hits = (src.match(/soda|tax|streaming|Streamly|Netflix|election|Ortiz/gi) || []).length;
  check('The engine core knows nothing about any scenario', hits === 0, `${hits} scenario words in engine/*.js; soda, streaming and elections live only in packs/`);
}
// 2. No tax, no effect
{
  const a = run({ ...PH, tax: 0 }, 3), b = run({ ...PH, tax: 0, point: 'register', diet: false }, 3);
  check('No tax, nothing moves', JSON.stringify(a.summary.priceChain) === JSON.stringify(b.summary.priceChain) && a.series.every((r) => r.shelfChain === 0), 'with a zero tax, shelf prices never change and how a tax would be collected makes no difference');
}
// 3. Bigger tax, bigger drop
{
  const taxes = [0.5, 1, 1.5, 2, 2.5];
  const v = taxes.map((tx) => mean(SEEDS.slice(0, 3).map((s) => outcome(wP, 'philadelphia', fit, s, { tax: tx }).vol)));
  check('A bigger tax cuts sales more', v.every((x, i) => i === 0 || x < v[i - 1]), `Philadelphia chain-store volume: ${taxes.map((t, i) => `${t}¢ → ${pct(v[i])}`).join(', ')}`);
}
// 4. Cross-border shopping concentrates near the city line; car owners cross more
{
  const bins = [[0, 1.5], [1.5, 3], [3, 6], [6, 99]];
  const outShare = (r, sel) => { const st = r.ctx.state; let o = 0, c = 0; for (let i = 0; i < wP.n; i++) if (sel(i, st)) { c++; if (st.last[i] === 2) o++; } return o / Math.max(1, c); };
  const gain = (sel) => mean(SEEDS.map((s) => outShare(run(PH, s, true), sel) - outShare(run({ ...PH, tax: 0 }, s, true), sel)));
  const g = bins.map(([lo, hi]) => gain((i, st) => st.dist[i] - 0.8 >= lo && st.dist[i] - 0.8 < hi));
  check('Border shopping fades with distance from the city line', g.every((x, i) => i === 0 || x <= g[i - 1] + 0.005), `extra share of households buying outside: ${bins.map(([lo, hi], i) => `${lo}–${hi === 99 ? '+' : hi} km: +${pct(g[i])}`).join(', ')} (Roberto et al. 2019 find the shift in border zip codes)`);
  const car = gain((i, st) => st.car[i] === 1), noCar = gain((i, st) => st.car[i] === 0);
  check('Households with a car cross the line more', car > noCar, `+${pct(car)} with a car vs +${pct(noCar)} without`);
}
// 5. Emergent price elasticity lands in the published range
{
  const o = SEEDS.map((s) => outcome(wP, 'philadelphia', fit, s));
  const drink = mean(o.map((x) => x.drink)), pt = mean(o.map((x) => x.pt));
  const el = drink / ((pt * PH.tax) / 5.0);
  check('People drink less by a realistic amount', el < -0.5 && el > -1.8, `total buying of taxed drinks (anywhere) falls ${pct(-drink)} for a ${pct((pt * PH.tax) / 5)} price rise: elasticity ${el.toFixed(2)} (published: −0.8 Andreyeva et al. 2010; −1.2 Powell et al. 2013)`);
}
// 6. Retailers: pass-through falls when shoppers can escape more easily
{
  const ptAt = (landFrac) => mean(SEEDS.slice(0, 3).map((s) => outcome(wP, 'philadelphia', fit, s, { landFrac }).pt));
  const lo = ptAt(0.15), hi = ptAt(0.95);
  check('Stores pass on less of the tax when shoppers can escape it', hi < lo, `Philadelphia pass-through with 15% of its border open: ${pct(lo)}; with 95% open: ${pct(hi)}`);
}
// 7. The environment moves, and twin futures share it
{
  const a = run(PH, 4), b = run({ ...PH, tax: 0 }, 4);
  const same = ['season', 'gas'].every((k) => JSON.stringify(a.series.map((r) => r[k])) === JSON.stringify(b.series.map((r) => r[k])));
  check('Tax and no-tax twins face the same weather and gas prices', same, 'seasonal thirst and gas prices identical week by week');
  const jul = mean(b.series.slice(26, 31).map((r) => r.volChain)), jan = mean(b.series.slice(0, 5).map((r) => r.volChain));
  check('Drinks sell more in summer', jul > jan * 1.1, `no-tax chain sales in July are ${pct(jul / jan - 1)} above January`);
  const h0 = a.series[0].heat, h12 = mean(a.series.slice(10, 14).map((r) => r.heat));
  check('News coverage spikes at launch, then fades', h0 > 2 * h12, `coverage ${h0.toFixed(2)} in week 1 vs ${h12.toFixed(2)} around week 12`);
  const aw = a.series.map((r) => r.outAware);
  check('Knowledge that outside is cheaper spreads gradually', aw[3] < aw[25] && aw[25] <= aw[51], `${pct(aw[3])} know by week 4, ${pct(aw[25])} by week 26, ${pct(aw[51])} by week 52`);
}

const passed = results.filter((r) => r.pass).length;
console.log(`\n${passed}/${results.length} checks passed`);
writeJSON('data/results/sodatax_checks.json', { created: new Date().toISOString(), params: fit, passed, total: results.length, results });
