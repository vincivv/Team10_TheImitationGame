import { world, readJSON } from './lib.mjs';
import { runFutures, stats } from '../engine/futures.js';
import { streaming } from '../packs/streaming.js';
const cal = readJSON('data/calibration.json'); Object.assign(streaming.defaultParams, cal.mean);
streaming.playbook = readJSON('data/playbooks/rivio.json');
const w = world(10000);
for (const p of [12.99, 14.99, 16.99, 18.99, 20.99, 22.99, 24.99]) {
  const f = runFutures(streaming, w, { ...streaming.defaultLevers, stdNew: p, adsNew: 6.99 }, { nFutures: 16, seed: 31, posterior: cal.posterior });
  const y = stats(f.summaries.map(s => s.year1)), l = stats(f.summaries.map(s => s.subsLost)), c = stats(f.summaries.map(s => s.peakChurn));
  console.log(p, 'yr1', (y.mean/1e6).toFixed(0), 'p10', (y.p10/1e6).toFixed(0), 'lost', (l.mean/1e3).toFixed(0)+'K', 'peak', (c.mean*100).toFixed(2));
}
