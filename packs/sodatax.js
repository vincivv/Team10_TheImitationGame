// Scenario pack: a city puts a per-ounce tax on sweetened drinks.
// Built on the same unchanged engine core as Streamly and District 9, as an out-of-domain test:
// nothing here is about streaming. Households (Nemotron personas of the city's state) choose each
// week where to buy their drinks: an in-city chain store, an in-city corner store, a store outside
// the city line, an untaxed substitute, or nothing. Retailers are actors that re-price every four
// weeks to maximise profit against the households' live demand, so the price pass-through is an
// outcome of the simulation, not an input. Border stores advertise once city shoppers show up.
//
// City inputs are only public facts (tax rate, what is taxed, where it is collected, land area,
// how much of the city line borders untaxed land, car ownership, when it started). The behaviour
// parameters are shared by every city and fitted on the OTHER cities (scripts/sodatax_test.mjs).
import { clamp, sigmoid, strId } from '../engine/rng.js';
import { chooseU, addMemory, decayMemory, feltLoss, refStepAsym } from '../engine/mind.js';
import { ar1, hawkes, custom, display } from '../engine/environment.js';

// keyed-draw purposes u(person, week, purpose)
const P = { R: 1, TH: 2, CAR: 3, JOB: 4, CH1: 5, CH2: 6, NOTICE: 7, LEARN: 8, NONE: 9, SUB: 10, IND: 11, DIET: 12 };
const BORDER_ID = strId('border-stores');

// Public facts per city. landFrac = share of the city line that touches untaxed land with stores
// (the rest is water or another taxed city), read off a map; carShare = households with a vehicle (ACS, rounded).
export const CITIES = {
  philadelphia: { name: 'Philadelphia', state: 'PA', tax: 1.5, diet: true, point: 'shelf', areaKm2: 347, landFrac: 0.6, carShare: 0.68, startWeek: 0, weeks: 52, pop: 1.58e6, when: 'Jan 2017' },
  seattle: { name: 'Seattle', state: 'WA', tax: 1.75, diet: false, point: 'shelf', areaKm2: 217, landFrac: 0.3, carShare: 0.84, startWeek: 0, weeks: 52, pop: 0.74e6, when: 'Jan 2018' },
  cook: { name: 'Cook County', state: 'IL', tax: 1.0, diet: true, point: 'register', areaKm2: 2448, landFrac: 0.8, carShare: 0.8, startWeek: 31, weeks: 17, pop: 5.2e6, when: 'Aug–Nov 2017' },
  oakland: { name: 'Oakland', state: 'CA', tax: 1.0, diet: false, point: 'shelf', areaKm2: 144, landFrac: 0.5, carShare: 0.83, startWeek: 26, weeks: 52, pop: 0.43e6, when: 'Jul 2017' },
};
// What the published evaluations measured (chain-store sales vs a comparison city).
// vol = change in taxed volume sold in the city; offset = border-area sales gain as a share of the city's loss;
// pt = price rise paid by shoppers as a share of the tax.
export const REAL = {
  philadelphia: { vol: -0.51, offset: 0.244, pt: 0.68, src: 'Roberto et al., JAMA 2019 (volume, border); Petimar et al. 2022 (68% pass-through)' },
  seattle: { vol: -0.22, offset: 0.0, pt: 0.59, src: 'Powell & Leider 2020/2021 (59% pass-through, −22% volume, no significant border shift)' },
  cook: { vol: -0.27, offset: 0.22, pt: 1.13, src: 'Powell et al., Ann Intern Med 2020 (−27% gross, −21% net); Powell & Leider (+1.13¢ on a 1¢ tax)' },
  oakland: { vol: -0.14, offset: 0.46, pt: 0.49, src: 'Léger & Powell, Health Economics 2021 (49% pass-through, −14% volume, 46% offset)' },
};

const P0 = { chain: 5.0, indep: 6.5, out: 5.0, sub: 5.0 }; // ¢/oz before the tax (guessed, typical shelf prices)
const K = 5; // options: 0 city chain, 1 city corner store, 2 outside the city, 3 untaxed substitute, 4 none
// Competing stores of each type (guessed: a handful of chain banners, many corner stores). Each prices on its own.
const BANNERS = { chain: 5, indep: 12 };

export const sodatax = {
  id: 'sodatax',
  name: 'City soda tax',
  weeks: 52,
  network: { k: 8, rewire: 0.1 },
  fanMetrics: ['volChain', 'volOut', 'priceChain', 'heat'],

  environment: [
    hawkes({
      key: 'heat', label: 'News coverage of the tax', tag: 'guessed', fmt: (v) => v.toFixed(2),
      basis: 'Spikes at launch and decays; court rulings, repeal fights and price stories re-ignite it. Feeds how fast people notice the tax and learn that stores outside the city are cheaper.',
      start: (ctx) => (ctx.sc.market.tax > 0 ? 1 : 0), decay: 0.82, base: 0, lo: 0, hi: 2,
      excite: (ctx) => (ctx.sc.market.tax > 0 ? 0.04 * (ctx.env.outAds || 0) : 0),
      spark: { p: (ctx) => (ctx.sc.market.tax > 0 ? 0.05 : 0), size: 0.5, text: 'The tax is back in the news (court fight / price stories)' },
    }),
    custom({
      key: 'season', label: 'Seasonal thirst (× normal)', show: true, tag: 'guessed', fmt: (v) => v.toFixed(2),
      basis: 'Soft-drink sales peak in late July and dip in winter; weather adds week-to-week noise.',
      init: (ctx) => seasonAt(ctx.sc.market.startWeek),
      step(ctx, x, noise) { return seasonAt(ctx.sc.market.startWeek + ctx.t) * Math.exp(0.04 * noise.normal(0)); },
    }),
    ar1({
      key: 'gas', label: 'Gas price ($/gal)', tag: 'guessed', fmt: (v) => `$${v.toFixed(2)}`,
      basis: 'Mean-reverting around $2.60 (2017–18 levels). Scales the cost of driving out of the city.',
      mu: 2.6, phi: 0.92, sd: 0.05, start: 2.6, lo: 1.8, hi: 4,
    }),
    display({ key: 'aware', label: 'Households who noticed the tax', tag: 'guessed', fmt: (v) => `${(v * 100).toFixed(0)}%` }),
    display({ key: 'outAware', label: 'Households who know outside is cheaper', tag: 'guessed', fmt: (v) => `${(v * 100).toFixed(0)}%` }),
  ],

  defaultLevers: {},
  levers: [],
  // Shared behaviour parameters (fitted). Defaults are mid-prior.
  // rhoUp (how fast a higher price starts to feel normal) is a shared engine law, carried over from the Netflix fit.
  defaultParams: { alpha: 0.8, kappa: 0.6, taxAv: 0.4, subPen: 2.0, habit: 1.2, tau: 1, eps: 0.01, rhoUp: 0.025 },

  prepare(world) {
    // Static, city-independent household traits from the persona.
    const n = world.n;
    const d = { q0: new Float32Array(n), dietShare: new Float32Array(n), lowInc: new Uint8Array(n), incZ: new Float32Array(n) };
    const u = (i, j) => hashU(world.src[i], j);
    for (let i = 0; i < n; i++) {
      const age = world.age[i], inc = world.income[i];
      // Heavier sugary-drink buying among younger, male, lower-income households; scales with household size
      // (directions from CDC NHANES SSB-intake reports; magnitudes guessed).
      const f = Math.pow(world.hh[i], 0.6) * (age < 35 ? 1.3 : age < 55 ? 1.05 : 0.75) * (world.female[i] ? 0.85 : 1.15) * (inc < 40000 ? 1.25 : inc > 120000 ? 0.8 : 1);
      d.q0[i] = 100 * f * Math.exp(0.7 * normalFrom(u(i, 1), u(i, 2)) - 0.245);
      d.dietShare[i] = clamp(0.22 + (age > 50 ? 0.12 : 0) + (world.female[i] ? 0.06 : 0) + (inc > 90000 ? 0.06 : 0) + 0.15 * normalFrom(u(i, 3), u(i, 4)), 0, 0.9);
      d.lowInc[i] = inc < 40000 ? 1 : 0;
      d.incZ[i] = Math.log(Math.max(8000, inc) / 60000);
    }
    return d;
  },

  init(ctx) {
    const { n, world, data, params } = ctx;
    const m = ctx.sc.market;
    const R = Math.sqrt(m.areaKm2 / Math.PI);
    const st = (ctx.state = {
      dist: new Float32Array(n), car: new Uint8Array(n), job: new Uint8Array(n), q: new Float32Array(n),
      subPen: new Float32Array(n), indPref: new Float32Array(n), noneC: new Float32Array(n),
      H: new Float32Array(n * K), aware: new Uint8Array(n), outAware: new Uint8Array(n),
      angF: new Float32Array(n), angS: new Float32Array(n), ref: new Float32Array(n), last: new Uint8Array(n),
      wk: new Float64Array(K), price: new Float64Array(K),
    });
    const arc = 2 * Math.PI * m.landFrac;
    for (let i = 0; i < n; i++) {
      const id = world.src[i];
      // Home location: uniform over a disc of the city's area; the land border is one arc of the rim.
      const r = R * Math.sqrt(hashU(id, 20)), th = 2 * Math.PI * hashU(id, 21);
      let dist;
      if (th <= arc) dist = R - r;
      else { const dA = Math.min(th - arc, 2 * Math.PI - th); dist = Math.sqrt(r * r + R * R - 2 * r * R * Math.cos(dA)); }
      st.dist[i] = dist + 0.8; // the nearest store is a little past the line
      st.car[i] = hashU(id, 22) < sigmoid(logit(m.carShare) + 0.9 * data.incZ[i]) ? 1 : 0;
      st.job[i] = hashU(id, 23) < 0.22 ? 1 : 0; // works outside the city (passes stores there anyway)
      st.q[i] = m.diet ? data.q0[i] : data.q0[i] * (1 - data.dietShare[i]);
      // untaxed substitute: easy for people who already drink diet when diet is untaxed
      st.subPen[i] = params.subPen * Math.exp(0.6 * normalFrom(hashU(id, 24), hashU(id, 25))) * (m.diet ? 1 : 1 - 0.8 * data.dietShare[i]);
      st.indPref[i] = -0.4 + 1.0 * data.lowInc[i] + 0.9 * (1 - st.car[i]) + 0.5 * normalFrom(hashU(id, 26), hashU(id, 27));
      st.noneC[i] = 1.7 + 0.5 * normalFrom(hashU(id, 28), hashU(id, 29)); // baseline ~15% of weeks without buying
      st.ref[i] = P0.chain;
    }
    ctx.env.shelf = { chain: 0, indep: 0 }; // ¢/oz added to the shelf price by each retailer type
    ctx.env.outAds = 0;
    ctx.env.outPromo = 0;
    ctx.qMean = st.q.reduce((a, b) => a + b, 0) / n;
    ctx.V = new Float64Array(K);
    // Burn in habits with no tax so week 0 starts from the pre-tax routine.
    const save = m.tax; ctx.taxNow = 0;
    for (let b = 0; b < 8; b++) burnIn(ctx, b);
    ctx.taxNow = save;
    // Retailers priced optimally before the tax: back out each one's margin from its demand slope.
    ctx.margin = {};
    for (const rt of ['chain', 'indep']) {
      const k = rt === 'chain' ? 0 : 1, N = BANNERS[rt];
      const D0 = bannerDemand(ctx, k, 0, N), slope = (bannerDemand(ctx, k, 0.05, N) - bannerDemand(ctx, k, -0.05, N)) / 0.1;
      ctx.margin[rt] = clamp(-D0 / Math.min(-1e-9, slope), 0.2, 4); // ¢/oz: the markup that was optimal before the tax
    }
  },

  actors: [
    retailer('chain', 0, 'City chain stores'),
    retailer('indep', 1, 'City corner stores'),
    {
      id: 'border', every: 4, offset: 4,
      decide(ctx) {
        const share = ctx.state.wk[2] / Math.max(1, sumArr(ctx.state.wk));
        ctx.baseOut ??= share;
        const gain = share / Math.max(1e-6, ctx.baseOut) - 1;
        const ads = gain > 0.15 && ctx.ku(BORDER_ID, ctx.t, 0) < 0.8 ? 1 : 0;
        return { action: ads ? 'advertise' : 'hold', label: ads ? '“No soda tax here” ads and multi-pack deals' : 'No change', gain };
      },
      apply(ctx, mv) {
        ctx.env.outAds = mv.action === 'advertise' ? 1 : Math.max(0, ctx.env.outAds - 0.5);
        ctx.env.outPromo = mv.action === 'advertise' ? 0.3 : ctx.env.outPromo * 0.5; // ¢/oz off at border stores
        if (mv.action === 'advertise') ctx.events.push({ t: ctx.t, type: 'rival', text: 'Stores past the city line advertise tax-free drinks' });
      },
    },
  ],

  gameMaster(ctx) {
    if (ctx.t === 0 && ctx.sc.market.tax > 0) ctx.events.push({ t: 0, type: 'world', text: `${ctx.sc.market.name} soda tax takes effect (${ctx.sc.market.tax}¢/oz)` });
  },

  step(ctx) {
    const { n, t, state: st, params, env, u, data } = ctx;
    const m = ctx.sc.market, tax = ctx.taxNow;
    decayMemory(st.angF, st.angS, n);
    st.wk.fill(0);
    let nAware = 0, nOut = 0;
    const heat = env.heat || 0;
    for (let i = 0; i < n; i++) {
      // attention: noticing the tax (price tags, news, receipts)
      if (tax > 0 && !st.aware[i]) {
        const p = 1 - Math.exp(-(0.25 + 0.6 * heat) * ctx.world.attn[i]);
        if (u(i, t, P.NOTICE) < p) { st.aware[i] = 1; addMemory(st.angF, st.angS, i, ctx.world.fair[i]); }
      }
      // learning that stores past the city line are cheaper: news, border ads, neighbours who switched
      if (st.aware[i] && !st.outAware[i]) {
        const p = 1 - Math.exp(-(0.01 + 0.04 * heat + 0.06 * env.outAds + 0.05 * ctx.exposure[i] * ctx.world.social[i]));
        if (u(i, t, P.LEARN) < p) st.outAware[i] = 1;
      }
      nAware += st.aware[i]; nOut += st.outAware[i];
      utilities(ctx, i, 0, 0, ctx.V);
      const k = chooseU(ctx.V, K, params.tau, params.eps, u(i, t, P.CH1), u(i, t, P.CH2));
      // habit stocks
      const b = i * K;
      for (let j = 0; j < K; j++) st.H[b + j] += 0.25 * ((j === k ? 1 : 0) - st.H[b + j]);
      if (k === 2 && st.last[i] !== 2) ctx.recent[i] = 1;
      st.last[i] = k;
      const paid = k === 0 ? P0.chain + env.shelf.chain + (m.point === 'register' ? tax : 0) : k === 1 ? P0.indep + env.shelf.indep + (m.point === 'register' ? tax : 0) : null;
      if (paid !== null) st.ref[i] = refStepAsym(st.ref[i], paid, params.rhoUp, ctx.laws.refDown);
      st.wk[k] += st.q[i] * (env.season || 1);
    }
    env.aware = nAware / n; env.outAware = nOut / n;
  },

  measure(ctx) {
    const { state: st, env } = ctx;
    const m = ctx.sc.market, tax = ctx.taxNow;
    const reg = m.point === 'register' ? tax : 0;
    return {
      t: ctx.t, volChain: st.wk[0], volIndep: st.wk[1], volOut: st.wk[2], volSub: st.wk[3], volNone: st.wk[4],
      priceChain: P0.chain + env.shelf.chain + reg, priceIndep: P0.indep + env.shelf.indep + reg,
      shelfChain: env.shelf.chain, shelfIndep: env.shelf.indep,
    };
  },

  summarize(ctx) {
    const s = ctx.series, sum = (k) => s.reduce((a, r) => a + r[k], 0);
    return {
      volChain: sum('volChain'), volIndep: sum('volIndep'), volOut: sum('volOut'), volSub: sum('volSub'), volNone: sum('volNone'),
      priceChain: sum('priceChain') / s.length, priceIndep: sum('priceIndep') / s.length,
    };
  },

  code(ctx, i) { return ctx.state.last[i]; },
};

// --- people's weekly utilities -----------------------------------------------------------
// dk/dv: a hypothetical shelf change dv (¢/oz) for option dk, used by retailers to test prices.
function utilities(ctx, i, dk, dv, V) {
  const { state: st, params, env, world } = ctx;
  const m = ctx.sc.market, tax = ctx.taxNow;
  const a = params.alpha;
  // what the shopper perceives at the shelf (a register tax is only felt once noticed: Chetty et al. 2009)
  const regFelt = m.point === 'register' ? (st.aware[i] ? tax : 0.15 * tax) : 0;
  const pc = P0.chain + env.shelf.chain + (dk === 0 ? dv : 0) + regFelt;
  const pi = P0.indep + env.shelf.indep + (dk === 1 ? dv : 0) + regFelt;
  const po = P0.out - env.outPromo;
  // anger at the tax makes taxed in-city purchases feel worse (tax aversion), fading like a memory
  const ang = tax > 0 ? params.taxAv * a * tax * Math.min(1.5, st.angF[i] + st.angS[i]) : 0;
  // loss aversion beyond the plain price term, using the engine's shared felt-loss law (dead zone, x^0.8)
  const lam = world.lambda[i];
  const loss = (p) => (p > st.ref[i] ? a * ((lam - 1) / lam) * feltLoss(p, st.ref[i], lam, ctx.laws) : 0);
  // trip out of the city: distance, car, gas, whether you work out there; big buyers amortise the trip
  const load = Math.sqrt(st.q[i] / ctx.qMean);
  const trip = (params.kappa * st.dist[i] * ((env.gas || 2.6) / 2.6) * (st.car[i] ? 1 : 3) * (st.job[i] ? 0.3 : 1)) / load;
  // before learning outside is cheaper, people assume prices there match what they pay in the city
  const poFelt = st.outAware[i] ? po : Math.min(pc, P0.out + (pc - P0.chain));
  const b = i * K, h = params.habit;
  V[0] = -a * pc - loss(pc) - ang + h * st.H[b];
  V[1] = -a * pi - loss(pi) - ang + st.indPref[i] + h * st.H[b + 1];
  V[2] = -a * poFelt - trip + h * st.H[b + 2];
  V[3] = -a * P0.sub - st.subPen[i] + h * st.H[b + 3];
  V[4] = -a * P0.chain - st.noneC[i] + h * 0.5 * st.H[b + 4];
}

// Expected weekly ounces bought from ONE store of type k (one of N competing stores) if it alone moved its
// shelf price by dv while the other N-1 stay put (smooth logit, no tremble).
function bannerDemand(ctx, k, dv, N) {
  const { n, state: st, params } = ctx;
  const V = (bannerDemand._v ||= new Float64Array(K)), W = (bannerDemand._w ||= new Float64Array(K));
  const tau = params.tau;
  let D = 0;
  for (let i = 0; i < n; i++) {
    utilities(ctx, i, 0, 0, V);
    utilities(ctx, i, k, dv, W);
    let mx = -Infinity; for (let j = 0; j < K; j++) if (V[j] > mx) mx = V[j];
    if (W[k] > mx) mx = W[k];
    let s = 0; for (let j = 0; j < K; j++) if (j !== k) s += Math.exp((V[j] - mx) / tau);
    const own = Math.exp((W[k] - mx) / tau) / N;
    s += Math.exp((V[k] - mx) / tau) * (N - 1) / N + own;
    D += st.q[i] * own / s;
  }
  return D;
}

// A retailer type re-prices every four weeks: best response to current demand, moved halfway (menu costs).
function retailer(rt, k, label) {
  return {
    id: rt, every: 4, offset: 0,
    decide(ctx) {
      const m = ctx.sc.market, tax = ctx.taxNow;
      const cur = ctx.env.shelf[rt];
      if (!tax) return { action: 'hold', label: `${label}: no change`, shelf: cur }; // pre-tax prices were already optimal
      const taxCost = m.point === 'shelf' ? tax : 0; // a shelf (distributor) tax is passed to the store in its cost
      const profit = (s) => (ctx.margin[rt] + s - taxCost) * bannerDemand(ctx, k, s - cur, BANNERS[rt]);
      // golden-section search over the shelf change, −0.5×tax .. +1.5×tax (and a little either way with no tax)
      let lo = -0.5 * Math.max(tax, 0.4), hi = 1.5 * Math.max(tax, 0.4);
      const g = 0.618;
      let x1 = hi - g * (hi - lo), x2 = lo + g * (hi - lo), f1 = profit(x1), f2 = profit(x2);
      for (let it = 0; it < 12; it++) {
        if (f1 < f2) { lo = x1; x1 = x2; f1 = f2; x2 = lo + g * (hi - lo); f2 = profit(x2); }
        else { hi = x2; x2 = x1; f2 = f1; x1 = hi - g * (hi - lo); f1 = profit(x1); }
      }
      const best = (lo + hi) / 2;
      const next = cur + 0.5 * (best - cur);
      return { action: 'reprice', label: `${label}: shelf ${next >= 0 ? '+' : ''}${next.toFixed(2)}¢/oz`, shelf: next, best };
    },
    apply(ctx, mv) { ctx.env.shelf[rt] = mv.shelf; },
  };
}

function burnIn(ctx, b) {
  const { n, state: st, params, u } = ctx;
  for (let i = 0; i < n; i++) {
    utilities(ctx, i, 0, 0, ctx.V);
    const k = chooseU(ctx.V, K, params.tau, params.eps, u(i, 1000 + b, P.CH1), u(i, 1000 + b, P.CH2));
    const o = i * K;
    for (let j = 0; j < K; j++) st.H[o + j] += 0.25 * ((j === k ? 1 : 0) - st.H[o + j]);
    st.last[i] = k;
  }
}

// --- helpers ---------------------------------------------------------------------------
function seasonAt(w) { return 1 + 0.14 * Math.cos((2 * Math.PI * (w - 29)) / 52); }
const logit = (p) => Math.log(p / (1 - p));
const sumArr = (a) => { let s = 0; for (const x of a) s += x; return s; };
function hashU(a, b) { let h = Math.imul((a + 1) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 7, 0xc2b2ae35); h ^= h >>> 16; h = Math.imul(h, 0x7feb352d); h ^= h >>> 15; h = Math.imul(h, 0x846ca68b); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
function normalFrom(u1, u2) { return Math.sqrt(-2 * Math.log(Math.max(1e-12, u1))) * Math.cos(2 * Math.PI * u2); }
