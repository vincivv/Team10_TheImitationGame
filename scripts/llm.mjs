// Shared Claude helper for the offline LLM steps (playbooks, interviews, headlines).
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';

export const MODEL = 'claude-opus-5-5';
const client = new Anthropic();
export const usage = { input: 0, output: 0, calls: 0 };

/** One structured call. Returns parsed JSON or null (refusal / parse failure -> caller falls back to rules). */
export async function askJSON({ system, user, schema, effort = 'low', maxTokens = 8000 }) {
  try {
    const r = await client.messages.parse({
      model: MODEL,
      max_tokens: maxTokens,
      output_config: { effort, format: zodOutputFormat(schema) },
      system,
      messages: [{ role: 'user', content: user }],
    });
    usage.input += r.usage.input_tokens; usage.output += r.usage.output_tokens; usage.calls++;
    if (r.stop_reason === 'refusal' || r.stop_reason === 'max_tokens') { console.warn('stop_reason', r.stop_reason); return null; }
    return r.parsed_output;
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) { await new Promise((s) => setTimeout(s, 5000)); return askJSON({ system, user, schema, effort, maxTokens }); }
    if (e instanceof Anthropic.APIError) { console.warn('API error', e.status, e.message); return null; }
    throw e;
  }
}

export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

export const cost = () => `${usage.calls} calls, ${usage.input} in / ${usage.output} out tokens, ~$${((usage.input * 4 + usage.output * 20) / 1e6).toFixed(2)}`;
