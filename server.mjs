// Static server for the cockpit + one live LLM endpoint (POST /api/interview).
// Run: npm run serve   (reads ANTHROPIC_API_KEY from .env)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';

const root = path.dirname(fileURLToPath(import.meta.url));
const PORT = +(process.env.PORT || 5173);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.md': 'text/markdown' };
const client = process.env.ANTHROPIC_API_KEY ? new Anthropic() : null;
const ALLOWED = ['/app/', '/engine/', '/packs/', '/data/'];

async function interview(body) {
  if (!client) return { text: null, error: 'No API key on the server; showing cached interviews only.' };
  const { card, context, question } = body;
  const sys = 'You are role-playing one real-feeling American adult in a short research interview. Stay in character, speak in first person, be concrete about your life, budget and habits, and keep it to 3-5 sentences. Never mention being an AI or a simulation.';
  const user = `Who you are: ${card.persona}\nBackground: ${card.background}\nAge ${card.age}, ${card.occupation}, lives in ${card.city}, ${card.state}. Hobbies: ${(card.hobbies || []).join(', ')}.\n\nWhat has happened to you in the last few weeks (from the simulation): ${context}\n\nInterviewer: ${question || 'Walk me through what you decided and why.'}`;
  try {
    const r = await client.messages.create({ model: 'claude-opus-5-5', max_tokens: 1200, output_config: { effort: 'low' }, system: sys, messages: [{ role: 'user', content: user }] });
    if (r.stop_reason === 'refusal') return { text: null, error: 'The model declined this one.' };
    return { text: r.content.filter((b) => b.type === 'text').map((b) => b.text).join('') };
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return { text: null, error: 'Rate limited, try again in a moment.' };
    if (e instanceof Anthropic.APIError) return { text: null, error: `API error ${e.status}` };
    throw e;
  }
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (req.method === 'POST' && url.pathname === '/api/interview') {
      let raw = '';
      for await (const c of req) { raw += c; if (raw.length > 20000) break; }
      const out = await interview(JSON.parse(raw || '{}'));
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(out));
    }
    if (url.pathname === '/' || url.pathname === '/app') { res.writeHead(302, { location: '/app/' }); return res.end(); }
    let p = url.pathname === '/app/' ? '/app/index.html' : decodeURIComponent(url.pathname);
    if (!ALLOWED.some((a) => p.startsWith(a))) { res.writeHead(404); return res.end('not found'); }
    const file = path.normalize(path.join(root, p));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    res.writeHead(500); res.end(String(e));
  }
}).listen(PORT, () => console.log(`The Imitation Game engine view on http://localhost:${PORT}`));
