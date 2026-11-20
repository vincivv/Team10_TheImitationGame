// Scenario pack: subscription price change (Streamly). Everything here is scenario-specific;
// the mind primitives, clock, network, futures, search and PRIM live in /engine.
import { makeRng, mix, clamp, sigmoid, strId } from '../engine/rng.js';
import { rake, ageBucket } from '../engine/population.js';
import { chooseU, addMemory, decayMemory, attention, feltLoss, refStepAsym, actProb, LAWS, MEMORY, pUnfair, appraiseAnger, copingMult, dominant, heatOf, backlashMult, repStep, attentionCarry } from '../engine/mind.js';
import { ar1, regime, hawkes, ratchet, display } from '../engine/environment.js';

const WEEKS_PER_MONTH = 4; // a "month" is 4 weekly steps
// Purposes for keyed draws: u(person, week, purpose). Fixed codes keep twins' luck aligned.
const P = { INTENT: 1, BG: 2, BGRIV: 3, ATT: 4, NOTICE: 5, CH1: 6, CH2: 7, OFFER: 8, SAVE: 9, PROC: 10, RESUB: 11, RESUBK: 12, RIVCH: 13, UNFAIR: 14, WHY: 15 };
// Why people left (v7 emotion layer): the biggest driver at the moment they decided.
export const WHY = ['normal churn', 'friends leaving', 'price pain', 'feels unfair', 'rival deal'];
const RIVAL_ID = strId('rival-actor'), HEADLINE_ID = strId('headline');
const SLATE_P = 0.07, SLATE_SIZE = 0.08, SLATE_PHI = 0.8;
const SLATE_MEAN = (SLATE_P * SLATE_SIZE) / (1 - SLATE_PHI); // long-run average catalog buzz
const pickText = (arr, u) => arr[Math.min(arr.length - 1, Math.floor(u * arr.length))];
const OUTSIDE_NEWS = ['A major storm dominates the news', 'An election fight takes over the headlines', 'A big tech story crowds the business pages', 'A sports final takes over social feeds'];
const INDUSTRY_NEWS = ['Another big streamer raises its prices', 'A music service and a sports app announce price rises', 'A rival streamer ends its cheapest plan'];

export const STREAMLY_MARKET = {
  name: 'Streamly (fictional, US)',
  tiers: [
    { key: 'ads', label: 'With ads', old: 6.99, ads: 1, q: 0.75, open: 1 },
    { key: 'std', label: 'Standard', old: 12.99, ads: 0, q: 1.0, open: 1 },
    { key: 'prem', label: 'Premium', old: 19.99, ads: 0, q: 1.22, open: 1 },
  ],
  mix: [0.30, 0.48, 0.22],
  baselineMonthly: 0.03,
  rival: { name: 'Rivio', price: 13.99, fit: 1.05, hold: 0.25, active: true, moves: true },
  scale: 10_000_000,
};

// Historical Netflix US hikes used to fit and test the engine (prices public; plan mix guessed).
// Day-0 facts per hike (public price history, TheStreamable / Fortune / MacRumors):
//  rival price = average ad-free price of Disney+, Hulu, Max, Peacock and Paramount+ at the time;
//  industry    = average $ those five raised in the previous 12 months (a hike that matches the market feels fairer);
//  past        = Netflix's previous hike, replayed so people start with what it left behind.
//  month       = calendar month of the hike. Antenna's figures are raw month-on-month changes, so a January
//                hike also carries normal post-holiday cancellations; the fit learns that as janBump (v8).
export const NETFLIX_MARKETS = {
  jan2022: {
    name: 'Netflix US, Jan 2022', baselineMonthly: 0.023, month: 1,
    tiers: [
      { key: 'basic', label: 'Basic', old: 8.99, new: 9.99, ads: 0, q: 0.8, open: 1 },
      { key: 'std', label: 'Standard', old: 13.99, new: 15.49, ads: 0, q: 1.0, open: 1 },
      { key: 'prem', label: 'Premium', old: 17.99, new: 19.99, ads: 0, q: 1.22, open: 1 },
    ],
    mix: [0.27, 0.5, 0.23],
    rival: { name: 'other services', price: 11.19, fit: 1.0, hold: 0.4, active: true, moves: false }, scale: 1,
    reason: 'content', // assumed: Netflix's hike notices pointed to investment in shows
    target: { m1: 0.0095 },
    history: { env: { industry: 0.4 }, past: [{ scenario: { market: 'oct2020' }, gapWeeks: 65 }] },
  },
  oct2023: {
    name: 'Netflix US, Oct 2023', baselineMonthly: 0.016, month: 10,
    tiers: [
      { key: 'ads', label: 'Standard with ads', old: 6.99, new: 6.99, ads: 1, q: 0.75, open: 1 },
      { key: 'basic', label: 'Basic (closed)', old: 9.99, new: 11.99, ads: 0, q: 0.8, open: 0 },
      { key: 'std', label: 'Standard', old: 15.49, new: 15.49, ads: 0, q: 1.0, open: 1 },
      { key: 'prem', label: 'Premium', old: 19.99, new: 22.99, ads: 0, q: 1.22, open: 1 },
    ],
    mix: [0.14, 0.2, 0.44, 0.22],
    rival: { name: 'other services', price: 14.39, fit: 1.0, hold: 0.45, active: true, moves: false }, scale: 1,
    reason: 'content',
    target: { m1: 0.002, m2: 0.001 },
    history: { env: { industry: 3.2 }, past: [{ scenario: { market: 'jan2022' }, gapWeeks: 91 }] },
  },
  jan2025: {
    name: 'Netflix US, Jan 2025 (blind test)', baselineMonthly: 0.018, month: 1,
    tiers: [
      { key: 'ads', label: 'Standard with ads', old: 6.99, new: 7.99, ads: 1, q: 0.75, open: 1 },
      { key: 'std', label: 'Standard', old: 15.49, new: 17.99, ads: 0, q: 1.0, open: 1 },
      { key: 'prem', label: 'Premium', old: 22.99, new: 24.99, ads: 0, q: 1.22, open: 1 },
    ],
    mix: [0.32, 0.46, 0.22],
    rival: { name: 'other services', price: 15.79, fit: 1.0, hold: 0.45, active: true, moves: false }, scale: 1,
    reason: 'content',
    target: { m1: 0.007, m2: 0.005, m5: 0.002 },
    history: { env: { industry: 1.4 }, past: [{ scenario: { market: 'oct2023' }, gapWeeks: 65 }] },
  },
};

const RIVAL_ACTIONS = {
  hold: { label: 'Holds steady' },
  promo: { label: '50% off for 3 months' },
  price_cut: { label: 'Cuts price $1' },
  follow_up: { label: 'Raises price $1 (follows Streamly)' },
  ad_blitz: { label: 'Comparison ad blitz' },
  content_drop: { label: 'Drops a big original' },
  bundle: { label: 'Telco bundle, 25% off' },
};

export function rivalBucket(ctx) {
  const e = ctx.env;
  const gap = e.stdNow - e.rival.price;
  const g = gap < 0 ? 'cheaper' : gap <= 1.5 ? 'close' : 'pricier';
  const last = ctx.series.length ? ctx.series[ctx.series.length - 1] : null;
  const ratio = last ? last.cancelRate / Math.max(1e-6, e.baseWeekly) : 1;
  const c = ratio < 1.3 ? 'normal' : ratio < 2.5 ? 'elevated' : 'spike';
  const p = e.press < 0.3 ? 'quiet' : 'loud';
  return `${g}|${c}|${p}|${ctx.params.rivalPersona}`;
}

// Deterministic fallback rival (used when no LLM playbook entry exists).
function fallbackRival(bucket) {
  const [g, c, p, persona] = bucket.split('|');
  if (persona === 'growth') {
    if (g === 'pricier' && c !== 'normal') return { probs: { promo: 0.6, ad_blitz: 0.3, hold: 0.1 }, why: 'Streamly is pricier and bleeding: buy share now.' };
    if (g === 'pricier') return { probs: { ad_blitz: 0.4, promo: 0.3, hold: 0.3 }, why: 'Price gap is an opening; advertise it.' };
    return { probs: { hold: 0.5, price_cut: 0.3, promo: 0.2 }, why: 'No gap to exploit yet.' };
  }
  if (persona === 'harvest') {
    if (g === 'pricier') return { probs: { follow_up: 0.6, hold: 0.4 }, why: 'Room to raise our own price under Streamly’s umbrella.' };
    return { probs: { hold: 0.8, follow_up: 0.2 }, why: 'Protect margin.' };
  }
  if (p === 'loud') return { probs: { content_drop: 0.5, ad_blitz: 0.3, hold: 0.2 }, why: 'Ride the news cycle with a show.' };
  return { probs: { content_drop: 0.4, hold: 0.5, bundle: 0.1 }, why: 'Compete on taste, not price.' };
}

function sampleAction(probs, u0) {
  let u = u0, last = 'hold';
  for (const [a, p] of Object.entries(probs)) { last = a; u -= p; if (u <= 0) return a; }
  return last;
}

const NO_RETENTION = { framing: 'none', grandfather: 'none', saveOffer: 'none', contentDrop: 'none' };
const money = (v) => `$${v.toFixed(2)}`;
const OFFER_NAMES = { targeted: '50%-off save offer', downgrade: 'ad-plan offer', ladder: 'ad-plan offer, then 50% off' };

// How this scenario plugs into the generic decision layer (engine/decision.js).
const decision = {
  valueLabel: 'Net revenue gain over 12 weeks',
  harmLabel: 'Extra subscribers lost by week 12',
  baseline: { stdNew: 12.99, premPolicy: 'hold', adsNew: 6.99, ...NO_RETENTION },
  maxTestedPrice: 15.99,
  testedRange: 'a +$3 Standard increase ($15.99)',
  value: (s) => s.rev12Net,
  extended: (s) => s.year1,
  harm: (s, base) => ((s.subsLost - base.subsLost) / STREAMLY_MARKET.scale) * 100,
  rivalPaths: ['Holds', 'Raises price', 'Cuts price', 'Runs a promotion', 'Competes on ads or shows'],
  rivalPath(actorLog) {
    const moves = actorLog.map((m) => m.action);
    const change = moves.filter((a) => a === 'follow_up').length - moves.filter((a) => a === 'price_cut').length;
    if (moves.some((a) => a === 'promo' || a === 'bundle')) return 3;
    if (change < 0) return 2;
    if (moves.some((a) => a === 'ad_blitz' || a === 'content_drop')) return 4;
    return change > 0 ? 1 : 0;
  },
  scenarioCell(params) {
    const economy = params.econStart < 0 ? 'easy budgets' : params.econStart < 0.5 ? 'tight budgets' : 'stressed budgets';
    return `${economy} · ${params.virality < 1.25 ? 'contained backlash' : 'viral backlash'}`;
  },
  scenarioCells: ['easy budgets', 'tight budgets', 'stressed budgets'].flatMap((e) => ['contained backlash', 'viral backlash'].map((b) => `${e} · ${b}`)),
  signals: (run) => [
    { key: 'churnM1', label: 'month-1 churn', unit: 'pct', value: run.summary.months[0] },
    { key: 'cancel2', label: 'week-2 cancellations', unit: 'pct', value: run.series[1].cancelRate },
    { key: 'buzz3', label: 'week-3 social buzz', unit: 'idx', value: run.series[2].buzz },
    { key: 'press1', label: 'week-1 press heat', unit: 'idx', value: run.series[0].press },
  ],
  describe(l) {
    const parts = [`Standard ${money(l.stdNew)}`, l.premPolicy === 'follow' && l.stdNew > 12.99 ? 'Premium rises' : 'Premium held', `ad plan ${money(l.adsNew)}`];
    if (l.framing !== 'none') parts.push(l.framing === 'costs' ? 'rising costs explained' : 'reason given');
    if (l.grandfather !== 'none') parts.push('long-time members delayed');
    if (l.saveOffer !== 'none') parts.push(OFFER_NAMES[l.saveOffer]);
    if (l.contentDrop !== 'none') parts.push('tentpole show');
    return parts.join(' · ');
  },
  shortName(l) {
    const parts = [`+$${Math.round(l.stdNew - 12.99)} Standard`];
    if (l.adsNew > 6.99) parts.push(`ad plan ${money(l.adsNew)}`);
    if (l.framing !== 'none') parts.push(l.framing === 'costs' ? 'rising costs explained' : 'reason given');
    if (l.saveOffer !== 'none') parts.push(OFFER_NAMES[l.saveOffer]);
    if (l.contentDrop !== 'none') parts.push('tentpole show');
    return parts.join(', ');
  },
  noRetention: NO_RETENTION,
  actions: [
    { id: 'targeted', label: '50%-off save offer', levers: { saveOffer: 'targeted' } },
    { id: 'downgrade', label: 'Ad-plan offer when cancelling', levers: { saveOffer: 'downgrade' } },
    { id: 'ladder', label: 'Ad-plan offer, then 50% off', levers: { saveOffer: 'ladder' } },
    { id: 'reason', label: 'Explain the price rise', levers: { framing: 'reason' } },
    { id: 'costs', label: 'Explain it as rising costs', levers: { framing: 'costs' } },
    { id: 'show', label: 'Tentpole show in week 3', levers: { contentDrop: 'week3' } },
  ],
  segments: ['Loyal, tighter budget', 'Loyal, more room', 'Content rotators, tighter budget', 'Content rotators, more room', 'Serial churners, tighter budget', 'Serial churners, more room'],
  segment: (ctx, i) => ctx.data.type[i] * 2 + (ctx.world.income[i] < 50000 ? 0 : 1),
  outcome: (ctx, i) => ({ lost: ctx.state.s[i] >= ctx.T, left: ctx.state.everCancel[i] === 1, paid: ctx.state.paid[i] }),
  fixedCost: (ctx) => ctx.env.contentCost,
  stressScenarios: (P0) => [
    { key: 'base', name: 'As fitted', over: {} },
    { key: 'wom3', name: 'Word of mouth ×3', over: { aSocial: P0.aSocial * 3, contagionK: P0.contagionK * 3 } },
    { key: 'wom6', name: 'Word of mouth ×6', over: { aSocial: P0.aSocial * 6, contagionK: P0.contagionK * 6 } },
    { key: 'viral', name: 'Backlash goes viral', over: { virality: 3, aBuzz: P0.aBuzz * 5, contagionK: P0.contagionK * 2 } },
    { key: 'recession', name: 'Recession starts in week 1', over: { econStart: 1.2, downturnRisk: 1 } },
    { key: 'vacuum', name: 'Slow news week (nothing crowds the story out)', over: { newsMu: 0 } },
    { key: 'everyone', name: 'Every streamer hikes too', over: { industryP: 0.35 } },
    { key: 'altfit', name: 'Rivio is a near-perfect substitute', over: { altFit: 0.9 } },
  ],
};

export const streaming = {
  id: 'streaming',
  name: 'Streamly price change',
  decision,
  weeks: 12,
  market: STREAMLY_MARKET,
  network: { k: 10, rewire: 0.1 },
  stateLabels: ['With ads', 'Standard', 'Premium', 'Cancelled', 'Left for Rivio'],
  stateColors: ['#7aa6c2', '#2d5ba8', '#7b61d6', '#d1495b', '#e8a33d'],
  fanMetrics: ['subs', 'revenue', 'cancelRate', 'press', 'rivio'],
  summaryMetrics: ['year1', 'rev12', 'rev12Net', 'subsLost', 'peakChurn', 'rivioGain', 'endSubs'],

  // The world around the actors, stepped every week (see engine/environment.js).
  // Order matters: the regime feeds the economy index; news crowding feeds press and buzz.
  environment: [
    regime({
      key: 'econRegime', label: 'Economy regime', states: ['normal', 'downturn'],
      start: (ctx) => (ctx.params.econStart > 0.8 ? 1 : 0),
      leave: (ctx, s) => (s === 0 ? ctx.params.downturnRisk : 0.04),
      onSwitch: (ctx, s, ns) => (ns ? 'Recession fears grow; households start trimming subscriptions' : 'The economy steadies'),
    }),
    ar1({
      key: 'econ', label: 'Household budget stress', fmt: (v) => v.toFixed(2), tag: 'guessed',
      basis: 'Mean-reverting index with a downturn regime. Raises background churn ~15% per point and price sensitivity for tight budgets.',
      mu: (ctx) => (ctx.env.econRegime ? 1.2 : 0), phi: 0.85, sd: 0.08, start: (ctx) => ctx.params.econStart, lo: -1, hi: 2.5,
    }),
    ar1({
      key: 'newsLoad', label: 'Outside news crowding out the story', fmt: (v) => v.toFixed(2), tag: 'guessed',
      basis: 'Attention is finite: big outside stories cut how much coverage a price rise gets.',
      mu: (ctx) => ctx.params.newsMu, phi: 0.6, sd: 0.07, start: (ctx) => ctx.params.newsMu, lo: 0, hi: 1,
      jump: { p: (ctx) => (ctx.params.newsMu > 0 ? 0.07 : 0), size: 0.45, text: (ctx, u) => pickText(OUTSIDE_NEWS, u) },
    }),
    display({ key: 'press', label: 'Press heat (0 quiet, 1 backlash)', fmt: (v) => v.toFixed(2), tag: 'guessed', basis: 'Game master: jumps with the size of the hike, then feeds on cancellations; outside news crowds it out.' }),
    hawkes({
      key: 'buzz', label: 'Social-media buzz about Streamly', fmt: (v) => v.toFixed(2), tag: 'guessed',
      basis: 'Self-exciting (Hawkes) process, the standard model of viral attention (Crane & Sornette 2008): cancellation spikes and press feed it, and rare viral sparks set it off.',
      decay: (ctx) => attentionCarry(ctx.params.virality, ctx.laws), lo: 0, hi: 1.5,
      excite: (ctx) => {
        const last = ctx.series[ctx.series.length - 1];
        const over = last ? Math.max(0, last.cancelRate / ctx.env.baseWeekly - 1.3) : 0;
        return ctx.params.virality * 0.12 * Math.min(3, over) + 0.5 * Math.sqrt(ctx.params.virality) * (ctx.env.pressShock || 0) * (1 - 0.5 * ctx.env.newsLoad);
      },
      spark: { p: (ctx) => (ctx.hike ? 0.06 : 0.015) * ctx.params.virality, size: 0.3, text: (ctx) => (ctx.hike ? 'A #CancelStreamly video goes viral' : 'A Streamly meme makes the rounds') },
    }),
    display({ key: 'rep', label: 'Reputation damage (0 none, 1 severe)', fmt: (v) => v.toFixed(2), tag: 'guessed', basis: 'Slow stock fed by online heat and press, fading with a ~10-week half-life (LAWS.repKeep). Makes everyone a little more price sensitive while it lasts (v8).' }),
    ratchet({
      key: 'industry', label: 'Other streamers’ price rises since week 0 ($)', fmt: (v) => `$${v.toFixed(2)}`, tag: 'guessed',
      basis: 'Streaming prices drift up and rivals hike every few months. A hike that matches the market feels fairer (Kahneman, Knetsch & Thaler 1986), so anger shrinks as the industry rises.',
      drift: 0.01, lo: 0, jump: { p: (ctx) => ctx.params.industryP, size: 1, text: (ctx, u) => pickText(INDUSTRY_NEWS, u) },
    }),
    ar1({
      key: 'slateS', label: 'Streamly catalog buzz', fmt: (v) => v.toFixed(2), tag: 'guessed',
      basis: 'Random hits plus the tentpole lever. Fresh content lifts viewing value, cuts background churn and pulls lapsed members back (Antenna: churn dips after big releases).',
      mu: 0, phi: SLATE_PHI, sd: 0, start: SLATE_MEAN, lo: 0, hi: 1,
      jump: { p: SLATE_P, size: SLATE_SIZE, text: 'A new Streamly season lands well' },
      drive: (ctx) => (ctx.t === ctx.env.contentFrom ? 0.12 : 0),
    }),
    ar1({
      key: 'slateR', label: 'Rivio catalog buzz', fmt: (v) => v.toFixed(2), tag: 'guessed',
      basis: 'Rivio’s random hits plus its own content drops (an actor move). Makes Rivio a better substitute while it lasts.',
      mu: 0, phi: SLATE_PHI, sd: 0, start: SLATE_MEAN, lo: 0, hi: 1,
      jump: { p: SLATE_P, size: SLATE_SIZE, text: 'Rivio has a surprise hit' },
    }),
  ],
  playbook: null, // filled from data/playbooks/rivio.json when available
  headlines: null,

  defaultLevers: { stdNew: 14.99, premPolicy: 'follow', adsNew: 6.99, framing: 'none', grandfather: 'none', saveOffer: 'none', contentDrop: 'none' },
  levers: [
    { key: 'stdNew', label: 'Standard price', type: 'select', values: [12.99, 13.99, 14.49, 14.99, 15.49, 15.99, 16.99, 17.99, 18.99, 19.99], fmt: (v) => `$${v}` },
    { key: 'premPolicy', label: 'Premium', type: 'select', values: ['follow', 'hold'], names: { follow: 'Rises with Standard', hold: 'Held' } },
    { key: 'adsNew', label: 'Ad tier price', type: 'select', values: [6.99, 7.99], fmt: (v) => `$${v}` },
    { key: 'framing', label: 'Explain the hike', type: 'select', values: ['none', 'reason', 'costs'], names: { none: 'No reason given', reason: 'Reason given (new shows)', costs: 'Reason given (rising costs)' } },
    { key: 'grandfather', label: 'Long-time members', type: 'select', values: ['none', 'tenure2y'], names: { none: 'Same price', tenure2y: '2+ yrs keep old price 3 mo' } },
    { key: 'saveOffer', label: 'Cancel flow', type: 'select', values: ['none', 'targeted', 'downgrade', 'ladder'], names: { none: 'No offer', targeted: '50% off 1 month save offer', downgrade: 'Offer the ad plan', ladder: 'Ad plan, then 50% off' } },
    { key: 'contentDrop', label: 'Content', type: 'select', values: ['none', 'week3'], names: { none: 'Normal slate', week3: 'Tentpole show in week 3 ($25M)' } },
  ],

  // Calibrated by rejection-ABC on Netflix 2022 + 2023 (see scripts/precompute.mjs); these are priors' centres until then.
  defaultParams: {
    aEmail: 0.2, aBill: 0.4, sigma: 4, Akeep: 45, kAnger: 0.8, altFit: 0.6, rhoUp: 0.025,
    aPress: 0.04, aRival: 0.03, aSocial: 0.02, aBuzz: 0.03, gammaH: 3, eps: 0, tau: 1,
    pressSens: 1, rivalPersona: 'growth', priceSensMult: 1, attnMult: 1,
    econStart: 0, downturnRisk: 0.004, virality: 1, adArpu: 4, newsMu: 0.3, industryP: 0.035, contagionK: 1,
  },
  uncertainties: [
    { key: 'pressSens', label: 'Press appetite for the story', lo: 0.5, hi: 1.6 },
    { key: 'rivalPersona', label: 'Rivio strategy type', choices: ['growth', 'harvest', 'niche'] },
    { key: 'priceSensMult', label: 'Price sensitivity vs backtest', lo: 0.85, hi: 1.2 },
    { key: 'attnMult', label: 'Share who notice', lo: 0.8, hi: 1.25 },
    { key: 'econStart', label: 'Household budget stress at launch', lo: -0.5, hi: 1 },
    { key: 'downturnRisk', label: 'Weekly chance a downturn starts', lo: 0, hi: 0.015 },
    { key: 'virality', label: 'How viral a backlash gets', lo: 0.5, hi: 2 },
    { key: 'adArpu', label: 'Ad revenue per ad-plan member ($/mo)', lo: 2.5, hi: 6 },
  ],
  objective: (s) => s.year1,
  riskAversion: 0.5, // rank by mean - 0.5 * (mean - P10): a CFO cares about the bad tail

  // Pack-level traits that do not depend on the scenario (fixed per world for common random numbers).
  prepare(world) {
    const n = world.n;
    const rng = makeRng(mix(world.seed, 606));
    const d = {
      type: new Uint8Array(n), tenure: new Float32Array(n), view: new Float32Array(n), adCost: new Float32Array(n),
      fitR: new Float32Array(n), holdsR: new Uint8Array(n), billWeek: new Uint8Array(n), wNoise: new Float32Array(n),
      planU: new Float32Array(n), etaKeep: new Float32Array(n), etaCancel: new Float32Array(n),
    };
    for (let i = 0; i < n; i++) {
      const age = world.age[i];
      const serialP = age < 35 ? 0.33 : age < 55 ? 0.2 : 0.08;   // Antenna: ~1/3 of sign-ups are serial churners
      const u = rng();
      d.type[i] = u < serialP ? 2 : u < serialP + 0.3 ? 1 : 0; // 0 loyal, 1 rotator, 2 serial
      d.tenure[i] = (d.type[i] === 2 ? 6 : d.type[i] === 1 ? 18 : 40) * -Math.log(1 - rng() * 0.999);
      d.view[i] = (world.tv[i] ? 1.25 : 1) * (age < 35 ? 1.1 : age > 64 ? 0.9 : 1) * (world.kids[i] ? 1.1 : 1) * (world.sport[i] ? 1.05 : 1);
      d.adCost[i] = 5 * Math.exp(0.5 * rng.normal()) * (age < 35 ? 0.8 : 1.2);
      d.holdsR[i] = rng() < 0.5 ? 1 : 0; // compared with market.rival.hold at init
      d.planU[i] = rng();
      d.fitR[i] = 0.75 * Math.exp(0.25 * rng.normal());
      d.billWeek[i] = 1 + rng.int(4);
      d.wNoise[i] = Math.exp(0.25 * rng.normal());
      d.etaKeep[i] = 0.3 * rng.normal();
      d.etaCancel[i] = 0.3 * rng.normal();
      d.holdU = d.holdU || new Float32Array(n);
      d.holdU[i] = rng();
      d.inert = d.inert || new Uint8Array(n);
      d.inertU = d.inertU || new Float32Array(n);
      d.inertU[i] = rng(); // compared with the inert share (a shared law) at init
    }
    // Environment exposure: how much budget stress bites, and how online each household is.
    d.tight = new Float32Array(n); d.online = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const inc = world.income[i];
      d.tight[i] = (inc < 50000 ? 1.5 : inc < 110000 ? 1 : 0.4) * (world.kids[i] ? 1.15 : 1) * (world.frugal[i] ? 1.2 : 1);
      d.online[i] = world.social[i] * (world.age[i] < 35 ? 1.3 : world.age[i] < 55 ? 1 : 0.6);
    }
    // Streamly's customer profile: Netflix-like US subscriber mix (guessed): younger and more urban than adults overall.
    d.weight = rake(world, [
      { code: (i) => ageBucket(world.age[i]), target: [0.38, 0.37, 0.25] },
      { code: (i) => world.big[i], target: [0.7, 0.3] },
    ]);
    return d;
  },

  init(ctx) {
    const { world, data, n, params, levers } = ctx;
    const market = typeof ctx.sc.market === 'string' ? NETFLIX_MARKETS[ctx.sc.market] : ctx.sc.market || STREAMLY_MARKET;
    const tiers = market.tiers.map((t) => ({ ...t }));
    // Streamly levers set the new prices; historical markets carry their own.
    if (!ctx.sc.market) {
      const dStd = levers.stdNew - tiers[1].old;
      tiers[0].new = levers.adsNew;
      tiers[1].new = levers.stdNew;
      tiers[2].new = levers.premPolicy === 'follow' ? Math.round((tiers[2].old + Math.max(0, dStd) * 1.4) * 2) / 2 - 0.01 : tiers[2].old;
      if (dStd <= 0) tiers[2].new = tiers[2].old;
    }
    const T = tiers.length;
    ctx.T = T; ctx.tiers = tiers; ctx.market = market;
    ctx.hike = tiers.some((t) => t.new > t.old + 1e-9);
    const st = (ctx.state = {
      s: new Uint8Array(n), ref: new Float32Array(n), H: new Float32Array(n), aF: new Float32Array(n), aS: new Float32Array(n),
      W: new Float32Array(n), scale: new Float32Array(n), change: new Uint8Array(n), since: new Int16Array(n), reason: new Uint8Array(n),
      prev: new Uint8Array(n), holds: new Uint8Array(n), everCancel: new Uint8Array(n), downgraded: new Uint8Array(n), intent: new Uint8Array(n),
      leftAt: new Int16Array(n).fill(-1), offered: new Uint8Array(n), paid: new Float64Array(n),
      aware: new Uint8Array(n), unfair: new Uint8Array(n), calm: new Uint8Array(n), why: new Uint8Array(n), everIntent: new Uint8Array(n),
    });
    // Appraisal (shared law): does this person judge the change unfair, given the reason announced?
    ctx.reasonKey = ctx.sc.market ? market.reason || 'none' : levers.framing === 'costs' ? 'costs' : levers.framing === 'reason' ? 'content' : 'none';
    const pU = pUnfair(ctx.reasonKey, ctx.laws);
    for (let i = 0; i < n; i++) st.unfair[i] = ctx.u(i, 0, P.UNFAIR) < pU ? 1 : 0;
    ctx.whyTotals = new Float64Array(WHY.length); ctx.sayDo = { intended: 0, acted: 0 };
    const cum = []; market.mix.reduce((a, m, k) => (cum[k] = a + m), 0);
    let wsum = 0;
    for (let i = 0; i < n; i++) wsum += data.weight[i];
    ctx.wscale = market.scale / wsum;
    // Baseline weekly hazard by type, normalized so the weighted mean hits the market's baseline monthly churn.
    const typeMult = [0.45, 1.3, 3.0];
    let wm = 0;
    for (let i = 0; i < n; i++) wm += data.weight[i] * typeMult[data.type[i]];
    wm /= wsum;
    // The economy now moves week by week (environment process `econ`), so it scales the hazard in step().
    const baseWeekly = 1 - Math.pow(1 - market.baselineMonthly, 1 / WEEKS_PER_MONTH);
    ctx.h0 = baseWeekly / wm; ctx.typeMult = typeMult;
    const sigma = params.sigma / params.priceSensMult;
    for (let i = 0; i < n; i++) {
      // Plan: richer and family households skew to higher tiers.
      const tilt = clamp((Math.log(world.income[i] / 70000) * 0.15) + (world.kids[i] ? 0.08 : 0), -0.25, 0.25);
      let u = clamp(data.planU[i] + tilt, 0, 0.9999), k = 0;
      while (k < T - 1 && u > cum[k]) k++;
      st.s[i] = k; st.prev[i] = k;
      st.ref[i] = tiers[k].old;
      st.H[i] = 1 - Math.exp(-data.tenure[i] / 12);
      st.W[i] = params.Akeep * data.view[i] * data.wNoise[i];
      const inc = world.income[i];
      st.scale[i] = clamp(sigma * Math.sqrt(inc / 60000) * (world.hh[i] >= 3 ? 0.85 : 1) * (world.frugal[i] ? 0.8 : 1), 0.3 * sigma, 3 * sigma);
      const grand = ctx.hike && levers.grandfather === 'tenure2y' && data.tenure[i] >= 24 && !ctx.sc.market; // nothing to protect from without a hike
      // market.billDelay: weeks between the announcement and existing subscribers' first higher bill (0 for Netflix)
      st.change[i] = data.billWeek[i] + (grand ? 13 : 0) + (market.billDelay || 0);
      st.holds[i] = data.holdU[i] < market.rival.hold ? 1 : 0;
    }
    const r = market.rival;
    ctx.env = {
      press: 0, baseWeekly, stdNow: tiers[Math.min(1, T - 1)].new ?? tiers[1].old,
      rival: { price: r.price, fit: r.fit, promoUntil: -1, discount: 0, salUntil: -1, sal: 0, active: r.active, moves: r.moves !== false },
      contentFrom: levers.contentDrop === 'week3' && !ctx.sc.market ? 3 : 99,
      saveCost: 0, saves: 0, offerDowngrades: 0, pressShock: 0, contentCost: levers.contentDrop === 'week3' && !ctx.sc.market ? 25e6 : 0,
    };
    ctx.subs0 = 0;
    for (let i = 0; i < n; i++) ctx.subs0 += data.weight[i];
    ctx.subs0 *= ctx.wscale;
    ctx.V = new Float64Array(8); ctx.opt = new Int8Array(8);
  },

  events(ctx) {
    const { t, env } = ctx;
    if (t === 0 && ctx.hike) ctx.events.push({ t, type: 'company', text: describeHike(ctx) });
    if (t === env.contentFrom) ctx.events.push({ t, type: 'company', text: 'Streamly releases its tentpole show.' });
  },

  actors: [
    {
      id: 'rival', every: 2, offset: 0,
      active: (ctx) => ctx.env.rival.moves,
      decide(ctx) {
        const bucket = rivalBucket(ctx);
        const entry = (streaming.playbook && streaming.playbook[bucket]) || fallbackRival(bucket);
        const action = sampleAction(entry.probs, ctx.ku(RIVAL_ID, ctx.t, 0));
        // Game-theory referee: static Bertrand best response on a logit demand (Rivio margin cost $6).
        const beta = ctx.meanInvScale || 0.15;
        const share = ctx.rivalShare || 0.2;
        const br = clamp(6 + 1 / (beta * (1 - share)), 8, 22);
        const nextPrice = ctx.env.rival.price + (action === 'price_cut' ? -1 : action === 'follow_up' ? 1 : 0);
        const drift = action === 'follow_up' && nextPrice > br + 1.5;
        return { action, label: RIVAL_ACTIONS[action].label, why: entry.why, bucket, source: streaming.playbook && streaming.playbook[bucket] ? 'llm' : 'rules', referee: Math.round(br * 100) / 100, drift };
      },
      apply(ctx, m) {
        const r = ctx.env.rival, t = ctx.t;
        if (m.action === 'promo') { r.promoUntil = t + 12; r.discount = 0.5; r.sal = 1; r.salUntil = t + 1; }
        if (m.action === 'price_cut') r.price -= 1;
        if (m.action === 'follow_up') r.price += 1;
        if (m.action === 'ad_blitz') { r.sal = 1.5; r.salUntil = t + 1; ctx.env.press = Math.min(1, ctx.env.press + 0.08); }
        if (m.action === 'content_drop') { ctx.env.slateR = Math.min(1, ctx.env.slateR + 0.15); r.sal = 0.6; r.salUntil = t + 1; }
        if (m.action === 'bundle') { r.promoUntil = t + 8; r.discount = 0.25; r.sal = 0.5; r.salUntil = t + 1; }
        if (m.action !== 'hold') ctx.events.push({ t, type: 'rival', text: `${ctx.market.rival.name}: ${m.label}` });
      },
    },
  ],

  // Game master: turns company + rival moves and churn into a press-heat number (0..1).
  gameMaster(ctx) {
    const { t, env, params, levers } = ctx;
    let shock = 0;
    if (t === 0 && ctx.hike) {
      const t1 = ctx.tiers[Math.min(1, ctx.T - 1)];
      const pct = Math.max(...ctx.tiers.map((x) => (x.new - x.old) / x.old), (t1.new - t1.old) / t1.old);
      shock = params.pressSens * pct * 3 * (pUnfair(ctx.reasonKey, ctx.laws) / pUnfair('none', ctx.laws)) * (levers.grandfather === 'tenure2y' && !ctx.sc.market ? 0.8 : 1);
    }
    const last = ctx.series.length ? ctx.series[ctx.series.length - 1] : null;
    if (last) shock += 0.05 * Math.min(2, Math.max(0, last.cancelRate / env.baseWeekly - 1.5)) * params.pressSens;
    shock += 0.04 * (env.buzz || 0) * params.pressSens;   // journalists pick up what trends online
    shock *= 1 - 0.6 * (env.newsLoad ?? 0.3);             // ...unless bigger stories crowd it out
    env.pressShock = shock;
    env.press = clamp(0.55 * env.press + shock, 0, 1);
    env.rep = repStep(env.rep ?? 0, Math.min(1, 0.5 * env.press + 0.5 * heatOf(env.buzz ?? 0, ctx.laws)), ctx.laws);
    if (shock > 0.12) ctx.events.push({ t, type: 'press', text: headline(ctx) });
  },

  step(ctx) {
    const { n, t, data, world, state: st, params, env, levers, tiers, T, u, V, opt } = ctx;
    const r = env.rival;
    const promoOn = t <= r.promoUntil;
    const pR = r.price * (promoOn ? 1 - r.discount : 1);
    const salR = t <= r.salUntil ? r.sal : 0;
    // The environment this week (all moved by engine/environment.js before anyone acts)
    const econ = env.econ ?? 0;
    const econHaz = Math.max(0.5, 1 + 0.15 * econ);                 // budgets: background churn
    const slateDev = (env.slateS ?? SLATE_MEAN) - SLATE_MEAN;
    const hazSlate = clamp(1 - 1.5 * slateDev, 0.5, 1.3);           // fresh content keeps people
    const Wmult = 1 + slateDev;
    const resubMult = (1 + 15 * Math.max(0, slateDev)) * clamp(1 - 0.15 * econ, 0.6, 1.2);
    const rFit = 1 + ((env.slateR ?? SLATE_MEAN) - SLATE_MEAN);     // Rivio's catalog
    const crowd = 1 - 0.5 * (env.newsLoad ?? 0.3);                  // outside news
    const buzz = env.buzz ?? 0;
    const heat = heatOf(buzz, ctx.laws);                             // online backlash, 0..1
    const repMult = 1 + ctx.laws.repSens * (env.rep ?? 0);           // damaged reputation: more price sensitive
    const fairMult = 1 / (1 + 0.35 * (env.industry ?? 0));          // "everyone is raising prices"
    const coping = copingMult(promoOn && r.active ? Math.min(1, 2 * r.discount) : 0, ctx.laws); // a rival deal gives anger somewhere to go
    const cancelHazR = 1 - Math.pow(1 - 0.045, 1 / WEEKS_PER_MONTH);
    const offer = ctx.sc.market && !ctx.market.allowOffers ? 'none' : levers.saveOffer; // historical markets replay with no offer
    const adsIdx = tiers.findIndex((x) => x.ads && x.open);
    let invScale = 0, wsum = 0, rivN = 0;
    for (let i = 0; i < n; i++) {
      const s = st.s[i];
      const w = data.weight[i];
      if (s < T) {
        const tier = tiers[s];
        const hiked = tier.new > tier.old + 1e-9;
        const changed = t >= st.change[i];
        const pNow = changed ? tier.new : tier.old;
        invScale += w / st.scale[i]; wsum += w;
        if (st.holds[i]) rivN += w;
        // 0) people who already decided to leave act on it: inert people sit on it, a bill is a reminder (LAWS.actProb)
        const billWeek = changed && (t - st.change[i]) % WEEKS_PER_MONTH === 0;
        if (st.intent[i]) {
          if (u(i, t, P.INTENT) < actProb(data.inertU[i] < ctx.laws.inertShare, billWeek, ctx.laws)) { const toR = st.intent[i] === 2; st.intent[i] = 0; cancel(ctx, i, 1, toR); continue; }
        }
        // 1) background churn (content gaps, budgets) amplified by neighbours who just left
        const contagion = Math.min(0.5 * Math.max(1, params.contagionK), params.contagionK * ctx.laws.socialPerFriend * ctx.exposure[i] * world.social[i]);
        const h = ctx.h0 * ctx.typeMult[data.type[i]] * (1 + contagion) * hazSlate * econHaz;
        // 1a) backlash: people who feel wronged act on it more often while the story is hot online (LAWS.backlashPush)
        const hB = h * (backlashMult(heat, ctx.hike && hiked && st.aware[i] && st.unfair[i] && !st.calm[i], ctx.laws) - 1);
        const uBG = u(i, t, P.BG);
        if (uBG < h) { st.why[i] = u(i, t, P.WHY) < contagion / (1 + contagion) ? 1 : 0; cancel(ctx, i, 0, u(i, t, P.BGRIV) < 0.25 * (r.active ? 1 : 0.5)); continue; }
        if (uBG < h + hB) { st.why[i] = 3; cancel(ctx, i, 1, u(i, t, P.BGRIV) < 0.25 * (r.active ? 1 : 0.5)); continue; }
        // 1b) press keeps re-igniting anger in people who already feel wronged (and haven't made peace)
        if (hiked && ctx.hike && st.aware[i] && st.unfair[i] && !st.calm[i] && env.press > 0) addMemory(st.aF, st.aS, i, ctx.laws.reignite * env.press * params.kAnger * world.fair[i] * feltLoss(tier.new, tier.old, 1, ctx.laws) * fairMult);
        // 2) attention gate: did anything salient make this household reconsider this week?
        const a = world.attn[i] * params.attnMult;
        let pE = 0, pB = 0, hikeNotice = false;
        if (hiked && ctx.hike) {
          if (t === 0) pE = params.aEmail * a * (st.change[i] > 12 ? 0.3 : 1);
          if (t === st.change[i]) pB = params.aBill * a;
          else if (billWeek) pB = (t === st.change[i] + WEEKS_PER_MONTH ? 0.5 : 0.3) * params.aBill * a * Math.min(1, feltLoss(tier.new, st.ref[i], 1, ctx.laws) / Math.max(0.01, 0.05 * tier.old));
        }
        const pPress = params.aPress * env.press * a * crowd * (ctx.hike ? 1 : 0.3);
        const pRiv = r.active ? params.aRival * salR * a : 0;
        const pSoc = params.aSocial * ctx.exposure[i] * world.social[i];
        const pBuzz = params.aBuzz * buzz * a * data.online[i];
        const pAny = attention([pE, pB, pPress, pRiv, pSoc, pBuzz]);
        if (u(i, t, P.ATT) < pAny) {
          const uN = u(i, t, P.NOTICE) * pAny;
          hikeNotice = uN < pE + pB;
          const pFuture = hiked ? tier.new : pNow;
          if (hikeNotice || (hiked && (pPress > 0 || pBuzz > 0))) {
            // appraisal: unfair -> anger; finding out from the bill (not the email) is a surprise and angers more
            const surprise = hikeNotice && !st.aware[i] && uN >= pE;
            const felt = params.kAnger * world.fair[i] * feltLoss(tier.new, tier.old, 1, ctx.laws) * (hikeNotice ? 1 : 0.5);
            const anger = (appraiseAnger(felt, st.unfair[i], surprise, ctx.laws)
              + (st.unfair[i] ? 0.5 * env.press * world.fair[i] + 0.3 * buzz * world.fair[i] * (hiked ? 1 : 0) : 0)) * fairMult;
            addMemory(st.aF, st.aS, i, anger);
            if (hiked) st.aware[i] = 1;
          }
          const angerNow = (st.aF[i] + st.aS[i]) * coping;
          // budget stress makes tight households more price-sensitive this week
          const sc = st.scale[i] / (Math.max(0.6, 1 + 0.2 * econ * data.tight[i]) * repMult);
          const W = st.W[i] * Wmult;
          let K = 0;
          // keep current plan
          V[K] = (W * tier.q - data.adCost[i] * tier.ads + params.gammaH * st.H[i] - pFuture - feltLoss(pFuture, st.ref[i], world.lambda[i], ctx.laws) - angerNow) / sc + data.etaKeep[i];
          opt[K++] = s;
          // downgrade to a cheaper open tier
          for (let j = 0; j < T; j++) {
            if (j === s || !tiers[j].open) continue;
            const tj = tiers[j];
            if (tj.new >= tier.new || tj.q > tier.q + 1e-9) continue;
            V[K] = (W * tj.q - data.adCost[i] * tj.ads + 0.5 * params.gammaH * st.H[i] - tj.new - 0.7 * angerNow - 2) / sc + data.etaKeep[i];
            opt[K++] = j;
          }
          // cancel (outside option)
          V[K] = data.etaCancel[i]; opt[K++] = T;
          // switch to the rival
          if (r.active) {
            V[K] = (W * params.altFit * r.fit * data.fitR[i] * (st.holds[i] ? 1.2 : 1) * rFit - (st.holds[i] ? 0 : pR) - (st.holds[i] ? 0 : 3)) / sc + data.etaCancel[i];
            opt[K++] = T + 1;
          }
          const ci = chooseU(V, K, params.tau, params.eps, u(i, t, P.CH1), u(i, t, P.CH2));
          let c = opt[ci];
          if (c >= T && offer !== 'none') {
            let kept = false;
            // a) offer the ad plan in the cancel flow (no switching hassle: it's one click)
            if ((offer === 'downgrade' || offer === 'ladder') && adsIdx >= 0 && adsIdx !== s && tiers[adsIdx].new < pFuture) {
              const ta = tiers[adsIdx];
              const vAds = (W * ta.q - data.adCost[i] + 0.8 * params.gammaH * st.H[i] - ta.new - 0.7 * angerNow) / sc + data.etaKeep[i];
              st.offered[i] = 1;
              if (u(i, t, P.OFFER) < sigmoid((vAds - V[ci]) / params.tau)) { c = adsIdx; kept = true; env.offerDowngrades += w; }
            }
            // b) targeted 50%-off month for long-tenure or premium members
            if (!kept && (offer === 'targeted' || offer === 'ladder') && (data.tenure[i] >= 12 || s === T - 1)) {
              const vKeep = V[0] + (0.5 * pFuture) / sc;
              if (u(i, t, P.SAVE) < sigmoid((vKeep - V[ci]) / params.tau)) { c = s; env.saves += w; env.saveCost += w * 0.5 * pFuture; st.paid[i] -= 0.5 * pFuture; makePeace(st, i, ctx.laws); }
            }
          }
          if (c === T || c === T + 1) {
            // why: a rival's promotion pulled them, or the bigger of felt price pain and anger
            st.why[i] = c === T + 1 && promoOn ? 4 : 2 + dominant([feltLoss(pFuture, st.ref[i], world.lambda[i], ctx.laws), angerNow]);
            if (!st.everIntent[i]) { st.everIntent[i] = 1; ctx.sayDo.intended += w; }
          }
          if (c === T || c === T + 1) { st.intent[i] = c === T ? 1 : 2; if (u(i, t, P.PROC) < actProb(data.inertU[i] < ctx.laws.inertShare, billWeek || t === 0, ctx.laws)) { st.intent[i] = 0; cancel(ctx, i, 1, c === T + 1); continue; } c = s; }
          else st.intent[i] = 0;
          if (c !== s) { st.s[i] = c; st.downgraded[i] = 1; env.downgrades = (env.downgrades || 0) + w; st.ref[i] = tiers[c].new; makePeace(st, i, ctx.laws); }
        }
        // 3) memory, habit and reference price evolve
        st.H[i] += (world.habitRate[i] / WEEKS_PER_MONTH) * (1 - st.H[i]);
        st.ref[i] = refStepAsym(st.ref[i], pNow, params.rhoUp, ctx.laws.refDown);
      } else if (s === T) {
        // cancelled: resubscribe hazard ~9%/month in months 1-3, ~2% after (Antenna)
        st.since[i]++;
        const base = st.since[i] <= 13 ? 0.0233 : 0.005;
        const hz = base * (st.reason[i] ? 0.6 : 1) * resubMult * (promoOn && r.active ? 0.8 : 1);
        if (u(i, t, P.RESUB) < hz) {
          let k = st.prev[i];
          if (!tiers[k].open || (st.reason[i] && tiers[0].open && u(i, t, P.RESUBK) < 0.5)) k = tiers.findIndex((x) => x.open);
          st.s[i] = k; st.ref[i] = tiers[k].new; st.since[i] = 0; st.aF[i] = 0; st.aS[i] = 0; st.calm[i] = 1;
          env.resubs = (env.resubs || 0) + w;
        }
      } else {
        // left for the rival: Rivio's own churn returns them to the pool
        rivN += w;
        if (u(i, t, P.RIVCH) < cancelHazR) { st.s[i] = T; st.since[i] = 0; }
      }
    }
    decayMemory(st.aF, st.aS, n);
    ctx.meanInvScale = wsum ? invScale / wsum : 0.15;
    ctx.rivalShare = rivN / Math.max(1, wsum + rivN);
    env.stdNow = tiers[Math.min(1, T - 1)].new;
  },

  measure(ctx) {
    const { n, data, state: st, T, tiers, t, env } = ctx;
    const adArpu = ctx.sc.market ? 0 : ctx.params.adArpu; // ad revenue per ad-plan member, $/month
    const byTier = new Float64Array(T + 2);
    let rev = 0, anger = 0, sub = 0;
    for (let i = 0; i < n; i++) {
      const s = st.s[i], w = data.weight[i];
      byTier[s] += w;
      if (s < T) {
        const p = t >= st.change[i] ? tiers[s].new : tiers[s].old;
        const weekly = ((p + (tiers[s].ads ? adArpu : 0)) * 12) / 52;
        rev += w * weekly; st.paid[i] += weekly; sub += w; anger += w * (st.aF[i] + st.aS[i]);
      }
    }
    const k = ctx.wscale;
    const cancels = (env.cancelsW || 0) * k;
    const subsStart = ctx.lastSubs ?? ctx.subs0;
    const row = {
      t: t + 1, subs: sub * k, byTier: Array.from(byTier, (x) => x * k), cancels, cancelRate: cancels / Math.max(1, subsStart),
      downgrades: (env.downgrades || 0) * k, offerDowngrades: env.offerDowngrades * k, resubs: (env.resubs || 0) * k, saves: env.saves * k,
      revenue: rev * k - env.saveCost * k, press: env.press, anger: sub ? anger / sub : 0,
      rivio: (byTier[T + 1] + ctx.rivalShare * 0) * k, rivalPrice: env.rival.price,
    };
    ctx.lastSubs = row.subs;
    env.cancelsW = 0; env.downgrades = 0; env.offerDowngrades = 0; env.resubs = 0; env.saves = 0; env.saveCost = 0;
    return row;
  },

  summarize(ctx) {
    const s = ctx.series;
    const rev12 = s.reduce((a, r) => a + r.revenue, 0);
    const endRev = s[s.length - 1].revenue;
    const year1 = rev12 + endRev * Math.max(0, 52 - s.length) - ctx.env.contentCost;
    const months = monthlyChurn(s, ctx.subs0);
    return {
      rev12, rev12Net: rev12 - ctx.env.contentCost, contentCost: ctx.env.contentCost,
      year1, endSubs: s[s.length - 1].subs, subsLost: ctx.subs0 - s[s.length - 1].subs,
      peakChurn: Math.max(...months), months, rivioGain: s[s.length - 1].rivio,
      downgrades: s.reduce((a, r) => a + r.downgrades, 0), saves: s.reduce((a, r) => a + r.saves, 0),
      offerDowngrades: s.reduce((a, r) => a + r.offerDowngrades, 0),
      whyLeft: Object.fromEntries(WHY.map((k, j) => [k, ctx.whyTotals[j] * ctx.wscale])),
      sayDo: { intended: ctx.sayDo.intended * ctx.wscale, actedShare: ctx.sayDo.intended ? ctx.sayDo.acted / ctx.sayDo.intended : 0 },
    };
  },

  // What an earlier hike leaves behind, faded over the gap: the part of it people never got used to, and old anger.
  carry(ctx, past, gapWeeks) {
    const st = ctx.state, ps = past.state;
    const keep = Math.pow(1 - ctx.params.rhoUp, gapWeeks), aKeep = Math.pow(MEMORY.slowDecay, gapWeeks);
    for (let i = 0; i < ctx.n; i++) {
      if (ps.s[i] >= past.T || st.s[i] >= ctx.T) continue;
      const paid = past.tiers[ps.s[i]].new;
      const gap = Math.max(0, (paid - ps.ref[i]) / paid) * keep;
      st.ref[i] = ctx.tiers[st.s[i]].old * (1 - gap);
      st.aS[i] += ps.aS[i] * aKeep;
    }
  },

  code(ctx, i) {
    const s = ctx.state.s[i];
    return s < ctx.T ? Math.min(s, 2) : s === ctx.T ? 3 : 4;
  },
};

function cancel(ctx, i, priceDriven, toRival) {
  const st = ctx.state, w = ctx.data.weight[i];
  ctx.whyTotals[st.why[i]] += w;
  if (priceDriven && st.everIntent[i] && !st.everCancel[i]) ctx.sayDo.acted += w;
  st.prev[i] = st.s[i];
  st.s[i] = toRival ? ctx.T + 1 : ctx.T;
  st.since[i] = 0; st.reason[i] = priceDriven; st.everCancel[i] = 1;
  if (st.leftAt[i] < 0) st.leftAt[i] = ctx.t;
  ctx.recent[i] = 1;
  ctx.env.cancelsW = (ctx.env.cancelsW || 0) + ctx.data.weight[i];
}

// Made peace (took an offer, downgraded): anger cools and press stops re-igniting it.
function makePeace(st, i, L) { st.aF[i] *= L.calm; st.aS[i] *= L.calm; st.calm[i] = 1; }

export function monthlyChurn(series, subs0) {
  const out = [];
  let start = subs0;
  for (let m = 0; m * WEEKS_PER_MONTH < series.length; m++) {
    const rows = series.slice(m * WEEKS_PER_MONTH, (m + 1) * WEEKS_PER_MONTH);
    const c = rows.reduce((a, r) => a + r.cancels, 0);
    out.push(c / start);
    start = rows[rows.length - 1].subs;
  }
  return out;
}

function describeHike(ctx) {
  const parts = ctx.tiers.filter((t) => t.new !== t.old).map((t) => `${t.label} $${t.old}→$${t.new}`);
  return `Price change announced: ${parts.join(', ')}.`;
}

function headline(ctx) {
  const e = ctx.env;
  const bucket = e.press > 0.6 ? 'hot' : e.press > 0.3 ? 'warm' : 'mild';
  const pool = (streaming.headlines && streaming.headlines[bucket]) || {
    hot: ['Subscribers revolt as Streamly hikes prices again', 'Streamly hike sparks #CancelStreamly trend'],
    warm: ['Streamly raises prices; analysts expect a churn bump', 'Is Streamly still worth it? Readers weigh in'],
    mild: ['Streamly adjusts plan prices', 'Streamly price change draws a shrug'],
  }[bucket];
  return pool[Math.floor(ctx.ku(HEADLINE_ID, ctx.t, 0) * pool.length)];
}

// Earlier Netflix hike used only as history for Jan 2022 (Oct 2020: Standard $12.99→$13.99, Premium $15.99→$17.99).
NETFLIX_MARKETS.oct2020 = {
  name: 'Netflix US, Oct 2020 (history only)', baselineMonthly: 0.023, month: 10,
  tiers: [
    { key: 'basic', label: 'Basic', old: 8.99, new: 8.99, ads: 0, q: 0.8, open: 1 },
    { key: 'std', label: 'Standard', old: 12.99, new: 13.99, ads: 0, q: 1.0, open: 1 },
    { key: 'prem', label: 'Premium', old: 15.99, new: 17.99, ads: 0, q: 1.22, open: 1 },
  ],
  mix: [0.27, 0.5, 0.23], rival: { name: 'other services', price: 10.5, fit: 1.0, hold: 0.4, active: true, moves: false }, scale: 1, historyOnly: true, reason: 'content',
};
