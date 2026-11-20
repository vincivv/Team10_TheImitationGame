// Offline check of what the site's blind-test screen will show (same code path as the browser worker).
import { world, readJSON, writeJSON } from './lib.mjs';
import { streaming } from '../packs/streaming.js';
import { BLIND, blindTwin } from '../web/blindCases.js';
const cal = readJSON('data/calibration.json'); Object.assign(streaming.defaultParams, cal.mean); streaming.playbook = readJSON('data/playbooks/rivio.json');
const K = +(process.argv[2] || 40), w = world(12000);
const q = (v, p) => { const s = [...v].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const out = {};
for (const c of BLIND) {
  const t0 = Date.now(), runs = [];
  for (let k = 0; k < K; k++) runs.push(blindTwin(w, c, { ...streaming.defaultParams, ...cal.posterior[Math.floor(k * cal.posterior.length / K)] }, 7000 + k));
  const ms = Date.now() - t0;
  const rows = c.cal.map(([m, , , real], i) => { const v = runs.map((r) => r[i]); const p50 = c.base + q(v, 0.5); return `${m} ours ${p50.toFixed(2)} [${(c.base + q(v, 0.1)).toFixed(2)}–${(c.base + q(v, 0.9)).toFixed(2)}] real ${real}${Math.abs(p50 - real) <= 0.5 ? ' ✓' : ''}`; });
  out[c.id] = { k: K, months: c.cal.map(([m, , , real], i) => { const v = runs.map((r) => r[i]); return { month: m, p10: c.base + q(v, 0.1), p50: c.base + q(v, 0.5), p90: c.base + q(v, 0.9), real }; }) };
  console.log(`${c.name} ${c.when} (${ms} ms for ${K}×2 sims)\n  ` + rows.join('\n  '));
}
writeJSON('data/results/blind_web.json', { created: new Date().toISOString(), note: 'Fallback for the site blind-test screen; same code path as the browser worker', cases: out });
