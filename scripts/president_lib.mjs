// Shared helpers for the presidential backtest.
import { world, readJSON } from './lib.mjs';
import { simulate } from '../engine/core.js';
import { president, STATES } from '../packs/president.js';

export const REAL = readJSON('data/elections/president_states.json');
export const usWorld = () => world(71160);   // every Nemotron persona we carry (all 50 states + DC)
export const anchorOf = (year) => Object.fromEntries(STATES.map((s) => [s, REAL.states[s][year]]));
// Run election `year`, starting from the real result of `year - 4` (history replay of that campaign).
export function runElection(w, year, params, seed) {
  const prev = year - 4;
  const sc = { year, params, seed, anchorReal: anchorOf(prev), history: { past: [{ scenario: { year: prev }, weeks: 12, gapWeeks: 208 }] } };
  return simulate(president, w, sc).summary;
}
// Swing toward the Republican, in two-party share, by state (model) — real swing for comparison.
export const realSwing = (year) => Object.fromEntries(STATES.map((s) => [s, REAL.states[s][year] - REAL.states[s][year - 4]]));
