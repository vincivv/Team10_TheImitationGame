// Runs Ripple's engine off the main thread (same engine as app/worker.js). Adds a gym "company":
// the streaming pack with a gym market swapped in, so prices and names change but the laws don't.
import { buildWorld } from '../engine/population.js';
import { simulate } from '../engine/core.js';
import { runFutures, stats } from '../engine/futures.js';
import { streaming } from '../packs/streaming.js';
import { election } from '../packs/election.js';
import { gymMarket } from './companies.js';

const gym = {
  ...streaming, id: 'gym',
  stateLabels: ['Off-peak', 'Standard', 'Premium', 'Cancelled', 'Left for FitBox'],
  init(ctx) { ctx.sc.market = gymMarket(ctx.levers); return streaming.init.call(streaming, ctx); },
};
const PACKS = { streaming, election, gym };
const DATA = '/data/';
const worlds = {};
let posterior = null, states = null, PERSONAS = null;
const baseCache = {};
const getJSON = async (p, d = null) => { try { const r = await fetch(DATA + p); return r.ok ? r.json() : d; } catch { return d; } };

async function init() {
  const [personas, cal, rivio, heads, opp] = await Promise.all([
    getJSON('personas.json'), getJSON('calibration.json'), getJSON('playbooks/rivio.json'),
    getJSON('playbooks/headlines.json'), getJSON('playbooks/opponent.json'),
  ]);
  if (cal) { Object.assign(streaming.defaultParams, cal.mean); posterior = cal.posterior; }
  streaming.playbook = rivio; streaming.headlines = heads; election.playbook = opp;
  gym.defaultParams = streaming.defaultParams; gym.playbook = rivio; gym.headlines = null;
  PERSONAS = personas;
  worlds.streaming = buildWorld(personas, { n: 12000, seed: 1 });
  worlds.gym = worlds.streaming;
  const src = Array.from(worlds.streaming.src.slice(0, 10000));
  states = { names: personas.meta.states, of: src.map((i) => personas.cols.state[i]), age: src.map((i) => personas.cols.age[i]), female: src.map((i) => personas.cols.sex[i]) };
  return { n: worlds.streaming.n, src, states };
}

const isSub = (p) => p === 'streaming' || p === 'gym';
function futures(packId, levers, nFutures, seed, progress) {
  return runFutures(PACKS[packId], worlds[packId], levers, { nFutures, seed, posterior: isSub(packId) ? posterior : null, keepRuns: true, onProgress: progress });
}
function baseLevers(packId) {
  if (packId === 'election') return { ...election.defaultLevers };
  if (packId === 'gym') return { ...streaming.defaultLevers, gymStd: 39.99, framing: 'none', saveOffer: 'none', grandfather: 'none', contentDrop: 'none' };
  return { ...streaming.defaultLevers, stdNew: 12.99, adsNew: 6.99, premPolicy: 'hold', framing: 'none', grandfather: 'none', saveOffer: 'none', contentDrop: 'none' };
}
function baseline(packId, nFutures, seed) {
  const key = JSON.stringify([packId, nFutures, seed]);
  if (!baseCache[key]) { const f = futures(packId, baseLevers(packId), nFutures, seed); baseCache[key] = { fans: f.fans, summaries: f.summaries }; }
  return baseCache[key];
}

self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'init') { self.postMessage({ type: 'ready', meta: await init() }); return; }
    if (m.type === 'run') {
      if (m.pack === 'election' && !worlds.election) worlds.election = buildWorld(PERSONAS, { n: 100000, seed: 1, filter: election.filter });
      const pack = PACKS[m.pack];
      const levers = { ...pack.defaultLevers, ...m.levers };
      const t0 = performance.now();
      const fut = futures(m.pack, levers, m.nFutures, m.seed, (k, n) => self.postMessage({ type: 'progress', k, n }));
      const base = baseline(m.pack, m.nFutures, m.seed);
      const obj = fut.summaries.map((s) => pack.objective(s));
      const order = obj.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
      const run = fut.runs[order[Math.floor(order.length / 2)][1]];
      const rep = simulate(pack, worlds[m.pack], { levers, params: run.params, seed: run.seed, frames: 10000 });
      const sum = Object.fromEntries(pack.summaryMetrics.map((k) => [k, stats(fut.summaries.map((s) => s[k]))]));
      const isEl = m.pack === 'election';
      const gain = fut.summaries.map((s, i) => (isEl ? s.shareA - base.summaries[i].shareA : s.year1 - base.summaries[i].year1));
      self.postMessage({
        type: 'result', pack: m.pack, id: m.id, ms: performance.now() - t0, nFutures: m.nFutures, levers,
        fans: fut.fans, baseFans: base.fans, stats: sum, gain: stats(gain), gains: gain,
        winProb: isEl ? fut.summaries.filter((s) => s.winA).length / fut.summaries.length : null,
        baseWin: isEl ? base.summaries.filter((s) => s.winA).length / base.summaries.length : null, pGain: gain.filter((g) => g > 0).length / gain.length,
        baseStats: Object.fromEntries(pack.summaryMetrics.map((k) => [k, stats(base.summaries.map((s) => s[k]))])),
        rep: { series: rep.series, actorLog: rep.actorLog, events: rep.events, summary: rep.summary, nDisp: rep.nDisp },
        frames: rep.frames,
        voterStates: isEl ? Array.from(worlds.election.src.slice(0, rep.nDisp), (i) => PERSONAS.meta.states[PERSONAS.cols.state[i]]) : null,
      }, [rep.frames.buffer]);
    }
  } catch (err) {
    self.postMessage({ type: 'error', message: String((err && err.stack) || err) });
  }
};
