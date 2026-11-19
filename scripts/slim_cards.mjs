// Keep only the persona cards the cockpit can open (the first 10,000 dots of each scenario, same worlds as
// app/worker.js), so the project fits a 64 MiB hosting limit. Other slots become null; the drawer then says
// "Persona card not found". Full cards can be rebuilt with scripts/extract_cards.py from data/persona_text.json.
import fs from 'node:fs';
import { personas } from './lib.mjs';
import { buildWorld } from '../engine/population.js';
import { election } from '../packs/election.js';

const P = personas();
const need = new Set();
for (const w of [buildWorld(P, { n: 12000, seed: 1 }), buildWorld(P, { n: 100000, seed: 1, filter: election.filter })]) for (const s of w.src.slice(0, 10000)) need.add(s);
let kept = 0, bytes = 0;
for (const f of fs.readdirSync('data/cards').filter((x) => /^c\d+\.json$/.test(x))) {
  const k = +f.slice(1, -5), chunk = JSON.parse(fs.readFileSync(`data/cards/${f}`));
  const slim = chunk.map((c, j) => (need.has(k * 1000 + j) ? (kept++, c) : null));
  const txt = JSON.stringify(slim); bytes += txt.length; fs.writeFileSync(`data/cards/${f}`, txt);
}
console.log(`kept ${kept} cards the cockpit can show (${need.size} needed), ${(bytes / 1e6).toFixed(1)} MB`);
