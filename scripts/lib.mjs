import fs from 'node:fs';
import { buildWorld } from '../engine/population.js';
export const personas = () => JSON.parse(fs.readFileSync(new URL('../data/personas.json', import.meta.url)));
export function world(n = 20000, opts = {}) { return buildWorld(personas(), { n, seed: 1, ...opts }); }
export const writeJSON = (rel, obj) => { const u = new URL('../' + rel, import.meta.url); fs.mkdirSync(new URL('.', u), { recursive: true }); fs.writeFileSync(u, JSON.stringify(obj)); };
export const readJSON = (rel, dflt = null) => { try { return JSON.parse(fs.readFileSync(new URL('../' + rel, import.meta.url))); } catch { return dflt; } };
