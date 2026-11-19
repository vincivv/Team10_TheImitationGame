# The Imitation Game: architecture evaluation (written before any code)

**Goal:** one simulation engine that runs any "what happens if we decide X" question as paths over time. It ships with two scenario packs: Streamly's price hike (the brief) and a candidate running for a seat (to prove it generalizes).

**Thesis:** LLMs say who reacts and why. History says how much. Search says what to do.

## 1. Decisions and why

| Question | Options weighed | Choice | Why |
|---|---|---|---|
| Who carries the numbers? | (a) an LLM per person, (b) a pure statistical model, (c) a rule-based "mind loop" per household, plus a few LLM actors | **(c)** | (a) costs 120M calls per run and gives too little variance (twins correlate r≈0.2 with real people). (b) has no paths or interactions. (c) runs in ms, can be backtested and conserves numbers. |
| Where does it run? | Python server, Node server, browser | **One pure-JS engine that runs in both Node and a browser Web Worker** | Node does the heavy offline work: calibration, 500 futures, strategy search. The browser reruns any what-if live, with no backend. That suits Enter (a web-app builder) and survives a flaky demo network. |
| How does it generalize? | Hard-code Streamly; let an LLM write code per scenario; core + small packs | **Core + scenario packs** | Talha said writing code per scenario is token-expensive. The core owns the mind, the time loop, networks, actors, Monte Carlo, search and PRIM. A pack is a small file: options, drivers, events, actors, levers, metrics, calibration targets. Two very different packs on one core is the proof. |
| Where do LLMs run? | Live on every step; offline precompute; both | **Offline precompute into JSON, plus one live endpoint ("interview this person")** | Reruns cost $0 and take seconds. The demo never waits on an API. Each LLM output is cached with a deterministic fallback. |
| Rival behavior? | Fixed script; free-form LLM; LLM picking from a menu, checked by a game-theory referee | **LLM playbook (menu) + best-response referee + rule fallback** | LLM pricing agents drift toward collusion (Fish et al.). A fixed menu keeps moves checkable, and the referee shows when the LLM departs from what a profit-maximizer would do. |
| How do we know it's right? | Trust the LLM; match surveys; backtest on real behavior | **Rejection-ABC fit on Netflix Jan 2022 + Oct 2023, then a blind prediction of Jan 2025** | No vendor backtests on revealed behavior. The blind number is the headline. |
| Charts and dots | WebGL (regl), Canvas 2D, a chart library | **Canvas 2D for the 10K dots, hand-rolled SVG charts, no framework** | Zero dependency risk inside Enter. 10K dots at 60 fps is fine on Canvas 2D. |

## 2. The engine (core, scenario-agnostic)

```
population  →  weekly loop ─────────────────────────────────────────────→ metrics
(Nemotron     for each week:
 households,    1. events fire (pack timeline + actor moves)
 traits,        2. game master turns moves into numbers (press heat, promo strength)
 weights,       3. each person: attention gate → memory/anger → habit → utilities
 network)          → choice (softmax + tremble) → state change
                4. social contagion from neighbours who switched
                5. actors observe aggregates and pick the next move (every 2 weeks)
```

- **Person = state + traits.** Universal traits: Big Five (age-adjusted), loss aversion λ≈1.96, attention threshold, habit rate, fairness sensitivity, social susceptibility, noise. Domain traits come from a small Bayesian chain over Nemotron fields (age, education, occupation, marital status, state → income, household size → price sensitivity, ...).
- **Mind loop (shared by every pack):**
  - attention gate on salience;
  - ACT-R fading memory, A = ln Σ t^-0.5;
  - habit H ← H + 0.27·(stayed − H);
  - reference point that adapts at ρ per month;
  - loss-averse utility;
  - choice P = (1−ε)·softmax(V/τ) + ε/K.
- **Network:** homophily small-world graph, about 10 neighbours each. Contagion adds hazard per neighbour who switched, capped.
- **Uncertainty:** Latin-hypercube futures over the uncertain inputs (ABC posterior, rival persona, press sensitivity, shocks). Output is P10/P50/P90 fans plus named branches.
- **Decision layer:**
  - strategy grid search with common random numbers, so every strategy faces the same futures;
  - PRIM finds the region of futures where the chosen plan fails ("breakpoints");
  - signposts say which early indicator to watch.
- **Seeded:** the same seed always gives the same result (sfc32 PRNG).

## 3. Packs

**Streamly (subscription):**
- Options: keep plan / downgrade / switch to Rivio / cancel. Cancelled people can resubscribe.
- Events: hike email in week 0; each household's first higher bill in week 1–4, spread by billing date; second bill; Rivio moves; press heat; content drops.
- Levers: price per tier, reason framing, grandfathering long-tenure users, ad-tier price, a targeted retention credit, a content drop.
- Metrics: subscribers, gross churn %, revenue, Rivio share, sentiment.
- Calibration: Antenna monthly churn curves.

**Election (opinion and turnout):**
- Options: support A / support B / undecided, plus a turnout propensity.
- Events: ad flights, debate, endorsement, opposition research, GOTV.
- Actors: opponent campaign (LLM playbook) and media (game master).
- Levers: message focus, positive vs attack, ad budget split, canvassing targets, debate stance.
- Calibration: published field-experiment effect sizes. Persuasion in general elections is ≈0 (Kalla & Broockman 2018). Canvassing turnout lift is ≈+2–3 pts (Green & Gerber). Debate effects are small. Final-poll error is ≈3–4 pts.
- No real-race backtest yet; the UI labels it "calibrated to effect sizes, not backtested".

## 4. Data and LLM budget

- **Personas:** NVIDIA Nemotron-Personas-USA (CC BY 4.0, 1M US adults, Census-grounded). We read about 50K rows of the short columns.
  - Nemotron has no income, household size, streaming habits or party. We derive those with labelled assumptions: sourced / calibrated / guessed.
  - The population is reweighted (raking) to the target customer or voter profile.
- **LLM (Claude Opus 5.5):** about 1–1.5M tokens per scenario setup, about $10.
  - rival and opponent playbooks: about 100 state buckets each;
  - about 300 persona interviews with randomized-price framing;
  - headlines.
  - Reruns and strategy search cost 0 tokens.

## 5. Files

```
engine/   rng, population, network, mind, core, actors, futures, search, prim, abc   (pure JS)
packs/    streaming.js, election.js                                                 (one file each)
scripts/  fetch_personas.py, build_population.mjs, llm_*.mjs, calibrate.mjs, precompute.mjs
data/     personas.json, playbooks/, interviews/, results/                          (generated)
app/      index.html, main.js, worker.js, charts.js, style.css                     (cockpit)
server.mjs  static server + POST /api/interview (the only live LLM call)
```

## 6. Risks

| Risk | Plan |
|---|---|
| Enter can't host a Web Worker or a Node function | The app is static files plus one optional function. If Enter can't host it, use Enter for the UI shell and host the engine page on any static host. Test this early. |
| The blind backtest misses | Show it anyway, with the error. Honesty scores better than a hidden miss. |
| 2022/2023/2025 used different plan mixes (no ad tier in 2022) | Plan mix is an input per period, labelled "guessed". The downgrade option is what explains a smaller 2025 spike despite a bigger hike. |
| LLM training data knows about Netflix | Interviews rename the brand. LLM outputs never set the backtest numbers. |

## 7. v2: an environment that moves (written before the v2 code)

**Problem.** In v1 the actors moved every week, but most of the world around them didn't. The economy, how hungry the press was and the national mood were set once per future and then held still. Talha's definition of a simulation is environment + actors over time, and he said environments are the hard part.

**Decision.** The environment becomes a first-class layer in the core, stepped every week before the actors move.

| Question | Options weighed | Choice | Why |
|---|---|---|---|
| How is an environment described? | Hand code per pack; an LLM writes code per scenario; a small library of process types that packs configure | **Process library in `engine/environment.js`** | Most environments are a handful of known shapes. A pack lists its processes as data, so a new scenario costs a config, not new engine code. This answers Talha's "writing code per scenario is token-expensive". |
| Which shapes? | | **Mean-reverting drift with jumps (AR(1)+jumps), regime switching (Markov), self-exciting buzz (Hawkes), event calendars** | AR(1) is the standard for indices like confidence. Markov regimes capture "normal vs downturn". Hawkes processes are the standard model of viral attention (Crane & Sornette 2008): each burst raises the chance of the next. |
| Exogenous vs endogenous | | **Both.** Each process has outside shocks plus a `drive` term fed by what actors did last week | Cancellations feed social buzz and press heat. Rival moves feed rival catalog strength. Campaign pushes feed issue salience (agenda-setting, McCombs & Shaw 1972). |
| Randomness | One running stream (v1); keyed draws | **Keyed draws: every random number is a hash of (seed, person, week, purpose)** | Twin futures (with the plan vs. without) get identical luck, so the gap between them is the plan's effect, not noise. It also lets us say exactly who was pushed out by the hike. |

**Streamly environment:** economy stress (regime + drift), outside news that crowds out coverage, press heat, social buzz (Hawkes), the industry's price level (other streamers hike too), Streamly's and Rivio's catalog strength (random hits plus releases).

**District 9 environment:** national mood (random walk), five issue saliences (agenda-setting), each side's enthusiasm, media heat and news crowding, and a persistent polling house effect.

**Also in v2:**
- an "offer the ad plan" option in the cancel flow;
- ad revenue on the ad tier;
- a verification suite;
- stress tests that change word of mouth, virality and the economy;
- a "pushed out by the hike" analysis that uses the twin futures.

**Decision layer.** `engine/decision.js` is scenario-agnostic and runs in Node and the browser. `scripts/decide.mjs` builds a rule-based short list from the search and confirms it on 1,000 reserved futures with no-change twins. The rule picks the highest average net gain among plans that clear the revenue, churn, pass-rate and worst-10% limits in `data/decision_config.json`. Challenger rules, resampling, sensitivity checks and held-out backtests produce a confidence grade, which turns the result into roll out, stage it or hold. Shares of futures are simulation results, not real-world probabilities.

**Honesty note.** v2 changes the model after we had already seen the 2025 numbers, so the 2025 result is no longer a strict first look. We don't tune anything to 2025, and we record each version's 2025 result in the calibration history.
