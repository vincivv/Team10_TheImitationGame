import { world, readJSON } from './lib.mjs';
import { simulate } from '../engine/core.js';
import { streaming, NETFLIX_MARKETS } from '../packs/streaming.js';
const cal = readJSON('data/calibration.json'); if (cal) Object.assign(streaming.defaultParams, cal.mean);
streaming.playbook = readJSON('data/playbooks/rivio.json');
let t0 = performance.now();
const w = world(+(process.argv[2] || 20000));
console.log('world', w.n, (performance.now() - t0).toFixed(0), 'ms');
for (const lev of [{ stdNew: 12.99, premPolicy: 'hold' }, { stdNew: 14.99 }, { stdNew: 15.99 }, { stdNew: 15.99, saveOffer: 'downgrade' }, { stdNew: 15.99, saveOffer: 'ladder' }]) {
  t0 = performance.now();
  const r = simulate(streaming, w, { levers: lev, seed: 3 });
  const s = r.summary;
  console.log(JSON.stringify(lev), (performance.now() - t0).toFixed(0) + 'ms', 'churn', s.months.map(x => (x * 100).toFixed(2)).join(' '), 'lost', (s.subsLost / 1e3).toFixed(0) + 'K', 'yr1 $' + (s.year1 / 1e6).toFixed(0) + 'M', 'dg', (s.downgrades / 1e3).toFixed(0) + 'K', 'offerDg', (s.offerDowngrades / 1e3).toFixed(0) + 'K');
  console.log('   rival', r.actorLog.map(a => a.action).join(','), '| press', r.series.map(x => x.press.toFixed(2)).join(' '));
  console.log('   econ', r.series.map(x => x.econ.toFixed(2)).join(' '), '| buzz', r.series.map(x => x.buzz.toFixed(2)).join(' '), '| ind', r.series.map(x => x.industry.toFixed(1)).join(' '));
  console.log('   events', r.events.filter(e => e.type === 'world').map(e => `W${e.t + 1} ${e.text}`).join(' / '));
}
for (const [k, m] of Object.entries(NETFLIX_MARKETS)) {
  const ex = [3, 4, 5, 6].map((seed) => {
    const a = simulate(streaming, w, { market: m, seed, weeks: 20 }).summary.months;
    const b = simulate(streaming, w, { market: { ...m, tiers: m.tiers.map(t => ({ ...t, new: t.old })) }, seed, weeks: 20 }).summary.months;
    return a.map((x, i) => (x - b[i]) * 100);
  });
  console.log(k, 'excess pts by seed', ex.map(e => e.map(x => x.toFixed(2)).join(' ')).join(' | '), 'target', JSON.stringify(m.target));
}
