import { world, readJSON } from './lib.mjs';
import { simulate } from '../engine/core.js';
import { streaming } from '../packs/streaming.js';
const cal = readJSON('data/calibration.json');
Object.assign(streaming.defaultParams, cal.mean);
const w = world(20000);
for (const lev of [{ stdNew: 12.99 }, { stdNew: 13.99 }, { stdNew: 14.99 }, { stdNew: 15.99 }, { stdNew: 16.99 }, { stdNew: 14.99, framing: 'reason', saveOffer: 'targeted' }, { stdNew: 14.99, grandfather: 'tenure2y' }, { stdNew: 14.99, contentDrop: 'week3' }]) {
  for (const persona of ['growth', 'harvest']) {
    const r = simulate(streaming, w, { levers: lev, seed: 3, params: { rivalPersona: persona } });
    const s = r.summary;
    console.log(JSON.stringify(lev).padEnd(62), persona.padEnd(8), 'churn', s.months.map(x => (x * 100).toFixed(2)).join(' '), 'lost', (s.subsLost / 1e3).toFixed(0) + 'K', 'yr1 $' + (s.year1 / 1e6).toFixed(0) + 'M', 'rivio', (s.rivioGain / 1e3).toFixed(0) + 'K', 'dg', (s.downgrades / 1e3).toFixed(0) + 'K', r.actorLog.map(a => a.action[0]).join(''));
  }
}
