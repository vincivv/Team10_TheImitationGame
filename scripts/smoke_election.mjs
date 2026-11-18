import { world } from './lib.mjs';
import { simulate } from '../engine/core.js';
import { election } from '../packs/election.js';
let t0 = performance.now();
const w = world(100000, { filter: election.filter });
console.log('district persons', w.n, (performance.now() - t0).toFixed(0) + 'ms');
const run = (lev, params = {}, seed = 3) => simulate(election, w, { levers: lev, params, seed });
for (const lev of [{}, { focus: 'healthcare' }, { focus: 'immigration' }, { tone: 'attack' }, { canvass: 'base' }, { canvass: 'none' }, { budget: 'field', canvass: 'base' }, { debate: 'decline' }]) {
  const shares = [1, 2, 3, 4, 5, 6].map(s => run(lev, {}, s).summary);
  const m = shares.reduce((a, s) => a + s.shareA, 0) / shares.length;
  const r = run(lev);
  console.log(JSON.stringify(lev).padEnd(40), 'shareA', m.toFixed(2), 'turnout', r.summary.turnout.toFixed(1), 'undec wk1/12', (r.series[0].undecided * 100).toFixed(1), (r.series[11].undecided * 100).toFixed(1), 'contacted', (r.summary.contacted / 1e3).toFixed(0) + 'K', 'opp', r.actorLog.map(a => a.action.slice(0, 3)).join(','));
}
const r = run({}, { pollBias: 2 });
console.log('polls', r.series.map(x => (x.pollA - x.pollB).toFixed(1)).join(' '), '| true', r.series.map(x => x.leadTrue.toFixed(1)).join(' '));
console.log('mood', r.series.map(x => x.mood.toFixed(2)).join(' '));
console.log('enthGap', r.series.map(x => x.enthGap.toFixed(2)).join(' '), '| house', r.series.map(x => x.pollHouse.toFixed(1)).join(' '));
console.log('salience wk12', r.series[11].salience.map(v => v.toFixed(2)).join(' '));
console.log('world events', r.events.filter(e => e.type === 'world').map(e => `W${e.t + 1} ${e.text}`).join(' / '));
