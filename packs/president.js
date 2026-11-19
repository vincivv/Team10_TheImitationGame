// Scenario pack: US presidential election, state by state (out-of-domain backtest for the engine).
// Same core as Streamly and the soda tax: Nemotron personas, the shared mind laws (felt loss with a
// dead zone, attention), weekly environment processes, and history replay. Nothing here is fitted
// to 2024: the 2024 run starts from each state's real 2020 result (history anchor) and moves only
// through public facts known before election day (approval, incumbency, inflation since 2020).
//
// One voter, one week:
//   lean   z = demographics (Pew validated-voter directions, magnitudes guessed) + state anchor
//            + realignment trend (education, ethnicity: the drift seen in earlier cycles continues)
//   pull   toward the incumbent party: approval (retrospective voting, Fiorina 1981), a two-term
//          "time for change" penalty (Abramowitz), and anger at prices since the last election
//          through the SAME felt-loss law used for subscription prices (engine/mind.js, θ ≈ 8%):
//          a 5–8% price rise over four years is barely felt; 21% is.
//   notice campaigns move voters toward these fundamentals (Gelman & King 1993) — but only people
//          who pay attention update each week; weak partisans move most.
//   habit  part of last campaign's pull sticks: voting for someone makes you keep leaning their way
//          (Mullainathan & Washington 2009, 'Sticking with your vote'); the rest fades back.
//   vote   turnout leans to the out-party when the incumbent is unpopular (thermostatic opinion).
import { makeRng, mix, clamp, sigmoid } from '../engine/rng.js';
import { felt } from '../engine/mind.js';
import { ar1 } from '../engine/environment.js';

const P = { ATT: 1 };
// Public facts, all known before each election day.
//   app: incumbent president's job approval, final Gallup readings before the election (approximate)
//   cpi: CPI-U (Oct, not seasonally adjusted, BLS) change since the previous election
export const ELECTIONS = {
  2004: { inc: 'R', running: true, app: 48, cpi: 0.097, note: 'Bush re-election' },
  2008: { inc: 'R', running: false, app: 26, cpi: 0.134, note: 'Bush second term ends, open seat, financial crisis' },
  2012: { inc: 'D', running: true, app: 50, cpi: 0.068, note: 'Obama re-election' },
  2016: { inc: 'D', running: false, app: 55, cpi: 0.045, note: 'Obama second term ends, open seat' },
  2020: { inc: 'R', running: true, app: 46, cpi: 0.077, note: 'Trump re-election' },
  2024: { inc: 'D', running: false, app: 39, cpi: 0.212, note: 'Biden withdraws; Harris runs as the successor' },
};
export const STATES = ['AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY'];

export const president = {
  id: 'president',
  name: 'US presidential election by state',
  weeks: 12, // August to election day
  network: { k: 4, rewire: 0.1 },
  environment: [
    ar1({ key: 'mood', label: 'National mood noise (pts toward the incumbent party)', tag: 'guessed', basis: 'Week-to-week polling drift; the fundamentals carry the trend.', mu: 0, phi: 0.9, sd: (ctx) => ctx.params.moodVol, start: 0, lo: -3, hi: 3 }),
  ],
  defaultLevers: {},
  levers: [],
  defaultParams: { kApp: 0.15, kOpen: 0.1, kInfl: 2, trendEdu: 0.08, trendEth: 0.05, kTurn: 0.05, attn: 0.25, moodVol: 0.04, stick: 0.3 },

  prepare(world) {
    const n = world.n, rng = makeRng(mix(world.seed, 2024));
    const d = { z: new Float32Array(n), sus: new Float32Array(n), attn: new Float32Array(n), turn: new Float32Array(n), college: new Uint8Array(n), minority: new Uint8Array(n), tight: new Uint8Array(n), st: new Uint8Array(n) };
    const idx = Object.fromEntries(STATES.map((s, k) => [s, k]));
    for (let i = 0; i < n; i++) {
      const age = world.age[i];
      // Positive z = leans Democratic. Same directions as the District 9 pack (Pew validated voters).
      const z = -0.15 - 0.02 * (age - 45) + (world.edu[i] >= 5 ? 0.55 : 0) + [0, 0.6, 2.2, 0.7][world.eth[i]]
        - 0.55 * world.faith[i] + 0.6 * world.big[i] + 0.3 * world.female[i] - 0.35 * (world.mar[i] === 1 ? 1 : 0)
        - 0.3 * world.outdoor[i] + 1.1 * rng.normal();
      d.z[i] = z;
      const strength = clamp(Math.abs(z) / 2, 0, 1);
      d.sus[i] = 1 - 0.7 * strength;                                    // weak partisans move most
      const interest = sigmoid(-0.3 + 0.03 * (age - 45) + 0.25 * (world.edu[i] - 3) + 0.8 * strength);
      d.attn[i] = interest;
      d.turn[i] = -0.6 + 0.035 * (age - 45) + 0.22 * (world.edu[i] - 3) + 0.3 * (world.mar[i] === 1 ? 1 : 0) + 0.9 * strength; // logit
      d.college[i] = world.edu[i] >= 5 ? 1 : 0;
      d.minority[i] = world.eth[i] === 1 || world.eth[i] === 2 ? 1 : 0;
      d.tight[i] = world.income[i] < 50000 || world.frugal[i] ? 1 : 0;
      d.st[i] = idx[world.meta.states[world.state[i]]] ?? 255;
    }
    return d;
  },

  init(ctx) {
    const { n, data, params } = ctx;
    const e = ELECTIONS[ctx.sc.year];
    ctx.e = e;
    ctx.cycle = (ctx.sc.year - 2012) / 4;
    if (!data.byState) { data.byState = STATES.map(() => []); for (let i = 0; i < n; i++) if (data.st[i] !== 255) data.byState[data.st[i]].push(i); }
    const sign = e.inc === 'D' ? 1 : -1;                              // pull toward the incumbent, in D-lean units
    ctx.state = { b: new Float32Array(n), f: new Float32Array(n), keep: new Float32Array(n) };
    // State anchors (set by carry() from the previous election's real result); 0 until then.
    ctx.anchor = ctx.anchor || new Float64Array(STATES.length);
    const lossFelt = felt(e.cpi, ctx.laws);
    for (let i = 0; i < n; i++) {
      const pull = data.sus[i] * (params.kApp * (e.app - 50) / 10 - (e.running ? 0 : params.kOpen))
        - params.kInfl * lossFelt * (1 + 0.5 * data.tight[i]);         // anger at prices goes to the party in power
      ctx.state.f[i] = sign * pull;                                     // where the fundamentals point this voter
      ctx.state.b[i] = ctx.state.f[i];                                  // no history: already there
    }
  },

  step(ctx) {
    const { n, t, data, params, u, state: st } = ctx;
    // Campaign news: attentive people update their view toward the fundamentals this week.
    for (let i = 0; i < n; i++) if (u(i, t, P.ATT) < params.attn * (0.3 + data.attn[i])) st.b[i] = st.f[i];
  },

  measure(ctx) { return {}; },

  summarize(ctx) {
    const { n, data, params, state: st } = ctx;
    const e = ctx.e, sign = e.inc === 'D' ? 1 : -1;
    const mood = sign * (ctx.env.mood ?? 0);
    const enth = params.kTurn * (50 - e.app) / 10;                      // the out-party is fired up
    const R = new Float64Array(STATES.length), T = new Float64Array(STATES.length);
    ctx.lean = new Float32Array(n); ctx.tp = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = data.st[i]; if (s === 255) continue;
      const trend = params.trendEdu * ctx.cycle * (data.college[i] ? 1 : -1) - params.trendEth * ctx.cycle * data.minority[i];
      const z = data.z[i] + ctx.anchor[s] + trend + st.b[i] + st.keep[i] + mood;
      ctx.lean[i] = z;
      const pD = sigmoid(1.4 * z);
      const outSide = sign * (z > 0 ? 1 : -1) < 0 ? 1 : -1;            // leans to the party out of power?
      const tp = sigmoid(data.turn[i] + enth * outSide);
      ctx.tp[i] = tp; R[s] += tp * (1 - pD); T[s] += tp;
    }
    ctx.turnW = T;
    const share = {}; let rAll = 0, tAll = 0;
    STATES.forEach((s, k) => { share[s] = T[k] ? R[k] / T[k] : NaN; rAll += R[k]; tAll += T[k]; });
    return { year: ctx.sc.year, rShare: share, national: rAll / tAll };
  },

  // History: the previous election, replayed, fixes each state's anchor so that it reproduces the
  // REAL previous result exactly; voters then carry their old view of the fundamentals into the
  // new campaign and update only as they pay attention.
  carry(ctx, past) {
    const real = ctx.sc.anchorReal; if (!real) return;
    const { n, data } = ctx;
    for (let k = 0; k < STATES.length; k++) {
      const target = real[STATES[k]]; if (!(target > 0)) continue;
      let lo = -4, hi = 4;
      for (let it = 0; it < 30; it++) {
        const c = (lo + hi) / 2; let r = 0, tt = 0;
        for (const i of data.byState[k]) { const z = past.lean[i] + c; const pD = sigmoid(1.4 * z); const tp = past.tp[i]; r += tp * (1 - pD); tt += tp; }
        if (tt && r / tt > target) lo = c; else hi = c;
      }
      ctx.anchor[k] = (lo + hi) / 2;
    }
    // Everyone starts the new campaign from what they believed at the end of the last one.
    for (let i = 0; i < n; i++) { ctx.state.b[i] = past.state.b[i]; ctx.state.keep[i] = ctx.params.stick * past.state.b[i]; }
  },
};
