// Homophily small-world network: people are sorted by similarity, linked to their nearest
// neighbours in that order (a ring lattice), and a fraction of links are rewired at random.
import { makeRng, mix } from './rng.js';

export function buildNetwork(world, { k = 10, rewire = 0.1, key = null } = {}) {
  const { n } = world;
  const rng = makeRng(mix(world.seed, 202));
  const keyOf = key || ((i) => world.state[i] * 1000 + Math.floor(world.age[i] / 10) * 10 + world.edu[i]);
  const order = Array.from({ length: n }, (_, i) => i);
  const kv = order.map((i) => keyOf(i) + rng() * 0.5);
  order.sort((a, b) => kv[a] - kv[b]);
  const nb = new Int32Array(n * k);
  const half = k / 2;
  for (let p = 0; p < n; p++) {
    const i = order[p];
    let c = 0;
    for (let d = 1; d <= half; d++) {
      for (const s of [-1, 1]) {
        let j = order[(p + s * d + n) % n];
        if (rng() < rewire) j = rng.int(n);
        nb[i * k + c++] = j;
      }
    }
  }
  return { k, nb };
}

// exposure[i] = sum of recent switching among i's neighbours (recent[] decays each week).
export function computeExposure(net, recent, exposure, n) {
  const { k, nb } = net;
  for (let i = 0; i < n; i++) {
    let s = 0;
    const b = i * k;
    for (let c = 0; c < k; c++) s += recent[nb[b + c]];
    exposure[i] = s;
  }
}
