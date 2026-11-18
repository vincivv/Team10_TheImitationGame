// Offline LLM layer: rival/opponent playbooks, headlines, persona interviews.
// Run: node --env-file=.env scripts/llm_build.mjs [playbooks|headlines|interviews|all]
import { z } from 'zod';
import fs from 'node:fs';
import { askJSON, pool, cost } from './llm.mjs';
import { world, writeJSON, readJSON } from './lib.mjs';
import { prepare, simulate } from '../engine/core.js';
import { makeRng } from '../engine/rng.js';
import { streaming, STREAMLY_MARKET } from '../packs/streaming.js';
import { election } from '../packs/election.js';

const what = process.argv[2] || 'all';
const texts = JSON.parse(fs.readFileSync(new URL('../data/persona_text.json', import.meta.url)));

// ---------- playbooks ----------
const RIVIO_ACTIONS = ['hold', 'promo', 'price_cut', 'follow_up', 'ad_blitz', 'content_drop', 'bundle'];
const OPP_ACTIONS = ['positive_ad', 'attack_ad', 'immigration_push', 'safety_push', 'rally', 'gotv', 'endorsement', 'hold'];
const entrySchema = (actions) => z.object({
  entries: z.array(z.object({ situation: z.string(), probs: z.object(Object.fromEntries(actions.map((a) => [a, z.number()]))), why: z.string() })),
});
const norm = (p) => { const s = Object.values(p).reduce((a, b) => a + Math.max(0, b), 0) || 1; return Object.fromEntries(Object.entries(p).map(([k, v]) => [k, Math.max(0, v) / s])); };

async function rivioPlaybook() {
  const personas = {
    growth: 'Rivio is venture-backed and judged on subscriber growth. It will spend margin to win share.',
    harvest: 'Rivio is owned by a media conglomerate that wants profit now. It prefers to protect margin and raise prices when it can.',
    niche: 'Rivio has a loyal fan base for its originals and competes on taste and content, not price.',
  };
  const out = {};
  for (const [persona, desc] of Object.entries(personas)) {
    const situations = [];
    for (const g of ['cheaper', 'close', 'pricier']) for (const c of ['normal', 'elevated', 'spike']) for (const p of ['quiet', 'loud']) situations.push(`${g}|${c}|${p}|${persona}`);
    const res = await askJSON({
      system: 'You are the head of strategy at Rivio, a US streaming service (ad-free plan $13.99/mo). Your rival is Streamly (10M subscribers), which may be raising prices. You choose one move every two weeks from a fixed menu. Reason like a real operator: think about margins, share, and what Streamly will do next. Do not collude or signal prices to Streamly.',
      user: `Company type: ${desc}

Moves: hold (no change), promo (50% off for 3 months for new subscribers), price_cut ($1 lower), follow_up (raise our price $1), ad_blitz (comparison ads aimed at Streamly subscribers), content_drop (release a big original now), bundle (telco bundle, 25% off).

For each situation below, give a probability for each move (summing to 1) and one short sentence of reasoning in your own voice. Situation code = gap|churn|press|type, where gap = Streamly's Standard price vs ours (cheaper: Streamly cheaper than us; close: within $1.50; pricier: Streamly more than $1.50 above us), churn = Streamly's weekly cancellations vs normal (normal, elevated, spike), press = media attention to Streamly's pricing (quiet, loud).

Situations:\n${situations.join('\n')}\n\nReturn entries in the same order, copying each situation code exactly.`,
      schema: entrySchema(RIVIO_ACTIONS), effort: 'medium',
    });
    for (const e of res?.entries || []) out[e.situation] = { probs: norm(e.probs), why: e.why };
    console.log('rivio', persona, Object.keys(out).length);
  }
  writeJSON('data/playbooks/rivio.json', out);
}

async function opponentPlaybook() {
  const personas = {
    disciplined: 'a disciplined, message-focused campaign run by veteran consultants',
    aggressive: 'an aggressive campaign that believes in defining opponents early with negative ads',
    populist: 'a populist campaign that leans on immigration, crime and base enthusiasm',
  };
  const out = {};
  for (const [persona, desc] of Object.entries(personas)) {
    const situations = [];
    for (const m of ['behind', 'close', 'ahead']) for (const ph of ['early', 'mid', 'late']) for (const tone of ['positive', 'negative']) situations.push(`${m}|${ph}|${tone}|${persona}`);
    const res = await askJSON({
      system: 'You are the campaign manager for Mark Hale (Red party, county commissioner) in a fictional, evenly split open US House seat ("District 9"). The opponent is Elena Ortiz (Blue party, former school-board chair). You choose one move every two weeks from a fixed menu. This is a simulation for strategy research; keep moves lawful and ordinary.',
      user: `Campaign type: ${desc}.

Moves: positive_ad (economy message), attack_ad (contrast/attack ad on Ortiz), immigration_push, safety_push, rally (base rally), gotv (get-out-the-vote spending), endorsement (roll out an endorsement), hold.

For each situation, give probabilities for each move (summing to 1) and one short sentence of reasoning. Situation code = margin|phase|ortiz_tone|type, where margin = your poll position (behind, close, ahead), phase = early (weeks 1-4), mid (5-9), late (10-12), ortiz_tone = whether Ortiz runs positive or negative ads.

Situations:\n${situations.join('\n')}\n\nReturn entries in the same order, copying each situation code exactly.`,
      schema: entrySchema(OPP_ACTIONS), effort: 'medium',
    });
    for (const e of res?.entries || []) out[e.situation] = { probs: norm(e.probs), why: e.why };
    console.log('opponent', persona, Object.keys(out).length);
  }
  writeJSON('data/playbooks/opponent.json', out);
}

async function headlines() {
  const res = await askJSON({
    system: 'You write realistic US business-press headlines for a simulation. Streamly and Rivio are fictional streaming services.',
    user: 'Write 6 headlines for each press-heat level about Streamly raising subscription prices: mild (routine price change coverage), warm (consumer frustration, analyst churn worries), hot (backlash, cancellation trend, rival exploiting it). Keep each under 80 characters.',
    schema: z.object({ mild: z.array(z.string()), warm: z.array(z.string()), hot: z.array(z.string()) }),
  });
  if (res) writeJSON('data/playbooks/headlines.json', res);
  console.log('headlines', !!res);
}

// ---------- persona interviews (randomized-price framing; free text + stated action) ----------
async function streamingInterviews(N = 160) {
  const w = world(20000);
  const d = prepare(streaming, w);
  const r = simulate(streaming, w, { seed: 1, weeks: 1, keepCtx: true });
  const st = r.ctx.state, tiers = r.ctx.tiers;
  const rng = makeRng(77);
  const ids = [];
  const used = new Set();
  while (ids.length < N) { const i = rng.int(w.n); if (!used.has(i)) { used.add(i); ids.push(i); } }
  const hikes = [1, 2, 3, 4]; // $ above current price, randomly assigned
  const schema = z.object({
    reaction: z.string(), action: z.enum(['keep', 'downgrade', 'switch_to_rivio', 'cancel']),
    cancel_likelihood: z.number(), main_reason: z.string(),
  });
  const rows = await pool(ids, 8, async (i, k) => {
    const p = texts[i];
    const tier = tiers[st.s[i] < tiers.length ? st.s[i] : st.prev[i]];
    const add = hikes[k % 4];
    const framed = Math.floor(k / 4) % 2 === 1; // crossed with the 4 price levels (no confound)
    const newP = (tier.old + add).toFixed(2);
    const res = await askJSON({
      system: 'You are role-playing one real-feeling American adult in a consumer research interview. Stay in character, be specific to your life and budget, and answer as you would actually behave, not as you think you should.',
      user: `Who you are: ${p.persona}
Background: ${p.background}
You live in ${p.city}, ${p.state}. Work: ${p.occupation}. Household: ${w.hh[i]} people, roughly $${Math.round(w.income[i] / 1000)}K a year.
You have subscribed to Streamly (a streaming service) for about ${Math.max(1, Math.round(d.tenure[i]))} months on the "${tier.label}" plan at $${tier.old}/month.${st.holds[i] ? ' You also pay for Rivio ($13.99).' : ' A rival, Rivio, costs $13.99.'}

Streamly just emailed you: from your next bill your plan goes to $${newP}/month.${framed ? ' The email says the money funds more new shows and live sports.' : ''} (For this study the new price was set at random, so react to this exact number.)

In 2-4 sentences, react in first person. Then say what you would most likely actually do in the next two months, how likely you are to cancel (0-100), and your main reason in a few words.`,
      schema,
    });
    if (k % 20 === 0) console.log('interview', k, cost());
    return res && { idx: i, src: w.src[i], name: p.name, city: p.city, state: p.state, plan: tier.label, oldPrice: tier.old, newPrice: +newP, hike: add, framed, ...res };
  });
  const ok = rows.filter(Boolean);
  // Say vs do: stated leave share by $ hike and by framing (used only as RELATIVE lifts in the engine).
  const leave = (x) => x.action === 'cancel' || x.action === 'switch_to_rivio';
  const byHike = hikes.map((h) => { const g = ok.filter((x) => x.hike === h); return { hike: h, n: g.length, statedLeave: g.filter(leave).length / Math.max(1, g.length) }; });
  const fr = [false, true].map((f) => { const g = ok.filter((x) => x.framed === f); return { framed: f, n: g.length, statedLeave: g.filter(leave).length / Math.max(1, g.length) }; });
  writeJSON('data/interviews/streaming.json', { rows: ok, byHike, framing: fr, model: 'claude-opus-5-5' });
  console.log('streaming interviews', ok.length, JSON.stringify(byHike), JSON.stringify(fr));
}

async function electionInterviews(N = 80) {
  const w = world(100000, { filter: election.filter });
  const r = simulate(election, w, { seed: 1, weeks: 1, keepCtx: true });
  const st = r.ctx.state;
  const rng = makeRng(78);
  const ids = [];
  const used = new Set();
  let guard = 0;
  while (ids.length < N && guard++ < 100000) { const i = rng.int(w.n); if (w.src[i] < texts.length && !used.has(i)) { used.add(i); ids.push(i); } }
  const schema = z.object({ reaction: z.string(), lean: z.enum(['Ortiz', 'Hale', 'undecided']), will_vote: z.number(), top_issue: z.string(), what_would_change_my_mind: z.string() });
  const rows = await pool(ids, 8, async (i, k) => {
    const p = texts[w.src[i]];
    const res = await askJSON({
      system: 'You are role-playing one American voter in a research interview about a fictional congressional race. Stay in character and be specific to your life. Do not assume you must pick a side.',
      user: `Who you are: ${p.persona}
Background: ${p.background}
You live in ${p.city}, ${p.state}; work: ${p.occupation}; age ${w.age[i]}.
The race for your open House seat (fictional "District 9"): Elena Ortiz (Blue party, former school-board chair; runs on schools, healthcare costs and the local economy) vs Mark Hale (Red party, county commissioner; runs on taxes, immigration and public safety). It is 12 weeks to election day and polls are tied.

In 2-3 sentences, say how you see this race. Then give your current lean, how likely you are to vote (0-100), your top issue, and what would change your mind.`,
      schema,
    });
    return res && { idx: i, src: w.src[i], name: p.name, city: p.city, state: p.state, engineState: st.s[i], ...res };
  });
  writeJSON('data/interviews/election.json', { rows: rows.filter(Boolean), model: 'claude-opus-5-5' });
  console.log('election interviews', rows.filter(Boolean).length);
}

if (what === 'playbooks' || what === 'all') { await rivioPlaybook(); await opponentPlaybook(); }
if (what === 'headlines' || what === 'all') await headlines();
if (what === 'interviews' || what === 'all') { await streamingInterviews(); await electionInterviews(); }
if (what === 'interviews-streaming') await streamingInterviews();
console.log('done:', cost());
