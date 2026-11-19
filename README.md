# The Imitation Game: a world simulation engine for decisions

**Team 10 · Converge 30×30 · Seda challenge**

> LLMs tell us **who** reacts and why. History tells us **how much**. Search tells us **what to do**.

## Current version: v8 (Nov 18, 2026)
Engine changes since the sections below were written (v5–v8): shared behaviour laws in the core (felt loss with a dead zone, slow reference adaptation, want-then-act), history replay, an emotion layer (unfair / surprise / coping / calm), and in v8 a backlash channel, a January calendar term and an upgraded decision layer. Latest measured results (`data/results/`):
- **Netflix leave-one-hike-out:** month-1 error 0.35 pts vs 0.42 for a naive guess (v7: 0.375); 4 of 6 real points inside the band. Still misses: Jan 2022 too low (0.47 vs 0.95), Jan 2025 too high (1.24 vs 0.70).
- **Self-checks:** 22 of 23. The fit now reproduces both 2022 and 2023. Fails: a viral backlash adds +64% to the hike's extra losses vs a calm one, above the 10–60% we set from real cases (Qwikster, boycott studies). We left it as measured rather than tune it to pass.
- **Decision layer:** 30 of 30 checks. Verdict: **pilot first** (low confidence) for +$3 with an ad-plan offer then 50% off: +$40M over 12 weeks, passes in 96% of futures; breaks if Rivio is a near-perfect substitute or harm is 1.5× the model's estimate. Harsh-world stress tests and a full-year rule now count toward confidence, and every verdict comes with a rollout plan.
- **Not blind:** the v8 calendar term and backlash sizes were chosen after seeing the v7 misses. Regression-adjusted ABC was tried and left off because it made blind error worse (0.44 vs 0.35).
- Persona cards are trimmed to the ~18K the cockpit can show (`scripts/slim_cards.mjs`); `data/persona_text.json` is no longer tracked (rebuild with `scripts/extract_personas.py`).

## The problem
Streamly (fictional, 10M US subscribers) wants to raise prices. Customers, a rival (Rivio) and the press will all react, and their reactions feed back into each other week by week. A spreadsheet elasticity gives one number. A chatbot gives an opinion. Neither shows the paths, or which futures go wrong.

## What it does
- **Simulates people, not averages.** 12,000 households built from real [NVIDIA Nemotron-Personas-USA](https://huggingface.co/datasets/nvidia/Nemotron-Personas-USA) records (CC BY 4.0), each with income, household, personality, habits and a social network.
- **A world that moves too.** Every week the environment steps forward before anyone acts: the economy (with a chance of a downturn), outside news that crowds out the story, press heat, viral social buzz (a self-exciting process), other streamers' price rises, and both catalogs. Outside shocks are the same in every plan's futures. The parts that react to people (buzz, press, Rivio's catalog) differ.
- **A mind loop per person, every week:** notice (attention) → remember (anger fades over time) → habit → reference price → loss-averse choice. Some people decide to cancel and put it off (procrastination).
- **Actors that think.** Rivio's moves come from a Claude-written playbook (54 situations). A game-theory referee flags moves a profit-maximizer wouldn't make. The press heats up with cancellations.
- **Many futures, not one.** 160 futures per plan, sampling what we don't know (press appetite, rival type, price sensitivity, starting budget stress, downturn risk, virality, ad revenue), so every answer is a range.
- **Search, breakpoints, signposts, stress tests.** 1,280 strategies on shared futures (all CPU cores). PRIM finds *where* the pick fails, and an early-warning signal says what to watch in month 1.
- **Interview anyone.** Click any dot to see their 12 weeks. Ask them why, live, through Claude in character.

## Does it work? A backtest on real price hikes
We fitted 7 behaviour parameters (rejection-ABC) on Netflix's **Jan 2022** and **Oct 2023** hikes only, then predicted **Jan 2025**.

| Extra churn from the Jan 2025 hike (pts) | Month 1 | Month 2 | Month 5 |
|---|---|---|---|
| v3, fitted before we had seen 2025 (P50, 80% band) | +0.95 (0.60–1.60) | +0.59 (0.27–1.03) | −0.02 (−0.14–0.09) |
| **v4, current** (moving world, twin-paired fit) | **+0.81 (0.64–1.05)** | **+0.52 (0.33–0.68)** | +0.01 (−0.01–0.02) |
| Real (Antenna) | +0.70 | +0.50 | +0.20 |

- **v3 is the honest first look:** total churn within ~8% of reality; the hike effect in months 1–2 within ~27%.
- **v4** gets month 1 within 16% and month 2 within 4%, and both bands contain the real value. v4 was built after 2025 was known. Nothing was tuned to 2025, but we did widen four parameter ranges because the fit piled up at their edges, so treat v4 as a re-check, not a blind test.
- **Still wrong:** month 5. The model thinks people come back faster than they do. The fit also can't match 2022 (+0.72 vs +0.95) and 2023 (+0.29 vs +0.20) at the same time.
- **Precision:** with keyed randomness, twin futures share every person's luck. The spread of a plan's effect across futures is 3× tighter than with independent runs (self-check, measured).

## Streamly results
See `data/results/streaming.json` and the cockpit. Headline: 160 futures per plan, year-1 revenue vs not raising prices, on the same futures.

| Plan | Beats doing nothing | Year-1 gain, median (80% range) | Subs lost by wk 12 |
|---|---|---|---|
| Do nothing | – | – | 833K (normal churn) |
| +$2 Standard | 100% | +$122M (+$97M to +$144M) | 900K |
| +$3 Standard | 100% | +$182M (+$149M to +$210M) | 908K |
| +$3 with a tentpole show in week 3 | 100% | +$174M (+$143M to +$200M) | 828K |
| +$3 with targeted 50%-off save offers | 100% | +$193M (+$163M to +$219M) | 849K |
| +$3 with an "offer the ad plan" cancel flow | 100% | +$193M (+$160M to +$218M) | 827K |
| **Engine pick:** +$3 Standard, Premium follows, ads $7.99, a stated reason, targeted save offers | **100%** | **+$236M (+$210M to +$257M)** | 869K |

- **Who it pushes out.** Twins let us compare the same household with and without the plan. Across 40 futures, the pick pushes out about **53K** subscribers, while about **892K** would have left anyway. The most exposed 10% of households carry **73%** of the push-out, so retention offers can be narrow.
- **What breaks it.** Stress tests change one thing about the world at a time. Word of mouth ×3 and ×6, a viral backlash, a recession, a slow news week and every streamer hiking all leave the verdict standing. Only one test flips it: if Rivio is a near-perfect substitute, every hike loses money.
- **The moving world matters less than the hidden parameters here.** Rank correlations between how the environment unfolded and the pick's gain are all small: catalog buzz +0.19, rival price rises +0.12. Price sensitivity and the rival's fit matter more.
- **Extrapolation.** The search only recommends hikes inside the tested range (+$3 or less). Bigger hikes score higher in the model, but no backtest checks hikes that large, so they're shown as *extrapolated*.

## Same engine, a different world: District 9
To show it isn't a Streamly calculator, a second scenario pack runs a fictional open House race (Elena Ortiz vs Mark Hale) with 13,000 Nemotron voters from 7 swing states. The opponent runs on a Claude playbook. The pack models ads that fade, door-knocking (+2.5 pts turnout, as in Green & Gerber), attacks and backlash, a debate, scandal risk, noisy polls and an election-day turnout draw.

| Plan (200 fresh futures) | Ortiz wins |
|---|---|
| Default playbook | 46% |
| Go negative | 48.5% |
| Ground game | 49.5% |
| Engine pick (healthcare, contrast, TV, canvass the base, debate) | 53.5% |

- It reproduces the "minimal effects" finding: campaign choices move the race by a point or two, and the environment moves it more. Across futures, the late enthusiasm gap has a rank correlation of +0.61 with Ortiz's margin, and national-mood drift has +0.18.
- **Signpost:** if the national mood at week 6 is below about +0.3 pts toward Blue, Ortiz is probably in a losing future. This catches 85% of losses, with 35% false alarms.
- **Stress tests:** the pick stays best when the mood swings fast, ads work twice as well, or turnout is low. A scandal hitting Ortiz drops every plan below 20%.

## Stress-testing the engine itself: two blind tests

**Netflix, leave one hike out** (`scripts/crossval.mjs`). Fit on two of the three real US hikes, predict the third blind.

| Held-out hike | Predicted month-1 extra churn (80% band) | Real | Inside band? |
|---|---|---|---|
| Jan 2022 | 0.51 pts (0.31–0.69) | 0.95 | no |
| Oct 2023 | 0.29 pts (0.22–0.36) | 0.20 | no |
| Jan 2025 | 0.83 pts (0.63–1.09) | 0.70 | yes (month 2: 0.52 vs 0.50, also inside) |

- Month-1 average error is 0.22 pts. A naive guess ("same as the average of the other two hikes") is off by 0.42 pts.
- The bands are too narrow: only 2 of 6 points land inside the 80% band.
- Pure simulation noise is ±0.06 pts. The 2022 and 2023 hikes still can't both be fit.

**Soda taxes, a world with nothing to do with streaming** (`packs/sodatax.js`, `scripts/sodatax_test.mjs`).
- The engine core is unchanged.
- Households (Nemotron personas from each city's state) choose each week where to buy: a city chain, a corner store, a store past the city line, an untaxed drink, or nothing.
- Store chains are actors that re-price every 4 weeks against live demand, so pass-through is an output of the model.
- Border stores advertise once city shoppers arrive.
- The environment includes news coverage of the tax, seasonal thirst and gas prices.
- Each city gets only public facts. Five shared behaviour parameters are fitted on three cities, then the fourth city is predicted blind.

| Held-out city | Sales change, predicted (real) | Border offset, predicted (real) | Pass-through, predicted (real) |
|---|---|---|---|
| Philadelphia 1.5¢ | −13% (−51%) ✗ | 21% (24%) ✓ | 69% (68%) ✓ |
| Seattle 1.75¢ | −60% (−22%) ✗ | 18% (0%) ✗ | 80% (59%) ✗ |
| Cook County 1¢ | −28% (−27%) ✓ | 5% (22%) ✗ | 101% (113%) ✗ |
| Oakland 1¢ | −13% (−14%) ✓ | 28% (46%) ✓ | 64% (49%) ✗ |

**Accuracy (average error vs a naive "average of the other cities" guess):**
- Sales change: 19.5 pts vs 15 pts. Worse than naive.
- Border offset: 14 pts vs 16 pts.
- Pass-through: 12 pts vs 27 pts.
- The model beats the naive guess on 7 of 12 numbers, and 5 of 12 real values fall inside the 80% band.

**Precision:**
- Seed noise is tiny: ±0.6 pts on sales and ±0.1 pts on pass-through.
- Bands are 12 pts wide for sales and 6 pts for pass-through, so they are overconfident.

**Main failure.** The model has one price sensitivity for every income. It therefore can't make poor Philadelphia drop most and rich Seattle least. It also draws households from the whole state, not the city.

**Behaviour checks** (`scripts/sodatax_checks.mjs`, none of them fitted): 10 of 11 pass.
- Bigger tax, bigger drop.
- Border shopping fades with distance from the line.
- Car owners cross more.
- Emergent price elasticity is −1.04 (published: −0.8 to −1.2).
- Summer sales are higher.
- News coverage spikes at launch, then fades.
- Knowledge that outside stores are cheaper spreads gradually.
- Twin futures share the same weather and gas prices.
- **Fail:** pass-through barely reacts to how open the border is.

**Consistency check: Streamly vs the Netflix backtest.**
- Same engine and same fit, so we checked whether Streamly agrees with the backtest. It does: a Netflix-2025-shaped hike applied to Streamly costs 1.1% of members, the same as the backtest.
- Streamly's "+$3 Standard" shows a smaller loss (0.55%) because it raises only the Standard plan (48% of members). Netflix 2025 raised every plan.

**Known weakness: the model barely cares how big the hike is.** Extra members lost:

| Hike | Extra members lost |
|---|---|
| Standard only, +8% | 0.44% |
| Standard only, +23% | 0.55% |
| Standard only, +31% | 0.59% |
| Every plan, +16% | 1.08% |
| Every plan, +60% | 1.74% |

- Netflix's 2011 hike (about +60%) lost about 3.3%. So we likely underestimate large hikes by about 2×.
- The real hikes we fit on are all +10–20%. They tell us *who* gets hit matters, but not how much the *size* matters.
- Effects also fade too fast. In month 5 we show about 0.01–0.05 pts against a real 0.20, so total losses are about 20–30% low.
- This is why the engine pick is capped at +$3. Read Streamly's member-loss numbers as a floor, not a midpoint.

Sources: Roberto et al., JAMA 2019; Petimar et al. 2022; Powell & Leider 2020/2021; Powell et al., Ann Intern Med 2020; Léger & Powell, Health Econ 2021.

## How it's built
- `engine/`: scenario-agnostic core in pure JS (runs in Node and in a browser Web Worker). It covers:
  - keyed randomness (every draw is a hash of seed, person, week and purpose, so twin futures share luck);
  - population and raking, network and mind loop;
  - the **environment layer** (`environment.js`): a library of process shapes that packs configure as data (drift with jumps, regime switching, self-exciting buzz, step-ups, custom);
  - the weekly loop, futures, search + PRIM, ABC, and the **decision layer** (`decision.js`).
- `packs/`: `streaming.js`, `election.js`. A pack defines states, levers, environment processes, events, actors, metrics and uncertainties. The Streamly pack also defines how its results connect to the decision layer.
- `scripts/verify.mjs` and `scripts/verify_decision.mjs` (`npm test`): engine and decision checks. These cover determinism, conservation, "no hike means no price effect", higher prices never keeping more people, twins sharing the outside world and each person's luck, environment bounds and directions, hand-calculated decision cases, and whether the saved recommendation can be reproduced.
- `scripts/`: data extraction (Python/pyarrow), Claude precompute (playbooks, headlines, 240 persona interviews, ≈$3), `calibrate.mjs` (parallel twin-paired ABC), `precompute.mjs` (parallel search, attribution, stress tests; `QUICK=1` for a smoke run), and `decide.mjs` (rule-based short list, 1,000 fresh confirmation futures, stress tests, retention twins and failure patterns).
- `app/`: the cockpit (vanilla JS, Canvas 2D, SVG), including the executive decision view in `decision.js`. `server.mjs` serves it, plus one live `/api/interview` endpoint.
- Model: Claude Opus 5.5 with structured outputs. Every LLM output is cached with a rule-based fallback, so reruns are free and the demo never waits on an API.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the decisions and trade-offs, written before the code.

## Run it
```bash
npm install
```
```bash
npm run dev
```
Then open http://localhost:5174 for The Imitation Game (the main app, `web/`). The full engine view (rival moves, segments, assumptions, decision brief) is at http://localhost:5174/app/index.html. For live persona interviews in the engine view, run `npm run serve` instead and open http://localhost:5173. To check the project, run `npm test`. To rebuild everything, run `npm run calibrate`, `npm run precompute`, then `npm run decide`. Decision limits live in `data/decision_config.json`. Put `ANTHROPIC_API_KEY=...` in `.env` for live interviews; everything else works without it.

## Day to day, and what it needs to go live
- **Use:** a pricing or campaign team sets levers, presses Simulate (≈3 s, in the browser), reads the range, the breakpoints and the signpost, and interviews the people who left.
- **To go live:** swap Nemotron for the company's own customer base (same fields), refit the 7 parameters on its own past price changes, and track the signpost (month-1 churn) after launch to confirm or kill the plan early.
