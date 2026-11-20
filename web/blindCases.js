// Blind tests: real price rises the engine never trained on (it was tuned only on Netflix Jan 2022 + Oct 2023).
// Each case holds only day-0 facts (prices, plans, normal churn, rival prices) plus the real churn, used ONLY to score.
// Real churn: Antenna (monthly, % of subscribers who cancel). Peacock from Antenna via Yahoo/The Ankler (Oct 30 2025);
// Netflix and Disney+ from Antenna's "State of Subscriptions 2025" chart and stated figures.
import { simulate } from '../engine/core.js';
import { streaming, NETFLIX_MARKETS } from '../packs/streaming.js';

const peacock2024 = {
  name: 'Peacock, Jul 2024 (history)', baselineMonthly: 0.06, month: 7, billDelay: 4, historyOnly: true, reason: 'content', scale: 1,
  tiers: [{ key: 'ads', label: 'Premium', old: 5.99, new: 7.99, ads: 1, q: 0.75, open: 1 }, { key: 'prem', label: 'Premium Plus', old: 11.99, new: 13.99, ads: 0, q: 1.0, open: 1 }],
  mix: [0.75, 0.25], rival: { name: 'other services', price: 15.79, fit: 1.0, hold: 0.45, active: true, moves: false },
};
const disney2023 = {
  name: 'Disney+, Oct 2023 (history)', baselineMonthly: 0.035, month: 8, billDelay: 9, historyOnly: true, reason: 'content', scale: 1,
  tiers: [{ key: 'ads', label: 'Basic', old: 7.99, new: 7.99, ads: 1, q: 0.75, open: 1 }, { key: 'prem', label: 'Premium', old: 10.99, new: 13.99, ads: 0, q: 1.0, open: 1 }],
  mix: [0.3, 0.7], rival: { name: 'other services', price: 14.69, fit: 1.0, hold: 0.45, active: true, moves: false },
};

export const BLIND = [
  {
    id: 'peacock', name: 'Peacock', when: 'July 2025', tag: 'Never seen', color: '#ff4d00',
    facts: [['Price', 'Premium $7.99 → $10.99 · Premium Plus $13.99 → $16.99'], ['Announced', 'Jul 17 · existing members pay more from Aug 22'], ['Subscribers', '41 million · 6% cancel in a normal month'], ['Rivals', 'average ad-free price $16.59']],
    market: {
      name: 'Peacock US, Jul 2025', baselineMonthly: 0.06, month: 7, billDelay: 5, reason: 'content', scale: 41_000_000,
      tiers: [{ key: 'ads', label: 'Premium', old: 7.99, new: 10.99, ads: 1, q: 0.75, open: 1 }, { key: 'prem', label: 'Premium Plus', old: 13.99, new: 16.99, ads: 0, q: 1.0, open: 1 }],
      mix: [0.75, 0.25], rival: { name: 'other services', price: 16.59, fit: 1.0, hold: 0.45, active: true, moves: false },
      history: { env: { industry: 1.3 }, past: [{ scenario: { market: peacock2024 }, gapWeeks: 52 }] },
    },
    base: 6.0, pre: [['May', 6.0], ['Jun', 6.0]],
    cal: [['Jul', 0, 14, 7.0], ['Aug', 14, 45, 8.0], ['Sep', 45, 75, 8.0]],
    source: 'Antenna via Yahoo / The Ankler, Oct 30 2025',
  },
  {
    id: 'disney', name: 'Disney+', when: 'October 2024', tag: 'Never seen', color: '#4ea3ff',
    facts: [['Price', 'Basic $7.99 → $9.99 · Premium $13.99 → $15.99'], ['Announced', 'Aug 6 · existing members pay more from Oct 17'], ['Subscribers', '54 million · 3.4% cancel in a normal month'], ['Rivals', 'average ad-free price $15.49']],
    market: {
      name: 'Disney+ US, Oct 2024', baselineMonthly: 0.0343, month: 8, billDelay: 10, reason: 'content', scale: 54_000_000,
      tiers: [{ key: 'ads', label: 'Basic', old: 7.99, new: 9.99, ads: 1, q: 0.75, open: 1 }, { key: 'prem', label: 'Premium', old: 13.99, new: 15.99, ads: 0, q: 1.0, open: 1 }],
      mix: [0.4, 0.6], rival: { name: 'other services', price: 15.49, fit: 1.0, hold: 0.45, active: true, moves: false },
      history: { env: { industry: 1.4 }, past: [{ scenario: { market: disney2023 }, gapWeeks: 52 }] },
    },
    base: 3.43, pre: [['Jun', 3.2], ['Jul', 3.5]],
    cal: [['Aug', 0, 25, 3.6], ['Sep', 25, 55, 3.9], ['Oct', 55, 86, 3.9], ['Nov', 86, 116, 4.7], ['Dec', 116, 147, 4.3], ['Jan', 147, 178, 4.2], ['Feb', 178, 206, 3.7]],
    source: 'Antenna, State of Subscriptions 2025 (chart, checked against stated figures)',
  },
  // Netflix Jan 2025 (a year the engine was not fitted on) is kept for the record but not shown as a blind test:
  // Netflix is the training data, so it is not an unseen company.
  {
    id: 'netflix', hidden: true, name: 'Netflix', when: 'January 2025', tag: 'Held-out year', color: '#c9d0d2',
    facts: [['Price', 'Ads $6.99 → $7.99 · Standard $15.49 → $17.99 · Premium $22.99 → $24.99'], ['Announced', 'Jan 21 · new price at the next bill'], ['Subscribers', 'about 90 million US · 1.8% cancel in a normal month'], ['Rivals', 'average ad-free price $15.79']],
    market: NETFLIX_MARKETS.jan2025, janBump: true,
    base: 1.8, pre: [['Nov', 1.8], ['Dec', 1.8]],
    cal: [['Jan', 0, 11, 2.5], ['Feb', 11, 39, 2.3], ['Mar', 39, 70, 2.2], ['Apr', 70, 100, 2.0], ['May', 100, 131, 2.0]],
    source: 'Antenna ("A whole new Netflix"; State of Subscriptions 2025)',
  },
];

const noHike = (m) => ({ ...m, tiers: m.tiers.map((t) => ({ ...t, new: t.old })) });
// Extra churn by calendar month: (cancels with the rise − cancels in the no-rise twin) / subscribers at the month's start.
export function blindTwin(world, c, params, seed) {
  const weeks = Math.ceil(c.cal[c.cal.length - 1][2] / 7) + 1;
  const a = simulate(streaming, world, { market: c.market, params, seed, weeks }).series;
  const b = simulate(streaming, world, { market: noHike(c.market), params, seed, weeks }).series;
  return c.cal.map(([, d0, d1], i) => {
    let extra = 0;
    for (let t = 0; t < weeks; t++) { const s = t * 7, e = s + 7, ov = Math.max(0, Math.min(e, d1) - Math.max(s, d0)) / 7; extra += ov * (a[t].cancels - b[t].cancels); }
    const sw = Math.max(0, Math.floor(d0 / 7) - 1);
    const subs = d0 === 0 ? b[0].subs + b[0].cancels : b[sw].subs;
    return (extra / subs) * 100 + (i === 0 && c.janBump ? (params.janBump || 0) * 100 : 0);
  });
}
