// Runs the engine off the main thread (same engine as app/worker.js). Adds a gym "company":
// the streaming pack with a gym market swapped in, so prices and names change but the laws don't.
import { buildWorld } from '../engine/population.js';
import { simulate } from '../engine/core.js';
import { runFutures, stats } from '../engine/futures.js';
import { streaming } from '../packs/streaming.js';
import { election } from '../packs/election.js';
import { gymMarket } from './companies.js';
import { BLIND, blindTwin } from './blindCases.js';

const gym = {
  ...streaming, id: 'gym',
  stateLabels: ['Off-peak', 'Standard', 'Premium', 'Cancelled', 'Left for FitBox'],
  init(ctx) { ctx.sc.market = gymMarket(ctx.levers); return streaming.init.call(streaming, ctx); },
};
const PACKS = { streaming, election, gym };
// Blind-test companies: the streaming pack with that company's real day-0 market swapped in.
// The no-change twin (blindBase) is the same market with the old prices kept.
const noHike = (mk) => ({ ...mk, tiers: mk.tiers.map((t) => ({ ...t, new: t.old })) });
for (const c of BLIND.filter((x) => !x.hidden)) {
  PACKS[c.id] = { ...streaming, id: c.id, stateLabels: ['Ads plan', 'Ad-free', '—', 'Cancelled', 'Left for a rival'],
    init(ctx) {
      // Your plan: the first plan's price comes from the Decision step, the other plan rises by the same dollars;
      // the message and cancel offer come from the levers too. With no levers it is the real price rise.
      const L = ctx.levers, mk = { ...c.market, tiers: c.market.tiers.map((t) => ({ ...t })) };
      if (L.blindPrice != null) { const d = L.blindPrice - mk.tiers[0].old; mk.tiers.forEach((t) => { t.new = Math.round((t.old + Math.max(0, d)) * 100) / 100; }); mk.tiers[0].new = L.blindPrice; }
      if (L.framing) mk.reason = L.framing === 'costs' ? 'costs' : L.framing === 'reason' ? 'content' : 'none';
      mk.allowOffers = true;
      ctx.sc.market = L.blindBase ? noHike(mk) : mk;
      return streaming.init.call(streaming, ctx);
    } };
}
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
  for (const c of BLIND) if (PACKS[c.id]) { worlds[c.id] = worlds.streaming; PACKS[c.id].defaultParams = streaming.defaultParams; PACKS[c.id].playbook = rivio; }
  const src = Array.from(worlds.streaming.src.slice(0, 10000));
  states = { names: personas.meta.states, of: src.map((i) => personas.cols.state[i]), age: src.map((i) => personas.cols.age[i]), female: src.map((i) => personas.cols.sex[i]) };
  return { n: worlds.streaming.n, src, states };
}

const isSub = (p) => p === 'streaming' || p === 'gym' || BLIND.some((c) => c.id === p);
function futures(packId, levers, nFutures, seed, progress) {
  return runFutures(PACKS[packId], worlds[packId], levers, { nFutures, seed, posterior: isSub(packId) ? posterior : null, keepRuns: true, onProgress: progress });
}
function baseLevers(packId) {
  if (packId === 'election') return { ...election.defaultLevers };
  if (BLIND.some((c) => c.id === packId)) return { ...streaming.defaultLevers, blindBase: true };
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
    if (m.type === 'blind') {
      // Blind test: day-0 facts only, Netflix-tuned settings, the real outcome is never passed in.
      const c = BLIND.find((x) => x.id === m.case), K = m.k || 40, runs = [], t0 = performance.now();
      for (let k = 0; k < K; k++) {
        const p = posterior ? posterior[Math.floor((k * posterior.length) / K)] : {};
        runs.push(blindTwin(worlds.streaming, c, { ...streaming.defaultParams, ...p }, 7000 + k));
        if (k % 2 === 1) self.postMessage({ type: 'blindProgress', case: c.id, k: k + 1, n: K });
      }
      const months = c.cal.map((row, i) => {
        const v = runs.map((r) => r[i]).sort((a, b) => a - b), q = (x) => v[Math.min(v.length - 1, Math.floor(x * v.length))];
        return { month: row[0], p10: c.base + q(0.1), p50: c.base + q(0.5), p90: c.base + q(0.9), real: row[3] };
      });
      self.postMessage({ type: 'blindResult', case: c.id, months, k: K, ms: performance.now() - t0 });
      return;
    }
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
        lostPaired: isEl ? null : stats(fut.summaries.map((s, i) => s.subsLost - base.summaries[i].subsLost)),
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
