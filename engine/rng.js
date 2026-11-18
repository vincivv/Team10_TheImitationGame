// Seeded PRNG (sfc32). Same seed -> same world, so strategies can be compared on identical futures.
export function sfc32(a, b, c, d) {
  return function () {
    a |= 0; b |= 0; c |= 0; d |= 0;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
}

export function mix(...xs) {
  let h = 0x811c9dc5;
  for (const x of xs) {
    h ^= (x * 2654435761) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
    h ^= h >>> 15;
  }
  return h >>> 0;
}

export function makeRng(seed) {
  const s = seed >>> 0;
  const r = sfc32(0x9e3779b9, 0x243f6a88 ^ s, 0xb7e15162, s ^ 0x5bd1e995);
  for (let i = 0; i < 12; i++) r();
  let spare = null;
  const rng = () => r();
  rng.normal = () => {
    if (spare !== null) { const v = spare; spare = null; return v; }
    let u = 0, v = 0;
    while (u === 0) u = r();
    v = r();
    const m = Math.sqrt(-2 * Math.log(u));
    spare = m * Math.sin(2 * Math.PI * v);
    return m * Math.cos(2 * Math.PI * v);
  };
  rng.int = (n) => Math.floor(r() * n);
  rng.pick = (arr) => arr[Math.floor(r() * arr.length)];
  rng.chance = (p) => r() < p;
  return rng;
}

export const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
export const sigmoid = (x) => 1 / (1 + Math.exp(-x));

// Keyed randomness: every draw is a pure hash of (seed, a, b, c), e.g. (person, week, purpose).
// Twin futures that share a seed get identical luck for every person and week, so the
// difference between them is the decision's effect, not noise (common random numbers at
// the level of each individual draw, not just each future).
const fmix = (h) => {
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16; return h;
};
export function keyed(seed) {
  const s = fmix((seed >>> 0) ^ 0x9e3779b9);
  const u = (a, b = 0, c = 0) => {
    let h = fmix(s ^ Math.imul((a | 0) + 1, 0x9e3779b1));
    h = fmix(h ^ Math.imul((b | 0) + 1, 0x85ebca77));
    h = fmix(h ^ Math.imul((c | 0) + 1, 0xc2b2ae3d));
    return (h >>> 0) / 4294967296;
  };
  u.normal = (a, b = 0, c = 0) => {
    const u1 = Math.max(1e-12, u(a, b, c)), u2 = u(a, b, c ^ 0x5bd1e995);
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
  return u;
}
// Stable small integer id for a string key (used to give each process its own noise stream).
export function strId(str) { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193); return h >>> 0; }
