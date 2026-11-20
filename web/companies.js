// The companies you can imitate. All fictional. Streamly is the fitted case; the gym reuses the same
// behaviour laws with its own prices; the soda case is the engine's blind test on four real city soda taxes.
export const COMPANIES = [
  {
    id: 'streamly', kind: 'sim', pack: 'streaming', name: 'Streamly', what: 'Video streaming',
    logo: 'netflix', logoOf: 'Netflix',
    size: '10M subscribers', question: 'Raise Standard from $12.99?', proof: 'Backtested on 3 real Netflix hikes',
    rival: 'Rivio', price: { key: 'stdNew', from: 12.99, values: [12.99, 13.99, 14.99, 15.99, 16.99, 17.99, 18.99, 19.99] },
    reasons: [['none', 'No reason'], ['costs', 'Rising costs'], ['reason', 'Better shows']],
    offers: [['none', 'No offer'], ['downgrade', 'Offer the ad plan'], ['targeted', '50% off a month'], ['ladder', 'Ad plan, then 50% off']],
    states: ['With ads', 'Standard', 'Premium', 'Cancelled', 'Left for Rivio'],
    unit: 'subscribers',
  },
  {
    id: 'gym', kind: 'sim', pack: 'gym', name: 'Ironhaus Gym', what: 'Gym membership',
    logo: 'peloton', logoOf: 'Peloton',
    size: '2M members', question: 'Raise Standard from $39.99?', proof: 'Same laws, not separately backtested',
    rival: 'FitBox', price: { key: 'gymStd', from: 39.99, values: [39.99, 41.99, 43.99, 45.99, 47.99, 49.99] },
    reasons: [['none', 'No reason'], ['costs', 'Rising costs'], ['reason', 'New equipment']],
    offers: null,
    states: ['Off-peak', 'Standard', 'Premium', 'Cancelled', 'Left for FitBox'],
    unit: 'members',
  },
  {
    id: 'd9', kind: 'election', pack: 'election', name: 'District 9', what: 'Election campaign',
    logo: 'cnn', logoNote: 'Election night, CNN-style', wide: true,
    size: '13,000 voters', question: 'Can Elena Ortiz win?', proof: 'Field-experiment effect sizes',
    rival: 'Mark Hale', unit: 'voters',
    states: ['Ortiz · likely', 'Ortiz · unlikely', 'Undecided', 'Hale · unlikely', 'Hale · likely'],
  },
  {
    id: 'peacock', kind: 'sim', blind: 'peacock', pack: 'peacock', name: 'Peacock', what: 'Blind test · real price rise, Jul 2025',
    logo: 'peacock', logoNote: 'Peacock',
    size: 'Blind test · 41M subscribers', rival: 'other streamers', priceLabel: 'Premium', real: 10.99,
    price: { key: 'blindPrice', from: 7.99, values: [7.99, 8.99, 9.99, 10.99, 11.99, 12.99] }, reasons: [['none', 'No reason'], ['costs', 'Rising costs'], ['reason', 'Better shows']], offers: [['none', 'No offer'], ['downgrade', 'Offer the ad plan'], ['targeted', '50% off a month'], ['ladder', 'Ad plan, then 50% off']],
    states: ['Premium (ads)', 'Premium Plus', '—', 'Cancelled', 'Left for a rival'], unit: 'subscribers',
  },
  {
    id: 'disney', kind: 'sim', blind: 'disney', pack: 'disney', name: 'Disney+', what: 'Blind test · real price rise, Oct 2024',
    logo: 'disneyplus', logoNote: 'Disney+', wide: true,
    size: 'Blind test · 54M subscribers', rival: 'other streamers', priceLabel: 'Basic', real: 9.99,
    price: { key: 'blindPrice', from: 7.99, values: [7.99, 8.99, 9.99, 10.99, 11.99] }, reasons: [['none', 'No reason'], ['costs', 'Rising costs'], ['reason', 'Better shows']], offers: [['none', 'No offer'], ['downgrade', 'Offer the ad plan'], ['targeted', '50% off a month'], ['ladder', 'Ad plan, then 50% off']],
    states: ['Basic (ads)', 'Premium', '—', 'Cancelled', 'Left for a rival'], unit: 'subscribers',
  },
  {
    id: 'soda', kind: 'proof', name: 'Sparkle Soda', what: 'Soft drinks',
    logo: 'cocacola', logoOf: 'Coca-Cola', wide: true,
    size: '4 real cities', question: 'What does a city soda tax do to sales?', proof: 'Blind-tested on 4 real soda taxes',
  },
];

// Gym market in the streaming engine's format (tiers ads/std/prem → off-peak/standard/premium).
export function gymMarket(levers) {
  const std = levers.gymStd ?? 39.99, d = std - 39.99;
  return {
    name: 'Ironhaus Gym (fictional, US)',
    tiers: [
      { key: 'ads', label: 'Off-peak', old: 24.99, new: 24.99 + Math.round(d * 0.5), ads: 0, q: 0.75, open: 1 },
      { key: 'std', label: 'Standard', old: 39.99, new: std, ads: 0, q: 1.0, open: 1 },
      { key: 'prem', label: 'Premium', old: 59.99, new: d > 0 ? Math.round(59.99 + d * 1.4) - 0.01 : 59.99, ads: 0, q: 1.25, open: 1 },
    ],
    mix: [0.25, 0.55, 0.2],
    baselineMonthly: 0.035,
    reason: levers.framing === 'costs' ? 'costs' : levers.framing === 'reason' ? 'content' : 'none',
    rival: { name: 'FitBox', price: 34.99, fit: 0.95, hold: 0.3, active: true, moves: true },
    scale: 2_000_000,
  };
}
