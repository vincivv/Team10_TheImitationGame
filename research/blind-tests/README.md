# Blind tests: price rises the engine never saw

**Question:** the engine was tuned only on Netflix's 2022 and 2023 price rises. How well does it predict other companies' price rises?

**Method**
- Each test uses only facts known on announcement day: old and new prices, plan mix, normal monthly churn, rival prices, the stated reason for the rise, and any earlier rise.
- Nothing about what happened afterwards goes in.
- Each run is a pair of twins: the same people with the same luck, once with the price rise and once without. The prediction is the extra churn, i.e. the rise run minus the no-rise run.
- 300 settings of the 9 behaviour dials, 20,000 simulated people each.
- Two sets of dials:
  - **B, Netflix-trained:** the 300 dial settings fitted on Netflix 2022 and 2023 (`data/calibration.json`). This is the headline result.
  - **A, no history:** dials drawn at random from the wide starting range, i.e. what we'd know with no past price rises at all.

## Result: total extra churn, engine vs real (set B)

"Pts" are percentage points of monthly churn, added up over the months where real data exists.

| # | Company and rise | Engine (P10–P90) | Real | Engine ÷ real |
|---|---|---|---|---|
| 1 | Peacock, Jul 2025 (+$3 on both plans) | 4.26 pts (2.58–7.27) | 4.0 | **1.06×** |
| 2 | Netflix, Jan 2025 | 1.81 (1.29–2.52) | 1.4 | **1.29×** |
| 3 | Peloton, Jun 2022 ($39 → $44) | 10.26 (1.03–28.78) | 2.79 | 3.7× too high |
| 4 | T-Mobile, Jun 2024 (older plans +$2–5 a line) | 1.67 (0.34–8.16) | 0.24 | ~7× too high |
| 5 | Apple TV+, Oct 2023 ($6.99 → $9.99) | 0.99 (0.48–1.75) | 14.79 | 15× **too low** (real is outside the band) |
| 6 | AT&T, 2022 (legacy plans +$6) | 17.27 (3.92–35.55) | 0.36 | 48× too high (real is outside the band) |

For comparison, set A (no history) gives: Netflix 3.8×, Peacock 2.9×, Peloton 4.05×, Apple 0.18×, T-Mobile 17×, AT&T 55×. So training on Netflix helps a lot within streaming.

### Monthly churn, real vs engine (%)

| Company | Periods | Real | Engine |
|---|---|---|---|
| Peacock | May → Dec 2025 (monthly) | 6, 6, 7, 8, 8 | 6, 6, 6, 8.78, 7.50, 6.90, 6.75, 6.60 |
| Netflix | Dec 2024 → Jul 2025 (monthly) | 1.8, 2.5, 2.3, –, –, 2.0 | 1.8, 2.99, 2.22, 2.06, 2.00, 1.97, 1.94, 1.93 |
| Peloton | Q1 → Q4 2022 | 0.75, 1.23, 1.20 | 0.75, 2.23, 2.60, 1.42 |
| T-Mobile | Q1 → Q4 2024 | 0.86, 0.80, 0.86, 0.92 | 0.86, 1.07, 1.05, 1.01 |
| Apple TV+ | Q3 2023 → Q2 2024 | 6.04, 10.21, –, 6.8 | 6.04, 6.34, 6.13, 6.07 |
| AT&T | Q1 → Q4 2022 | 0.79, 0.75, 0.84, 0.86 | 0.79, 2.74, 4.41, 2.75 |

A "–" means no published number. We never fill gaps by interpolating between points.

## What it means

- **Good inside mainstream streaming.** Peacock and Netflix come within 6% and 29% of the real number.
- **Too high where switching is hard.** Peloton (a $1,500 bike) and phone carriers (device payments, family lines) lose far fewer people than the engine expects, because the model has no switching cost.
- **Too low where people barely care.** After the rise, Apple TV+ was still about $4 cheaper than its rivals, so the engine saw little reason to leave. Real churn still jumped from 6% to 10%. Many members got it free or bundled and hardly used it.
- **Fix:** give the engine a switching-cost input and a small amount of local data per industry.

## Assumptions and data notes

- **Assumed inputs:**
  - Peacock: 70% of members on the ad plan.
  - Peloton: rival fit 0.6.
  - AT&T: 40% of lines on the affected plans.
  - T-Mobile: 30% of lines on the affected plans.
  - Apple TV+: rival average $13.89.
- **Telecom baseline:** quarterly churn is compared with the same quarter a year earlier, to remove seasonal swings.
- **Apple TV+ data:** churn comes from Parrot Analytics, a different firm from Antenna, and includes free trials ending, so the real effect of the rise may be smaller than it looks.
- **Peloton:** April–June 2022 excludes a one-off Canada effect of about 0.18 pts.
- **Rejected:**
  - Disney+ 2025: the rise landed at the same time as the Kimmel boycott, so the two can't be separated.
  - Disney+ 2023: only subscriber counts are published.
  - Max and Paramount+: no churn numbers around their rises.
  - Verizon: its reports mix customer groups.

**Real data sources:**
- Peacock: Antenna.
- Netflix: Antenna targets already in the repo.
- Peloton: shareholder letters for fiscal 2022.
- AT&T and T-Mobile: quarterly earnings, 2022 and 2024.
- Apple TV+: Parrot Analytics via [MediaPost](https://www.mediapost.com/publications/article/403090/apple-tv-recovers-from-price-hike-linked-churn-n.html).

## Files

| File | What it runs | Output |
|---|---|---|
| `blind_other.mjs` | First test: Peacock + Peloton, monthly | `results.json` |
| `blind_weekly.mjs` | Same two, week by week | `results_weekly.json` |
| `blind_all.mjs` | Netflix 2025, Peacock, Peloton, AT&T (28 weeks) | `results_all.json` |
| `blind_more.mjs` | Apple TV+ 2023, T-Mobile 2024 (36 weeks) | `results_more.json` |

Run a script from anywhere with `node research/blind-tests/blind_all.mjs [people=20000] [draws=300]`. It uses all cores but one and takes a few minutes.

Results were produced with the engine at commit `bd050a6`. The engine and streaming pack files are identical on `main`; only `engine/decision.js` changed since.
