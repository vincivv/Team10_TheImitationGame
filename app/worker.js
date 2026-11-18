// Runs the engine off the main thread. Same modules as the Node precompute.
import { buildWorld } from '../engine/population.js';
import { simulate } from '../engine/core.js';
import { runFutures, stats } from '../engine/futures.js';
import { mix } from '../engine/rng.js';
import { streaming } from '../packs/streaming.js';
import { election } from '../packs/election.js';

const PACKS = { streaming, election };
const worlds = {};
let posterior = null;
const baseCache = {};

const getJSON = async (p, d = null) => { try { const r = await fetch(p); return r.ok ? r.json() : d; } catch { return d; } };

async function init() {
  const [personas, cal, rivio, heads, opp] = await Promise.all([
    getJSON('../data/personas.json'), getJSON('../data/calibration.json'), getJSON('../data/playbooks/rivio.json'),
    getJSON('../data/playbooks/headlines.json'), getJSON('../data/playbooks/opponent.json'),
  ]);
  if (cal) { Object.assign(streaming.defaultParams, cal.mean); posterior = cal.posterior; }
  streaming.playbook = rivio; streaming.headlines = heads; election.playbook = opp;
  worlds.streaming = buildWorld(personas, { n: 12000, seed: 1 });
  worlds.election = buildWorld(personas, { n: 100000, seed: 1, filter: election.filter });
  return { streaming: worlds.streaming.n, election: worlds.election.n, src: { streaming: Array.from(worlds.streaming.src.slice(0, 10000)), election: Array.from(worlds.election.src.slice(0, 10000)) } };
}

function futures(packId, levers, overrides, nFutures, seed, progress) {
  const pack = PACKS[packId];
  return runFutures(pack, worlds[packId], levers, { nFutures, seed, posterior: packId === 'streaming' ? posterior : null, overrides, keepRuns: true, onProgress: progress });
}

function baseline(packId, overrides, nFutures, seed) {
  const key = JSON.stringify([packId, overrides, nFutures, seed]);
  if (!baseCache[key]) {
    const lev = packId === 'streaming' ? { ...streaming.defaultLevers, stdNew: 12.99, adsNew: 6.99, premPolicy: 'hold', framing: 'none', grandfather: 'none', saveOffer: 'none', contentDrop: 'none' } : election.defaultLevers;
    const f = futures(packId, lev, overrides, nFutures, seed);
    baseCache[key] = { fans: f.fans, summaries: f.summaries };
  }
  return baseCache[key];
}

self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'init') { const meta = await init(); self.postMessage({ type: 'ready', meta }); return; }
    if (m.type === 'run') {
      const pack = PACKS[m.pack];
      const t0 = performance.now();
      const fut = futures(m.pack, { ...pack.defaultLevers, ...m.levers }, m.overrides || {}, m.nFutures, m.seed, (k, n) => { if (k % 5 === 0) self.postMessage({ type: 'progress', k, n }); });
      const base = baseline(m.pack, m.overrides || {}, m.nFutures, m.seed);
      const obj = fut.summaries.map((s) => pack.objective(s));
      const order = obj.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
      const med = order[Math.floor(order.length / 2)][1];
      const run = fut.runs[med];
      const rep = simulate(pack, worlds[m.pack], { levers: { ...pack.defaultLevers, ...m.levers }, params: run.params, seed: run.seed, frames: 10000 });
      const sum = Object.fromEntries(pack.summaryMetrics.map((k) => [k, stats(fut.summaries.map((s) => s[k]))]));
      const gain = m.pack === 'streaming' ? fut.summaries.map((s, i) => s.year1 - base.summaries[i].year1) : fut.summaries.map((s, i) => s.shareA - base.summaries[i].shareA);
      const out = {
        type: 'result', pack: m.pack, ms: performance.now() - t0, nFutures: m.nFutures,
        fans: fut.fans, baseFans: base.fans, stats: sum, gain: stats(gain), pGain: gain.filter((g) => g > 0).length / gain.length,
        winProb: m.pack === 'election' ? fut.summaries.filter((s) => s.winA).length / fut.summaries.length : null,
        baseWin: m.pack === 'election' ? base.summaries.filter((s) => s.winA).length / base.summaries.length : null,
        baseStats: Object.fromEntries(pack.summaryMetrics.map((k) => [k, stats(base.summaries.map((s) => s[k]))])),
        rep: { series: rep.series, actorLog: rep.actorLog, events: rep.events, summary: rep.summary, params: run.params, nDisp: rep.nDisp },
        frames: rep.frames,
      };
      self.postMessage(out, [rep.frames.buffer]);
    }
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err && err.stack || err) });
  }
};
