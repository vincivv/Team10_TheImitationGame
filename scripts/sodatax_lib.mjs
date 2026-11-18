// Shared helpers for the soda-tax test and checks.
import { world } from './lib.mjs';
import { simulate } from '../engine/core.js';
import { sodatax, CITIES } from '../packs/sodatax.js';

export const N_MAX = 3000;
export const cityWorld = (key) => world(N_MAX, { filter: (cols, i, meta) => meta.states[cols.state[i]] === CITIES[key].state });
// One tax-vs-no-tax twin pair on the same seed, measured the way the studies measure it.
export function outcome(w, key, params, seed, over = {}) {
  const c = { ...CITIES[key], ...over };
  const A = simulate(sodatax, w, { market: c, params, seed, weeks: c.weeks }).summary;
  const B = simulate(sodatax, w, { market: { ...c, tax: 0 }, params, seed, weeks: c.weeks }).summary;
  return {
    vol: A.volChain / B.volChain - 1,
    offset: (A.volOut - B.volOut) / Math.max(1e-9, B.volChain - A.volChain),
    pt: (A.priceChain - B.priceChain) / c.tax,
    drink: (A.volChain + A.volIndep + A.volOut) / (B.volChain + B.volIndep + B.volOut) - 1, // total taxed-drink buying, anywhere
  };
}
