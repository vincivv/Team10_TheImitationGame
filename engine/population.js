// Population: Nemotron personas -> households with derived traits and survey weights.
import { makeRng, mix, clamp, sigmoid } from './rng.js';

// Annual personal income by occupation keyword (rough BLS-style medians; tagged "guessed").
const WAGE_RULES = [
  [/surgeon|physician|dentist|lawyer|pharmacist|chief_executive|actuar|airline_pilot|podiatrist|optometrist/, 150000],
  [/software|computer|engineer|data_scien|architect|manager|analyst|financial|accountant|nurse_practitioner|economist|scientist|physical_therap/, 92000],
  [/registered_nurse|teacher|postsecondary|police|electrician|plumber|supervisor|technician|designer|sales_rep|insurance|real_estate|social_worker|counselor|firefighter/, 62000],
  [/driver|carpenter|construction|mechanic|production|assembler|secretary|administrative|customer_service|clerk|machinist|welder|installer|painter|bookkeep|receptionist|operator/, 44000],
  [/cashier|retail|fast_food|food|cook|server|waiter|janitor|maid|housekeeping|stocker|laborer|aide|childcare|personal_care|dishwasher|security|bartender|farmworker|grounds/, 31000],
];
const EDU_MULT = [0.7, 0.75, 0.9, 1.0, 1.05, 1.3, 1.6];

export function personalIncome(occ, edu, age, rng) {
  let base;
  if (occ === 'not_in_workforce' || occ === 'no_occupation' || occ === 'unknown') {
    base = age >= 65 ? 32000 : age < 25 ? 9000 : 14000;
  } else {
    base = 50000;
    for (const [re, w] of WAGE_RULES) if (re.test(occ)) { base = w; break; }
    base *= EDU_MULT[edu] ?? 1;
    const ageCurve = age < 25 ? 0.65 : age < 35 ? 0.9 : age < 55 ? 1.08 : age < 65 ? 1.02 : 0.8;
    base *= ageCurve;
  }
  return base * Math.exp(0.35 * rng.normal());
}

// Build the universal layer of the world: demographics + psychology for n adults.
export function buildWorld(personas, { n = 20000, offset = 0, seed = 1, filter = null } = {}) {
  const { cols, meta } = personas;
  const rng = makeRng(mix(seed, 101));
  const idx = [];
  for (let i = offset; i < cols.age.length && idx.length < n; i++) {
    if (!filter || filter(cols, i, meta)) idx.push(i);
  }
  n = idx.length;
  const w = {
    n, seed, meta, src: Int32Array.from(idx),
    age: new Uint8Array(n), female: new Uint8Array(n), edu: new Uint8Array(n), mar: new Uint8Array(n),
    occ: new Int16Array(n), state: new Uint8Array(n), big: new Uint8Array(n), tv: new Uint8Array(n),
    sport: new Uint8Array(n), game: new Uint8Array(n), faith: new Uint8Array(n), frugal: new Uint8Array(n),
    outdoor: new Uint8Array(n), eth: new Uint8Array(n),
    income: new Float32Array(n), hh: new Uint8Array(n), kids: new Uint8Array(n),
    O: new Float32Array(n), C: new Float32Array(n), E: new Float32Array(n), A: new Float32Array(n), N: new Float32Array(n),
    lambda: new Float32Array(n), attn: new Float32Array(n), fair: new Float32Array(n), social: new Float32Array(n),
    habitRate: new Float32Array(n), weight: new Float64Array(n).fill(1), packs: {},
  };
  for (let j = 0; j < n; j++) {
    const i = idx[j];
    const age = cols.age[i];
    w.age[j] = age; w.female[j] = cols.sex[i]; w.edu[j] = cols.edu[i]; w.mar[j] = cols.mar[i];
    w.occ[j] = cols.occ[i]; w.state[j] = cols.state[i]; w.big[j] = cols.big[i]; w.tv[j] = cols.tv[i];
    w.sport[j] = cols.sport[i]; w.game[j] = cols.game[i]; w.faith[j] = cols.faith[i];
    w.frugal[j] = cols.frugal[i]; w.outdoor[j] = cols.outdoor[i]; w.eth[j] = cols.eth[i];
    const occName = meta.occupations[cols.occ[i]];
    const married = cols.mar[i] === 1;
    const own = personalIncome(occName, cols.edu[i], age, rng);
    const spouse = married ? Math.max(0, 0.75 * own * Math.exp(0.5 * rng.normal())) : 0;
    w.income[j] = own + spouse;
    const kidP = married ? (age >= 25 && age <= 50 ? 0.62 : age < 60 ? 0.25 : 0.03) : (age >= 25 && age <= 45 ? 0.22 : 0.04);
    const kids = rng() < kidP ? 1 + (rng() < 0.55 ? 1 : 0) + (rng() < 0.2 ? 1 : 0) : 0;
    w.kids[j] = kids;
    w.hh[j] = (married ? 2 : 1) + kids + (!married && age < 30 && rng() < 0.4 ? 1 : 0);
    // Big Five T-scores (mean 50, SD 10). Age/sex directions follow Soto et al. 2011; magnitudes guessed.
    const a = age - 40;
    w.O[j] = clamp(50 - 0.05 * a + 1.5 * (cols.edu[i] - 3) + 10 * rng.normal(), 20, 80);
    w.C[j] = clamp(50 + 0.12 * a + 10 * rng.normal(), 20, 80);
    w.E[j] = clamp(50 - 0.04 * a + 10 * rng.normal(), 20, 80);
    w.A[j] = clamp(50 + 0.1 * a + (cols.sex[i] ? 2 : 0) + 10 * rng.normal(), 20, 80);
    w.N[j] = clamp(50 - 0.08 * a + (cols.sex[i] ? 3 : 0) + 10 * rng.normal(), 20, 80);
    // Universal behavioural traits
    w.lambda[j] = clamp(1.96 * Math.exp(0.25 * rng.normal()), 1, 4);               // Brown et al. 2024 meta-analysis
    w.attn[j] = 2 * sigmoid((w.C[j] - 50) / 12 + 0.6 * cols.frugal[i] + (age > 55 ? 0.3 : 0) - 0.3); // ~mean 1
    w.fair[j] = clamp(1 + (w.A[j] - 50) / 40 + (w.N[j] - 50) / 50 + 0.2 * rng.normal(), 0.3, 2.2);
    w.social[j] = clamp(1 + (w.E[j] - 50) / 30 + (age < 30 ? 0.3 : 0) + 0.15 * rng.normal(), 0.2, 2.2);
    w.habitRate[j] = 0.27 * Math.exp(0.3 * rng.normal());
  }
  return w;
}

// Raking (iterative proportional fitting): reweight so marginals match a target profile.
// dims: [{ code: (i) => category index, target: [shares...] }]
export function rake(world, dims, { total = 1, iters = 40 } = {}) {
  const { n } = world;
  const wt = new Float64Array(n).fill(1);
  const codes = dims.map((d) => { const c = new Int16Array(n); for (let i = 0; i < n; i++) c[i] = d.code(i); return c; });
  for (let it = 0; it < iters; it++) {
    dims.forEach((d, k) => {
      const sums = new Float64Array(d.target.length);
      let all = 0;
      for (let i = 0; i < n; i++) { sums[codes[k][i]] += wt[i]; all += wt[i]; }
      const f = d.target.map((t, c) => (sums[c] > 0 ? (t * all) / sums[c] : 1));
      for (let i = 0; i < n; i++) wt[i] *= f[codes[k][i]];
    });
  }
  // Trim extreme weights (cap at 5x mean) to keep the sample effective size sane.
  let s = 0; for (let i = 0; i < n; i++) s += wt[i];
  const cap = (5 * s) / n;
  s = 0;
  for (let i = 0; i < n; i++) { if (wt[i] > cap) wt[i] = cap; s += wt[i]; }
  for (let i = 0; i < n; i++) wt[i] *= total / s;
  return wt;
}

export const ageBucket = (age) => (age < 35 ? 0 : age < 55 ? 1 : 2);
