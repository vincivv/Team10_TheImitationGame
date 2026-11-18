// The universal "mind loop" primitives shared by every scenario pack.
// Attention gate -> fading memory (anger) -> habit -> reference point -> loss-averse utility -> noisy choice.

// Power-law forgetting (ACT-R, d = 0.5) approximated by a fast + slow exponential pair,
// so memory updates are O(1) per person per week.
export const MEMORY = { fastDecay: 0.55, slowDecay: 0.93, fastShare: 0.6 };

export function addMemory(fast, slow, i, amount) {
  fast[i] += amount * MEMORY.fastShare;
  slow[i] += amount * (1 - MEMORY.fastShare);
}
export function decayMemory(fast, slow, n) {
  for (let i = 0; i < n; i++) { fast[i] *= MEMORY.fastDecay; slow[i] *= MEMORY.slowDecay; }
}

// Probability that at least one of several independent salient events gets noticed.
export function attention(probs) {
  let miss = 1;
  for (const p of probs) miss *= 1 - p;
  return 1 - miss;
}

// Habit: H <- H + rate * (stayed - H)
export const habitStep = (H, rate, stayed) => H + rate * ((stayed ? 1 : 0) - H);

// Reference point adapts toward what is paid / experienced.
export const refStep = (ref, actual, rho) => ref + rho * (actual - ref);

// Loss-averse value of a price relative to the reference price.
export const lossTerm = (price, ref, lambda) => (price > ref ? lambda * (price - ref) : 0);

// Choice: P = (1 - eps) * softmax(V / tau) + eps / K. Returns the chosen index.
export function choose(V, K, tau, eps, rng) {
  if (rng() < eps) return Math.floor(rng() * K);
  let max = -Infinity;
  for (let k = 0; k < K; k++) if (V[k] > max) max = V[k];
  let sum = 0;
  const P = choose._buf || (choose._buf = new Float64Array(16));
  for (let k = 0; k < K; k++) { P[k] = Math.exp((V[k] - max) / tau); sum += P[k]; }
  let u = rng() * sum;
  for (let k = 0; k < K; k++) { u -= P[k]; if (u <= 0) return k; }
  return K - 1;
}

export function softmaxProbs(V, tau) {
  const max = Math.max(...V);
  const e = V.map((v) => Math.exp((v - max) / tau));
  const s = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / s);
}

// Same choice rule, driven by two supplied uniforms (keyed randomness): u1 decides the tremble,
// u2 picks the option.
export function chooseU(V, K, tau, eps, u1, u2) {
  if (u1 < eps) return Math.min(K - 1, Math.floor(u2 * K));
  let max = -Infinity;
  for (let k = 0; k < K; k++) if (V[k] > max) max = V[k];
  let sum = 0;
  const P = chooseU._buf || (chooseU._buf = new Float64Array(16));
  for (let k = 0; k < K; k++) { P[k] = Math.exp((V[k] - max) / tau); sum += P[k]; }
  let u = u2 * sum;
  for (let k = 0; k < K; k++) { u -= P[k]; if (u <= 0) return k; }
  return K - 1;
}
