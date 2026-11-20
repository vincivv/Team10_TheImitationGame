// Plan search for the companies other than Streamly (Streamly has the full decision layer in decide.mjs).
// Same engine path as the browser worker: every plan in the grid runs 40 futures against the same
// no-change twins; the pick is the highest median year-1 gain among plans that lose at most 1.5% of
// subscribers and beat doing nothing in at least 90% of futures (the limits in data/decision_config.json).
// Usage: node scripts/search_companies.mjs <gym|peacock|disney>
import { world, readJSON, writeJSON } from './lib.mjs';
import { runFutures } from '../engine/futures.js';
import { streaming } from '../packs/streaming.js';
import { gymMarket, COMPANIES } from '../web/companies.js';
import { BLIND } from '../web/blindCases.js';

const id = process.argv[2];
const cal = readJSON('data/calibration.json');
Object.assign(streaming.defaultParams, cal.mean); streaming.playbook = readJSON('data/playbooks/rivio.json');
const noHike = (mk) => ({ ...mk, tiers: mk.tiers.map((t) => ({ ...t, new: t.old })) });
let pack;
if (id === 'gym') pack = { ...streaming, id: 'gym', init(ctx) { ctx.sc.market = gymMarket(ctx.levers); return streaming.init.call(streaming, ctx); } };
else {
  const c = BLIND.find((x) => x.id === id);
  pack = { ...streaming, id, init(ctx) {
    const L = ctx.levers, mk = { ...c.market, tiers: c.market.tiers.map((t) => ({ ...t })) };
    if (L.blindPrice != null) { const d = L.blindPrice - mk.tiers[0].old; mk.tiers.forEach((t) => { t.new = Math.round((t.old + Math.max(0, d)) * 100) / 100; }); mk.tiers[0].new = L.blindPrice; }
    if (L.framing) mk.reason = L.framing === 'costs' ? 'costs' : L.framing === 'reason' ? 'content' : 'none';
    mk.allowOffers = true;
    ctx.sc.market = L.blindBase ? noHike(mk) : mk;
    return streaming.init.call(streaming, ctx);
  } };
}
const co = COMPANIES.find((x) => x.id === id);
const scale = id === 'gym' ? 2e6 : id === 'peacock' ? 41e6 : 54e6;
const w = world(12000);
const opts = { nFutures: 40, seed: 2026, posterior: cal.posterior };
const baseLevers = id === 'gym' ? { ...streaming.defaultLevers, gymStd: 39.99, framing: 'none', saveOffer: 'none', grandfather: 'none', contentDrop: 'none' } : { ...streaming.defaultLevers, blindBase: true };
const base = runFutures(pack, w, baseLevers, opts).summaries;
const prices = co.price.values.filter((v) => v > co.price.from);
const reasons = co.reasons.map(([v]) => v), offers = co.offers ? co.offers.map(([v]) => v) : ['none'];
const plans = [];
const t0 = Date.now();
for (const price of prices) for (const framing of reasons) for (const saveOffer of offers) {
  const lv = { [co.price.key]: price, framing, saveOffer };
  const s = runFutures(pack, w, { ...streaming.defaultLevers, ...lv }, opts).summaries;
  const gains = s.map((x, i) => x.year1 - base[i].year1).sort((a, b) => a - b);
  const lost = s.map((x, i) => x.subsLost - base[i].subsLost).sort((a, b) => a - b);
  const q = (v, p) => v[Math.min(v.length - 1, Math.floor(p * v.length))];
  plans.push({ levers: lv, gainP50: q(gains, 0.5), gainP10: q(gains, 0.1), gainP90: q(gains, 0.9), lossPct: q(lost, 0.5) / scale, pGain: gains.filter((g) => g > 0).length / gains.length });
}
const ok = plans.filter((p) => p.lossPct <= 0.015 && p.pGain >= 0.9).sort((a, b) => b.gainP50 - a.gainP50);
const pick = ok[0] || [...plans].sort((a, b) => a.lossPct - b.lossPct)[0];
const label = (lv) => `${co.priceLabel || 'Standard'} $${lv[co.price.key]} · ${co.reasons.find(([v]) => v === lv.framing)[1]}${co.offers ? ' · ' + co.offers.find(([v]) => v === lv.saveOffer)[1] : ''}`;
const out = { created: new Date().toISOString(), company: id, plansSearched: plans.length, futures: 40, eligible: ok.length, pick: { ...pick, label: label(pick.levers), withinLimits: ok.length > 0 }, plans };
writeJSON(`data/results/search_${id}.json`, out);
console.log(id, `${plans.length} plans in ${((Date.now() - t0) / 1000).toFixed(0)}s`, '→', out.pick.label, `gain ${(pick.gainP50 / 1e6).toFixed(1)}M, lost ${(pick.lossPct * 100).toFixed(2)}%, pass ${(pick.pGain * 100).toFixed(0)}%, eligible ${ok.length}`);
