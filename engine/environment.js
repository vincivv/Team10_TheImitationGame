// The environment layer: the world around the actors, stepped every week.
// A pack describes its environment as a list of processes built from a small library of
// shapes. Each process has outside shocks (keyed randomness, so every strategy and every
// twin future faces the same outside world) plus an optional `drive` term that feeds on
// what the actors did, which is what makes the world react to them.
//
// Shapes:
//   ar1      mean-reverting drift with optional jumps (indices: confidence, mood, crowding)
//   regime   Markov switching between named states (normal / downturn)
//   hawkes   self-exciting intensity: each burst raises the next (viral buzz; Crane & Sornette 2008)
//   ratchet  a level that only moves up in steps (industry prices)
//   custom   anything else (e.g. a vector of issue saliences)
import { clamp, strId } from './rng.js';

const val = (x, ctx, v) => (typeof x === 'function' ? x(ctx, v) : x);

export function ar1(spec) {
  return {
    show: true, ...spec, kind: 'ar1',
    init: (ctx) => val(spec.start ?? spec.mu ?? 0, ctx),
    step(ctx, x, noise) {
      const mu = val(spec.mu ?? 0, ctx, x), phi = val(spec.phi ?? 0.8, ctx, x), sd = val(spec.sd ?? 0, ctx, x);
      let nx = mu + phi * (x - mu) + sd * noise.normal(0);
      if (spec.jump) {
        const p = val(spec.jump.p, ctx, x);
        if (noise.u(1) < p) {
          const size = val(spec.jump.size, ctx, x) * (0.6 + 0.8 * noise.u(2));
          nx += size;
          if (spec.jump.text) ctx.events.push({ t: ctx.t, type: 'world', text: val(spec.jump.text, ctx, noise.u(3)) });
        }
      }
      if (spec.drive) nx += spec.drive(ctx, x);
      return clamp(nx, spec.lo ?? -Infinity, spec.hi ?? Infinity);
    },
  };
}

export function regime(spec) {
  // spec.states: names; spec.leave(ctx, s) -> weekly probability of leaving state s; spec.next(ctx, s, u) -> new state
  return {
    show: false, ...spec, kind: 'regime',
    init: (ctx) => val(spec.start ?? 0, ctx),
    step(ctx, s, noise) {
      const p = spec.leave(ctx, s);
      if (noise.u(0) < p) {
        const ns = spec.next ? spec.next(ctx, s, noise.u(1)) : (s + 1) % spec.states.length;
        if (spec.onSwitch) { const text = spec.onSwitch(ctx, s, ns); if (text) ctx.events.push({ t: ctx.t, type: 'world', text }); }
        return ns;
      }
      return s;
    },
  };
}

export function hawkes(spec) {
  // x' = decay * x + base + excite(ctx) + spark;  sparks are rare outside bursts
  return {
    show: true, ...spec, kind: 'hawkes',
    init: (ctx) => val(spec.start ?? 0, ctx),
    step(ctx, x, noise) {
      let nx = val(spec.decay ?? 0.5, ctx, x) * x + val(spec.base ?? 0, ctx, x) + (spec.excite ? spec.excite(ctx, x) : 0);
      if (spec.spark && noise.u(0) < val(spec.spark.p, ctx, x)) {
        nx += val(spec.spark.size, ctx, x) * (0.6 + 0.8 * noise.u(1));
        if (spec.spark.text) ctx.events.push({ t: ctx.t, type: 'world', text: val(spec.spark.text, ctx, noise.u(2)) });
      }
      return clamp(nx, spec.lo ?? 0, spec.hi ?? Infinity);
    },
  };
}

export function ratchet(spec) {
  return {
    show: true, ...spec, kind: 'ratchet',
    init: (ctx) => val(spec.start ?? 0, ctx),
    step(ctx, x, noise) {
      let nx = x + val(spec.drift ?? 0, ctx, x);
      if (spec.jump && noise.u(0) < val(spec.jump.p, ctx, x)) {
        nx += val(spec.jump.size, ctx, x);
        if (spec.jump.text) ctx.events.push({ t: ctx.t, type: 'world', text: val(spec.jump.text, ctx, noise.u(1)) });
      }
      if (spec.drive) nx += spec.drive(ctx, x);
      return clamp(nx, spec.lo ?? -Infinity, spec.hi ?? Infinity);
    },
  };
}

export function custom(spec) {
  return { show: false, ...spec, kind: 'custom' };
}

// A display-only entry: a value the pack keeps up to date elsewhere (e.g. press heat in the game master).
export function display(spec) {
  return { show: true, ...spec, kind: 'display', init: spec.init || ((ctx) => ctx.env[spec.key] ?? 0), step: (ctx, x) => x };
}

function noiseFor(ctx, id) {
  const t = ctx.t;
  return { u: (j) => ctx.ku(id, t, j), normal: (j) => ctx.ku.normal(id, t, 100 + j) };
}

export function initEnvironment(ctx) {
  const procs = ctx.pack.environment || [];
  ctx.envProcs = procs.map((p) => ({ p, id: strId(p.key) }));
  for (const { p, id } of ctx.envProcs) ctx.env[p.key] = p.init(ctx, noiseFor(ctx, id));
}

/** Step every process one week (called at the start of weeks 1, 2, ...). Order matters: earlier processes can feed later ones. */
export function stepEnvironment(ctx) {
  for (const { p, id } of ctx.envProcs) {
    if (p.kind === 'display') continue;
    ctx.env[p.key] = p.step(ctx, ctx.env[p.key], noiseFor(ctx, id));
  }
}

/** Copy the visible environment into this week's metrics row. */
export function recordEnvironment(ctx, row) {
  for (const { p } of ctx.envProcs) {
    if (!p.show) continue;
    const v = p.read ? p.read(ctx) : ctx.env[p.key];
    if (typeof v === 'number') row[p.key] = v;
    else if (Array.isArray(v) || ArrayBuffer.isView(v)) row[p.key] = Array.from(v);
  }
}

export const envKeys = (pack) => (pack.environment || []).filter((p) => p.show && !p.vector).map((p) => p.key);
