// Scenario pack: a candidate running for an open House seat (fictional "District 9").
// Same engine core as Streamly: population, mind loop, network, actors, futures, search, PRIM.
// Effect sizes are taken from field experiments, not fitted to one race (see `assumptions`).
import { makeRng, mix, clamp, sigmoid, strId } from '../engine/rng.js';
import { rake, ageBucket } from '../engine/population.js';
import { chooseU, attention } from '../engine/mind.js';
import { ar1, custom, display } from '../engine/environment.js';

// Purposes for keyed draws u(person, week, purpose)
const P = { REACH: 1, OPP: 2, KNOCK: 3, ATT: 4, CH1: 5, CH2: 6, VOTE: 7, BREAK: 8 };
const OPP_ID = strId('opponent-actor'), POLL_ID = strId('poll');
const BASE_SAL = [0.30, 0.20, 0.15, 0.18, 0.17]; // issue salience at the start of the race
const ISSUE_NEWS = ['A weak jobs report dominates the week', 'Hospital closures make headlines', 'A school-funding fight hits the news', 'Border numbers spike in the national news', 'A violent crime story leads local news'];

export const SWING_STATES = ['AZ', 'GA', 'MI', 'NV', 'PA', 'WI', 'NC'];
const ISSUES = ['economy', 'healthcare', 'education', 'immigration', 'safety'];
// Issue ownership: positive = voters trust Blue (client) more on it, negative = Red.
const OWNERSHIP = { economy: -0.1, healthcare: 0.35, education: 0.3, immigration: -0.35, safety: -0.3 };

const OPP_ACTIONS = {
  positive_ad: 'Runs a positive economy ad',
  attack_ad: 'Launches an attack ad on Ortiz',
  immigration_push: 'Pivots to immigration',
  safety_push: 'Pivots to crime and safety',
  rally: 'Holds a base rally',
  gotv: 'Pours money into get-out-the-vote',
  endorsement: 'Rolls out a big endorsement',
  hold: 'Stays the course',
};

export function oppBucket(ctx) {
  const last = ctx.series.length ? ctx.series[ctx.series.length - 1] : null;
  const marginB = last ? -(last.pollA - last.pollB) : 0; // from Hale's view, in points
  const m = marginB < -2 ? 'behind' : marginB > 2 ? 'ahead' : 'close';
  const ph = ctx.t < 4 ? 'early' : ctx.t < 9 ? 'mid' : 'late';
  const tone = ctx.levers.tone === 'positive' ? 'positive' : 'negative';
  return `${m}|${ph}|${tone}|${ctx.params.oppPersona}`;
}

function fallbackOpp(bucket) {
  const [m, ph, tone, persona] = bucket.split('|');
  if (ph === 'late') return m === 'ahead' ? { probs: { gotv: 0.7, positive_ad: 0.3 }, why: 'Ahead late: lock in turnout.' } : { probs: { attack_ad: 0.5, gotv: 0.4, rally: 0.1 }, why: 'Late and not ahead: go negative and turn out the base.' };
  if (persona === 'aggressive') return { probs: { attack_ad: 0.5, immigration_push: 0.3, rally: 0.2 }, why: 'Define the opponent early.' };
  if (persona === 'populist') return { probs: { immigration_push: 0.4, safety_push: 0.3, rally: 0.3 }, why: 'Fight on owned issues.' };
  if (tone === 'negative' && m !== 'ahead') return { probs: { attack_ad: 0.4, positive_ad: 0.4, endorsement: 0.2 }, why: 'Respond in kind, keep a positive track.' };
  return { probs: { positive_ad: 0.5, endorsement: 0.2, hold: 0.3 }, why: 'Disciplined: stay on message.' };
}

function sample(probs, u0) {
  let u = u0, last = 'hold';
  for (const [a, p] of Object.entries(probs)) { last = a; u -= p; if (u <= 0) return a; }
  return last;
}

export const election = {
  id: 'election',
  name: 'District 9: open House seat',
  weeks: 12,
  scale: 520000, // adult citizens in a typical House district (~760K residents)
  network: { k: 10, rewire: 0.08 },
  stateLabels: ['Ortiz (likely voter)', 'Ortiz (unlikely to vote)', 'Undecided', 'Hale (unlikely to vote)', 'Hale (likely voter)'],
  stateColors: ['#1f5fbf', '#8fb3e8', '#b8b8b8', '#eba0a0', '#c8323c'],
  fanMetrics: ['shareA', 'pollA', 'undecided', 'turnout', 'heat'],
  summaryMetrics: ['winA', 'shareA', 'margin', 'turnout'],

  // The world around the campaigns, stepped every week.
  environment: [
    ar1({
      key: 'mood', label: 'National mood (pts toward Blue)', fmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`, tag: 'guessed',
      basis: 'Random walk around its starting value; how much it wanders each week is uncertain. Moves every voter’s baseline lean.',
      mu: (ctx) => ctx.params.swing, phi: 0.95, sd: (ctx) => ctx.params.moodVol, start: (ctx) => ctx.params.swing, lo: -6, hi: 6,
    }),
    ar1({
      key: 'newsLoad', label: 'Outside news crowding out the race', fmt: (v) => v.toFixed(2), tag: 'guessed',
      basis: 'Attention is finite: big national stories cut local race coverage.',
      mu: 0.35, phi: 0.6, sd: 0.07, start: 0.35, lo: 0, hi: 1, jump: { p: 0.08, size: 0.4, text: 'A national story crowds the race off the front page' },
    }),
    custom({
      key: 'salience', label: 'Issue salience (share of attention)', vector: true, show: true, tag: 'sourced', labels: ISSUES,
      basis: 'Agenda-setting (McCombs & Shaw 1972): what campaigns and the news talk about becomes what voters weigh. Drifts back toward the baseline.',
      init: () => Float64Array.from(BASE_SAL),
      step(ctx, sal, noise) {
        const e = ctx.env, nxt = new Float64Array(5);
        const fi = ISSUES.indexOf(ctx.levers.focus), of = ISSUES.indexOf(e.oppFocus);
        const [tvB, digB] = e.budget;
        for (let k = 0; k < 5; k++) nxt[k] = sal[k] * Math.exp(0.08 * noise.normal(k)) + 0.15 * (BASE_SAL[k] - sal[k]);
        nxt[fi] += 0.02 * (tvB + digB);          // our ads put our issue on the agenda
        if (e.oppAd) nxt[of] += 0.03 * e.oppAd;   // so do theirs
        if (noise.u(20) < 0.07) {                 // an outside news event
          const k = Math.min(4, Math.floor(noise.u(21) * 5));
          nxt[k] += 0.12;
          ctx.events.push({ t: ctx.t, type: 'world', text: ISSUE_NEWS[k] });
        }
        let s = 0; for (let k = 0; k < 5; k++) { nxt[k] = Math.max(0.03, nxt[k]); s += nxt[k]; }
        for (let k = 0; k < 5; k++) nxt[k] /= s;
        return nxt;
      },
    }),
    ar1({
      key: 'enthA', label: 'Blue (Ortiz) enthusiasm', fmt: (v) => v.toFixed(2), tag: 'guessed',
      basis: 'Mean-reverting; rallies, debates and scandals move it. Shifts turnout of each side’s supporters (±0.04 per point).',
      mu: 0, phi: 0.8, sd: 0.03, start: 0, lo: -1, hi: 1, show: false,
    }),
    ar1({
      key: 'enthB', label: 'Red (Hale) enthusiasm', fmt: (v) => v.toFixed(2), tag: 'guessed',
      basis: 'Same process for the other side.', mu: 0, phi: 0.8, sd: 0.03, start: 0, lo: -1, hi: 1, show: false,
    }),
    display({ key: 'enthGap', label: 'Enthusiasm gap (Blue − Red)', fmt: (v) => v.toFixed(2), tag: 'guessed', basis: 'Each side’s enthusiasm is mean-reverting; rallies, the debate and scandals move it. It shifts turnout of that side’s supporters (±0.04 per point).', read: (ctx) => ctx.env.enthA - ctx.env.enthB }),
    ar1({
      key: 'pollHouse', label: 'Polling house effect (pts)', fmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`, tag: 'sourced',
      basis: 'Poll errors persist from week to week rather than resetting (AAPOR task-force reports): an AR(1) around the future’s polling error.',
      mu: (ctx) => ctx.params.pollBias, phi: 0.9, sd: 0.4, start: (ctx) => ctx.params.pollBias, lo: -8, hi: 8,
    }),
    display({ key: 'heat', label: 'Media heat', fmt: (v) => v.toFixed(2), tag: 'guessed', basis: 'Game master: rises late in the race, with attacks, rallies, the debate and scandals; outside news crowds it out.' }),
  ],
  playbook: null,
  candidates: {
    A: { name: 'Elena Ortiz', party: 'Blue', role: 'your client, former school-board chair' },
    B: { name: 'Mark Hale', party: 'Red', role: 'county commissioner' },
  },
  filter: (cols, i, meta) => SWING_STATES.includes(meta.states[cols.state[i]]),

  defaultLevers: { focus: 'economy', tone: 'positive', budget: 'balanced', canvass: 'persuadables', debate: 'accept' },
  levers: [
    { key: 'focus', label: 'Message focus', type: 'select', values: ISSUES },
    { key: 'tone', label: 'Tone', type: 'select', values: ['positive', 'contrast', 'attack'] },
    { key: 'budget', label: 'Budget mix', type: 'select', values: ['tv', 'balanced', 'digital', 'field'], names: { tv: 'TV-heavy', balanced: 'Balanced', digital: 'Digital-heavy', field: 'Field-heavy' } },
    { key: 'canvass', label: 'Door-knocking targets', type: 'select', values: ['base', 'persuadables', 'none'], names: { base: 'Low-turnout supporters', persuadables: 'Undecided voters', none: 'No canvassing' } },
    { key: 'debate', label: 'Debate', type: 'select', values: ['accept', 'decline'] },
  ],
  defaultParams: {
    adEff: 0.12, adDecay: 0.6, durable: 0.12, attackHit: 0.08, backlash: 0.05, canvassLift: 0.025,
    socialW: 0.15, undecidedU: 0.35, tau: 0.6, eps: 0.01, aBase: 0.25,
    swing: 0, pollBias: 0, oppPersona: 'disciplined', scandal: 'none', debatePerf: 0, adMult: 1, turnoutEnv: 1, moodVol: 0.25,
  },
  uncertainties: [
    { key: 'swing', label: 'National mood (pts toward Blue)', lo: -2.5, hi: 2.5 },
    { key: 'pollBias', label: 'Polling error (pts)', lo: -3, hi: 3 },
    { key: 'oppPersona', label: 'Hale campaign style', choices: ['disciplined', 'aggressive', 'populist'] },
    { key: 'scandal', label: 'October surprise', choices: ['none', 'none', 'none', 'A', 'B'], choiceLabels: { none: 'none', A: 'one hitting Ortiz', B: 'one hitting Hale' } },
    { key: 'debatePerf', label: 'Debate performance (Ortiz - Hale)', lo: -1, hi: 1 },
    { key: 'adMult', label: 'Ad effectiveness', lo: 0.5, hi: 1.5 },
    { key: 'turnoutEnv', label: 'Turnout environment', lo: 0.9, hi: 1.1 },
    { key: 'moodVol', label: 'How fast the national mood moves (pts/week)', lo: 0.1, hi: 0.45 },
  ],
  objective: (s) => s.winA * 100 + s.margin * 2,
  assumptions: [
    ['Persuasion from ads in a general election is close to zero and fades within ~2 weeks', 'sourced', 'Kalla & Broockman 2018 (49 field experiments); Hill et al. 2013'],
    ['Door-knocking raises turnout of those contacted by ~2.5 pts', 'sourced', 'Green & Gerber, Get Out the Vote (meta-analysis)'],
    ['Partisanship from age, education, ethnicity, faith, city size, sex, marriage', 'guessed', 'Directions from Pew validated-voter studies; magnitudes guessed'],
    ['Midterm-style turnout ~50%', 'sourced', 'US Elections Project (2018: 50%, 2022: 46%)'],
    ['Attack ads hurt the target a little and backfire with agreeable/independent voters', 'guessed', 'Lau et al. 2007 meta-analysis: negative ads not more effective'],
    ['Final-poll error spread ~3 pts', 'sourced', 'AAPOR 2020/2022 task-force reports'],
    ['District built from Nemotron personas in 7 swing states, raked to R+1', 'guessed', 'Fictional district'],
  ],

  prepare(world) {
    const n = world.n;
    const rng = makeRng(mix(world.seed, 707));
    const d = {
      z: new Float32Array(n), strength: new Float32Array(n), iw: new Float32Array(n * 5), interest: new Float32Array(n),
      turnout: new Float32Array(n), u0: new Float32Array(n), tvReach: new Float32Array(n), digReach: new Float32Array(n),
      agree: new Float32Array(n),
    };
    for (let i = 0; i < n; i++) {
      const age = world.age[i];
      // Positive z = leans Blue. Directions follow Pew validated voters; magnitudes guessed.
      let z = -0.15 - 0.02 * (age - 45) + (world.edu[i] >= 5 ? 0.55 : 0) + [0, 0.6, 2.2, 0.7][world.eth[i]]
        - 0.55 * world.faith[i] + 0.6 * world.big[i] + 0.3 * world.female[i] - 0.35 * (world.mar[i] === 1 ? 1 : 0)
        - 0.3 * world.outdoor[i] + 1.1 * rng.normal();
      d.z[i] = z;
      d.strength[i] = clamp(Math.abs(z) / 2, 0, 1);
      const w = [0.3, 0.2, 0.15, 0.18, 0.17];
      if (world.income[i] < 50000 || world.frugal[i]) w[0] += 0.12;
      if (age >= 55) w[1] += 0.12;
      if (world.kids[i]) w[2] += 0.12;
      if (world.faith[i] || world.outdoor[i]) { w[3] += 0.06; w[4] += 0.06; }
      if (world.eth[i] === 1) w[3] += 0.08;
      const sw = w.reduce((a, b) => a + b, 0);
      for (let k = 0; k < 5; k++) d.iw[i * 5 + k] = (w[k] / sw) * Math.exp(0.2 * rng.normal());
      d.interest[i] = sigmoid(-0.3 + 0.03 * (age - 45) + 0.25 * (world.edu[i] - 3) + 0.04 * (world.O[i] - 50) / 10 + 0.8 * d.strength[i]);
      d.turnout[i] = sigmoid(-0.95 + 0.035 * (age - 45) + 0.22 * (world.edu[i] - 3) + 0.3 * (world.mar[i] === 1 ? 1 : 0) + 0.25 * world.faith[i] + 0.9 * d.strength[i] + 0.6 * rng.normal());
      d.u0[i] = rng();
      d.tvReach[i] = age >= 55 ? 0.75 : age >= 35 ? 0.5 : 0.25;
      d.digReach[i] = age < 35 ? 0.7 : age < 55 ? 0.5 : 0.3;
      d.agree[i] = (world.A[i] - 50) / 10;
    }
    // District profile: shift partisanship so the two-party lean among likely voters is R+1.
    d.weight = rake(world, [{ code: (i) => ageBucket(world.age[i]), target: [0.28, 0.34, 0.38] }, { code: (i) => (world.edu[i] >= 5 ? 1 : 0), target: [0.66, 0.34] }]);
    const lean = (shift) => { let a = 0, b = 0; for (let i = 0; i < n; i++) { const p = sigmoid(1.4 * (d.z[i] + shift)); const v = d.weight[i] * d.turnout[i]; a += v * p; b += v * (1 - p); } return a / (a + b); };
    let lo = -2, hi = 2;
    for (let it = 0; it < 40; it++) { const m = (lo + hi) / 2; if (lean(m) < 0.515) lo = m; else hi = m; }
    const shift = (lo + hi) / 2;
    for (let i = 0; i < n; i++) d.z[i] += shift;
    d.shift = shift;
    return d;
  },

  init(ctx) {
    const { data, n, params, levers, world } = ctx;
    const st = (ctx.state = {
      s: new Uint8Array(n), adA: new Float32Array(n), adB: new Float32Array(n), dur: new Float32Array(n),
      valA: new Float32Array(n), valB: new Float32Array(n), contacted: new Uint8Array(n),
    });
    const zShift = params.swing / 25; // ~1 pt per 0.04 z (the mood then moves weekly: see refreshZ)
    ctx.z = new Float32Array(n);
    let wsum = 0;
    for (let i = 0; i < n; i++) {
      ctx.z[i] = data.z[i] + zShift;
      const p = sigmoid(1.4 * ctx.z[i]);
      st.s[i] = Math.abs(ctx.z[i]) < 0.35 ? 1 : data.u0[i] < p ? 0 : 2; // 0 A, 1 undecided, 2 B
      wsum += data.weight[i];
    }
    ctx.wscale = election.scale / wsum;
    const budget = { tv: [0.6, 0.25, 0.15], balanced: [0.4, 0.35, 0.25], digital: [0.2, 0.6, 0.2], field: [0.2, 0.2, 0.6] }[levers.budget];
    ctx.env = { heat: 0.2, budget, oppFocus: 'economy', oppTone: 'positive', oppAd: 0, oppGotv: 0, valA: 0, valB: 0, scandalWeek: 4 + (mix(ctx.sc.seed || 1, 9) % 6) };
    ctx.zMood = params.swing;
    ctx.V = new Float64Array(3);
  },

  events(ctx) {
    const { t, env, params, levers } = ctx;
    if (t === 7 && levers.debate === 'accept') {
      const d = params.debatePerf;
      env.valA += 0.08 * d; env.valB -= 0.08 * d; env.heat = Math.min(1, env.heat + 0.3);
      env.enthA = clamp(env.enthA + 0.1 * d, -1, 1); env.enthB = clamp(env.enthB - 0.1 * d, -1, 1);
      ctx.events.push({ t, type: 'press', text: d > 0.3 ? 'Debate: Ortiz seen as the winner' : d < -0.3 ? 'Debate: Hale lands the sharper blows' : 'Debate ends without a knockout' });
    }
    if (t === 7 && levers.debate === 'decline') { env.valA -= 0.04; ctx.events.push({ t, type: 'press', text: 'Ortiz skips the debate; Hale debates an empty chair' }); }
    if (params.scandal !== 'none' && t === env.scandalWeek) {
      if (params.scandal === 'A') { env.valA -= 0.25; env.enthA = clamp(env.enthA - 0.25, -1, 1); } else { env.valB -= 0.25; env.enthB = clamp(env.enthB - 0.25, -1, 1); }
      env.heat = 1;
      ctx.events.push({ t, type: 'press', text: params.scandal === 'A' ? 'Report questions Ortiz’s school-board contracts' : 'Hale under fire over county land deal' });
    }
  },

  actors: [
    {
      id: 'opponent', every: 2, offset: 0,
      decide(ctx) {
        const bucket = oppBucket(ctx);
        const entry = (election.playbook && election.playbook[bucket]) || fallbackOpp(bucket);
        const action = sample(entry.probs, ctx.ku(OPP_ID, ctx.t, 0));
        return { action, label: OPP_ACTIONS[action], why: entry.why, bucket, source: election.playbook && election.playbook[bucket] ? 'llm' : 'rules' };
      },
      apply(ctx, m) {
        const e = ctx.env;
        e.oppAd = 0.6; e.oppTone = 'positive'; e.oppGotv = Math.max(0, e.oppGotv - 0.3);
        if (m.action === 'attack_ad') { e.oppTone = 'attack'; e.oppAd = 1; }
        if (m.action === 'positive_ad') { e.oppFocus = 'economy'; e.oppAd = 1; }
        if (m.action === 'immigration_push') { e.oppFocus = 'immigration'; e.oppAd = 1; }
        if (m.action === 'safety_push') { e.oppFocus = 'safety'; e.oppAd = 1; }
        if (m.action === 'gotv') e.oppGotv = 1;
        if (m.action === 'rally') { e.oppGotv = Math.max(e.oppGotv, 0.5); e.heat = Math.min(1, e.heat + 0.1); e.enthB = clamp(e.enthB + 0.12, -1, 1); }
        if (m.action === 'endorsement') e.valB += 0.04;
        ctx.events.push({ t: ctx.t, type: 'rival', text: `Hale: ${m.label}` });
      },
    },
  ],

  gameMaster(ctx) {
    const e = ctx.env;
    const push = 0.06 + (ctx.t >= 9 ? 0.08 : 0) + (ctx.levers.tone === 'attack' ? 0.05 : 0) + (e.oppTone === 'attack' ? 0.05 : 0);
    e.heat = clamp(0.7 * e.heat + push * (1 - 0.6 * (e.newsLoad ?? 0.35)), 0, 1);
    // the national mood moved this week: refresh every voter's baseline lean
    if (e.mood !== undefined && Math.abs(e.mood - ctx.zMood) > 1e-9) {
      const dz = (e.mood - ctx.zMood) / 25;
      for (let i = 0; i < ctx.n; i++) ctx.z[i] += dz;
      ctx.zMood = e.mood;
    }
  },

  step(ctx) {
    const { n, t, data, world, state: st, params, env, levers, u, V } = ctx;
    const sal = env.salience || BASE_SAL;
    const [tvB, digB, fieldB] = env.budget;
    const fi = ISSUES.indexOf(levers.focus), of = ISSUES.indexOf(env.oppFocus);
    // agenda-setting: an issue is worth more this week if it is more salient than usual
    const salA = sal[fi] / BASE_SAL[fi], salB = sal[of] / BASE_SAL[of];
    const toneAtt = levers.tone === 'attack' ? 1 : levers.tone === 'contrast' ? 0.5 : 0;
    const eff = params.adEff * params.adMult;
    const canvassWeeks = t >= 4; // field program ramps up in week 5
    // field program: ~3% of the district's adults reached per week at a 100% field budget
    let targetW = 0;
    if (levers.canvass !== 'none') for (let i = 0; i < n; i++) if (!st.contacted[i] && isTarget(levers, st.s[i], data.turnout[i])) targetW += data.weight[i];
    const pContact = targetW > 0 ? Math.min(0.9, (0.03 * fieldB * ctx.wscale ** 0 * (election.scale / ctx.wscale)) / targetW) : 0;
    for (let i = 0; i < n; i++) {
      const s = st.s[i];
      const z = ctx.z[i];
      // ads fade (Hill et al.: most of the effect is gone in a couple of weeks)
      st.adA[i] *= params.adDecay; st.adB[i] *= params.adDecay;
      // our ads
      const reachA = 0.5 * (tvB * data.tvReach[i] + digB * data.digReach[i]) * 1.6;
      if (u(i, t, P.REACH) < reachA) {
        const w = data.iw[i * 5 + fi] * salA;
        const own = OWNERSHIP[levers.focus] * Math.min(2, salA);
        const persuade = eff * (1 - data.strength[i]) * (0.4 + 2.5 * w) * (1 + own) * (1 - toneAtt * 0.5);
        st.adA[i] += persuade;
        if (toneAtt) {
          st.valB[i] -= params.attackHit * toneAtt * (1 - data.strength[i]);
          if (data.agree[i] > 0.5 || data.strength[i] < 0.2) st.valA[i] -= params.backlash * toneAtt;
        }
        st.dur[i] += params.durable * persuade;
      }
      // opponent ads
      if (u(i, t, P.OPP) < 0.5 * env.oppAd) {
        const w = data.iw[i * 5 + of] * salB;
        const own = -OWNERSHIP[env.oppFocus] * Math.min(2, salB);
        if (env.oppTone === 'attack') {
          st.valA[i] -= params.attackHit * (1 - data.strength[i]);
          if (data.agree[i] > 0.5 || data.strength[i] < 0.2) st.valB[i] -= params.backlash;
        } else {
          const persuade = eff * (1 - data.strength[i]) * (0.4 + 2.5 * w) * (1 + own);
          st.adB[i] += persuade; st.dur[i] -= params.durable * persuade;
        }
      }
      // door-knocking
      if (canvassWeeks && levers.canvass !== 'none' && !st.contacted[i]) {
        if (isTarget(levers, s, data.turnout[i]) && u(i, t, P.KNOCK) < pContact) st.contacted[i] = 1;
      }
      // attention gate: does this voter re-think the race this week?
      const pAtt = attention([params.aBase * data.interest[i], 0.25 * env.heat * data.interest[i]]);
      if (u(i, t, P.ATT) < pAtt) {
        // neighbours' leanings (homophily network)
        const nb = ctx.data.net.nb, k = ctx.data.net.k;
        let a = 0, b = 0;
        for (let c = 0; c < k; c++) { const j = nb[i * k + c]; const sj = st.s[j]; if (sj === 0) a++; else if (sj === 2) b++; }
        const soc = params.socialW * (a - b) / k;
        const vA = 1.4 * z + st.adA[i] + st.dur[i] + st.valA[i] + env.valA + soc;
        const vB = -1.4 * z + st.adB[i] + st.valB[i] + env.valB - soc;
        V[0] = vA; V[1] = params.undecidedU * (1 - data.strength[i]) * (t < 10 ? 1 : 0.4); V[2] = vB;
        const c = chooseU(V, 3, params.tau, params.eps, u(i, t, P.CH1), u(i, t, P.CH2));
        st.s[i] = c;
      }
    }
  },

  measure(ctx) {
    const { n, data, state: st, params, env, t } = ctx;
    let A = 0, B = 0, U = 0, vA = 0, vB = 0, turn = 0, wsum = 0, LA = 0, LB = 0, LU = 0;
    for (let i = 0; i < n; i++) {
      const w = data.weight[i], s = st.s[i];
      wsum += w;
      if (s === 0) A += w; else if (s === 2) B += w; else U += w;
      const p = turnoutProb(ctx, i);
      turn += w * p;
      if (s === 0) LA += w * p; else if (s === 2) LB += w * p; else LU += w * p;
      const pa = s === 0 ? 1 : s === 2 ? 0 : sigmoid(1.4 * ctx.z[i] + (env.valA - env.valB) * 2);
      vA += w * p * pa; vB += w * p * (1 - pa);
    }
    // a public poll of 800 likely voters, with a house/polling bias
    const shareA = vA / (vA + vB);
    const se = Math.sqrt(0.25 / 800);
    const pollShift = (env.pollHouse ?? params.pollBias) / 100 + se * ctx.ku.normal(POLL_ID, t, 0);
    const L = LA + LB + LU;
    return {
      t: t + 1, supportA: A / wsum, supportB: B / wsum, undecided: U / wsum, shareA,
      pollA: 100 * clamp(LA / L + pollShift / 2, 0, 1), pollB: 100 * clamp(LB / L - pollShift / 2, 0, 1),
      turnout: turn / wsum, heat: env.heat, leadTrue: 100 * (LA - LB) / L,
    };
  },

  summarize(ctx) {
    // Election day: every voter turns out (or not) and the undecided break by partisanship.
    const { n, data, state: st, env, u } = ctx;
    const T = ctx.weeks;
    let a = 0, b = 0, voters = 0, wsum = 0, contacted = 0;
    for (let i = 0; i < n; i++) {
      const w = data.weight[i];
      wsum += w;
      if (st.contacted[i]) contacted += w;
      if (u(i, T, P.VOTE) >= turnoutProb(ctx, i)) continue;
      voters += w;
      const s = st.s[i];
      const pa = s === 0 ? 0.97 : s === 2 ? 0.03 : sigmoid(1.4 * ctx.z[i] + (env.valA - env.valB) * 2);
      if (u(i, T, P.BREAK) < pa) a += w; else b += w;
    }
    const shareA = a / (a + b);
    const last = ctx.series[ctx.series.length - 1];
    return { shareA: 100 * shareA, margin: 100 * (2 * shareA - 1), winA: shareA > 0.5 ? 1 : 0, turnout: 100 * voters / wsum, contacted: contacted * ctx.wscale, finalPollA: last.pollA, finalPollB: last.pollB };
  },

  code(ctx, i) {
    const s = ctx.state.s[i];
    const likely = turnoutProb(ctx, i) > 0.5;
    return s === 0 ? (likely ? 0 : 1) : s === 1 ? 2 : likely ? 4 : 3;
  },
};

function isTarget(levers, s, turnout) {
  return levers.canvass === 'base' ? s === 0 && turnout < 0.7 : levers.canvass === 'persuadables' ? s === 1 : false;
}

function turnoutProb(ctx, i) {
  const { data, state: st, params, env } = ctx;
  let p = data.turnout[i] * params.turnoutEnv;
  if (st.contacted[i]) p += params.canvassLift;
  if (st.s[i] === 2 && env.oppGotv) p += 0.01 * env.oppGotv;
  if (st.s[i] === 0) p += 0.04 * (env.enthA || 0); else if (st.s[i] === 2) p += 0.04 * (env.enthB || 0);
  if (st.s[i] === 1) p *= 0.75; // undecided voters turn out less
  return clamp(p, 0, 0.98);
}
