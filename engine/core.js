// The time-horizon engine. Scenario-agnostic: a pack supplies options, people's step rule,
// environment processes, events, actors and metrics; the core supplies the clock, the
// environment layer, actors' cadence, social-network exposure, frames for the dot view and
// keyed randomness.
//
// Each week:  environment moves → scheduled events → actors decide → game master → people → measure
import { makeRng, mix, keyed } from './rng.js';
import { buildNetwork, computeExposure } from './network.js';
import { initEnvironment, stepEnvironment, recordEnvironment } from './environment.js';
import { LAWS } from './mind.js';

export function prepare(pack, world) {
  if (!world.packs[pack.id]) {
    const net = buildNetwork(world, pack.network || {});
    world.packs[pack.id] = { net, ...pack.prepare(world) };
  }
  return world.packs[pack.id];
}

/**
 * Run one future.
 * scenario: { levers, params, seed, weeks, market, frames: nDisplay | 0, keepCtx }
 */
export function simulate(pack, world, scenario) {
  const data = prepare(pack, world);
  const n = world.n;
  const weeks = scenario.weeks ?? pack.weeks;
  const seed = scenario.seed ?? 1;
  const ctx = {
    pack, world, data, n, weeks, t: 0,
    sc: scenario,
    levers: { ...pack.defaultLevers, ...(scenario.levers || {}) },
    params: { ...pack.defaultParams, ...(scenario.params || {}) },
    rng: makeRng(mix(seed, 303)), // legacy stream; packs use the keyed draws below
    u: keyed(mix(seed, 313)),     // people:      u(person, week, purpose)
    ku: keyed(mix(seed, 909)),    // environment and actors: ku(process, week, draw)
    env: {}, series: [], actorLog: [], events: [], laws: null,
    recent: new Float32Array(n), exposure: new Float32Array(n),
  };
  // Shared behaviour laws (engine/mind.js); a fit may learn any of them by passing the same key in params.
  ctx.laws = { ...LAWS };
  for (const k of Object.keys(LAWS)) if (ctx.params[k] !== undefined) ctx.laws[k] = ctx.params[k];
  pack.init(ctx);
  initEnvironment(ctx);
  applyHistory(pack, world, scenario, ctx, seed);
  const nDisp = Math.min(scenario.frames || 0, n);
  const frames = nDisp ? new Uint8Array(nDisp * (weeks + 1)) : null;
  if (frames) for (let i = 0; i < nDisp; i++) frames[i] = pack.code(ctx, i);
  for (let t = 0; t < weeks; t++) {
    ctx.t = t;
    if (t > 0) stepEnvironment(ctx);
    pack.events?.(ctx);
    for (const actor of pack.actors || []) {
      if (actor.active && !actor.active(ctx)) continue;
      if ((t - (actor.offset || 0)) % actor.every === 0 && t >= (actor.offset || 0)) {
        const move = actor.decide(ctx);
        actor.apply(ctx, move);
        ctx.actorLog.push({ t, actor: actor.id, ...move });
      }
    }
    pack.gameMaster?.(ctx);
    computeExposure(data.net, ctx.recent, ctx.exposure, n);
    pack.step(ctx);
    for (let i = 0; i < n; i++) ctx.recent[i] *= 0.5; // neighbours' switches fade over ~2 weeks
    const row = pack.measure(ctx);
    recordEnvironment(ctx, row);
    ctx.series.push(row);
    if (frames) { const b = (t + 1) * nDisp; for (let i = 0; i < nDisp; i++) frames[b + i] = pack.code(ctx, i); }
  }
  return {
    series: ctx.series, actorLog: ctx.actorLog, events: ctx.events,
    summary: pack.summarize(ctx), frames, nDisp, ctx: scenario.keepCtx ? ctx : undefined,
  };
}

// History: nobody starts from a blank slate. A scenario (or its market) can carry
//   history.env  - the world's state on day 0, set from public facts (e.g. how much rivals raised prices last year)
//   history.past - earlier shocks, replayed under the same rules; the pack's carry() keeps what they leave behind
//                  in people (unadapted reference prices, lingering anger), faded over the gap since then.
// Twin futures share the same history, so it never leaks into a plan's measured effect.
function applyHistory(pack, world, scenario, ctx, seed) {
  const h = scenario.history !== undefined ? scenario.history : scenario.market?.history;
  if (!h) return;
  if (h.env) Object.assign(ctx.env, h.env);
  if (h.past && pack.carry) {
    h.past.forEach((ep, k) => {
      const past = simulate(pack, world, { ...scenario, ...ep.scenario, history: null, levers: scenario.levers, seed: mix(seed, 777, k), weeks: ep.weeks ?? 12, frames: 0, keepCtx: true });
      pack.carry(ctx, past.ctx, ep.gapWeeks ?? 52);
    });
  }
}
