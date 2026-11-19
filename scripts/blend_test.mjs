// v8 forecast fix #1: blend each blind forecast with a naive baseline, the weight learned ONLY from the other
// held-out cases (nested leave-one-out, engine/futures.js nestedBlend). Reads the saved blind-test results;
// runs no simulations. Usage: node scripts/blend_test.mjs
import { readJSON, writeJSON } from './lib.mjs';
import { nestedBlend } from '../engine/futures.js';

const out = {};
const pct = (x) => (x * 100).toFixed(1);
const show = (name, rows) => { for (const r of rows) console.log(`${name} ${String(r.group).padEnd(13)} weight ${r.weight.toFixed(2)} | MAE engine ${pct(r.maeEngine)} naive ${pct(r.maeNaive)} blend ${pct(r.maeBlend)}`); };
const avg = (rows, k) => rows.reduce((a, r) => a + r[k], 0) / rows.length;

// Presidential: per-state swing; naive = no change (swing 0)
const pres = readJSON('data/results/president_test.json');
if (pres) {
  const cases = pres.folds.flatMap((f) => Object.values(f.states).map((v) => ({ group: f.held, pred: v.p50, naive: 0, real: v.real })));
  const rows = nestedBlend(cases); show('president', rows);
  out.president = { rows, maeEngine: avg(rows, 'maeEngine'), maeNaive: avg(rows, 'maeNaive'), maeBlend: avg(rows, 'maeBlend'), blind2024: rows.find((r) => r.group === 2024) };
}
// Soda tax: per city and outcome; naive = average of the other cities (as in the test). One weight per outcome.
const soda = readJSON('data/results/sodatax_test.json');
if (soda) {
  out.soda = {};
  for (const m of ['vol', 'offset', 'pt']) {
    const rows = nestedBlend(soda.folds.map((f) => ({ group: f.held, pred: f.metrics[m].p50, naive: f.naive[m], real: f.metrics[m].real })));
    show(`soda ${m}`.padEnd(11), rows);
    out.soda[m] = { rows, maeEngine: avg(rows, 'maeEngine'), maeNaive: avg(rows, 'maeNaive'), maeBlend: avg(rows, 'maeBlend') };
  }
}
// Netflix month-1: naive = average of the other hikes
const cv = readJSON('data/results/crossval_netflix.json');
if (cv) {
  const real = Object.fromEntries(cv.folds.map((f) => [f.held, f.months[0].real]));
  const rows = nestedBlend(cv.folds.map((f) => ({ group: f.held, pred: f.months[0].p50, naive: f.train.reduce((a, k) => a + real[k], 0) / f.train.length, real: f.months[0].real })));
  show('netflix m1', rows);
  out.netflix = { rows, maeEngine: avg(rows, 'maeEngine'), maeNaive: avg(rows, 'maeNaive'), maeBlend: avg(rows, 'maeBlend') };
}
writeJSON('data/results/blend_test.json', { created: new Date().toISOString(), method: 'naive + w·(engine − naive), w fitted on the other held-out cases only (nested leave-one-out)', ...out });
