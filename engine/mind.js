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

// ---------------------------------------------------------------------------------------------
// Cross-domain response laws (v3). Shared by every pack, so a new scenario inherits them instead
// of re-tuning them. Values are literature priors, not fitted to any one scenario.
//   felt loss:  proportional change x = Δ/ref, a small dead zone (θ ≈ 8%: Pauwels et al. 2003 find
//               12–16% for packaged goods; Kalyanaram & Little 1994), diminishing sensitivity
//               x^0.8 (Imai et al. 2025 meta-analysis), scaled by each person's loss aversion λ
//               (Brown et al. 2024: mean 1.96). Convexity in shock size comes from people's
//               different tolerances, not from the value curve.
//   reference:  adapts slowly after a loss and fast after a gain (Arkes et al. 2008), so a higher
//               price keeps hurting on every bill instead of vanishing in weeks.
//   want → act: deciding to leave and leaving are separate. ~55% of people are inert and act on an
//               unwanted subscription at ~14–19%/month (Miller, Sahni & Strulov-Shlain; DellaVigna &
//               Malmendier 2006: 2.3-month average lag); reminders (a bill, a renewal, a card change)
//               multiply the chance 3–4× (Einav, Klopack & Mahoney 2025).
export const LAWS = {
  beta: 0.8, theta: 0.08, width: 0.03,             // felt-loss curve
  refDown: 0.1,                                     // weekly reference adaptation after a gain (price cut)
  inertShare: 0.55, inertAct: 0.04, activeAct: 0.8, // weekly follow-through on a decision to leave
  reminderMult: 3.5,
  socialPerFriend: 0.05,                            // +5% hazard per friend who just left (Bailey et al. 2022: 2–4%; Aral et al. 2009 on homophily)
};

/** Felt size of an adverse change x = Δ/ref (0 for improvements): smooth dead zone, then x^beta. */
export function felt(x, L = LAWS) {
  if (!(x > 0)) return 0;
  const z = (x - L.theta) / L.width;
  const xe = L.width * (z > 30 ? z : Math.log1p(Math.exp(z)));
  return Math.pow(xe, L.beta);
}

/** Felt loss in the same units as the price: λ · ref · felt((p − ref)/ref). */
export const feltLoss = (p, ref, lambda, L = LAWS) => (ref > 0 ? lambda * ref * felt((p - ref) / ref, L) : 0);

/** Reference point that moves toward what is paid: slowly upward (after a loss), quickly downward. */
export const refStepAsym = (ref, paid, up, down = LAWS.refDown) => ref + (paid > ref ? up : down) * (paid - ref);

/** Weekly chance that someone who has decided to leave actually does it this week. */
export const actProb = (inert, reminder, L = LAWS) => Math.min(1, (inert ? L.inertAct : L.activeAct) * (reminder ? L.reminderMult : 1));
