// The server's AI: Groq's free tier first, Cloudflare Workers AI when Groq's daily limit runs out.
// Same json(system, user, schema, opts) call as the Mac's Ollama client, so the engine doesn't care.
import { repairJson } from '../src/main/json.js';

const GROQ_MODEL = 'llama-3.1-8b-instant';
const CF_MODELS = ['@cf/meta/llama-3.1-8b-instruct-fast', '@cf/meta/llama-3.1-8b-instruct'];
export const GROQ_DAY_TOKENS = 480000;   // free tier is 500k tokens a day; keep a little spare
export const CF_DAY_JOBS = 40;           // rough share of the 10k free neurons a day

const wait = ms => new Promise(r => setTimeout(r, ms));
export const utcDay = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);

function parse(text) {
  if (text && typeof text === 'object') return text;
  text = String(text || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  const start = text.indexOf('{');
  const raw = start > 0 ? text.slice(start) : text;
  try { return JSON.parse(raw); } catch (e) {
    const fixed = repairJson(raw);
    if (fixed) return fixed;
    throw new Error('bad JSON from the model');
  }
}

export class CloudLLM {
  constructor(env, meta) {
    this.env = env;
    this.meta = meta;   // meta.usage is saved by the Durable Object
    this.guard = null;
    this.urgent = false;
    this.jobTokens = 0;
  }
  get usage() {
    const day = utcDay();
    if (!this.meta.usage || this.meta.usage.day !== day) this.meta.usage = { day, groqTok: 0, groqReq: 0, cfReq: 0, cfJobs: 0, groqOut: false, cfOut: false };
    return this.meta.usage;
  }
  get out() { const u = this.usage; return (u.groqOut || !this.env.GROQ_KEY) && u.cfOut; }
  async status() { return { up: !this.out, hasModel: true }; }

  async json(system, user, schema, { temperature = 0.95, maxTokens = 700 } = {}) {
    const u = this.usage;
    if (this.env.GROQ_KEY && !u.groqOut) {
      try { return await this.groq(system, user, schema, temperature, maxTokens); } catch (e) {
        if (e.daily) u.groqOut = true; else if (!e.fallback) throw e;
      }
    }
    if (!u.cfOut && this.env.AI) {
      try { return await this.cf(system, user, schema, temperature, maxTokens); } catch (e) {
        if (/4006|daily free allocation|neurons/i.test(e.message)) u.cfOut = true;
        throw e;
      }
    }
    throw Object.assign(new Error('free AI quota used up for today'), { out: true });
  }

  async groq(system, user, schema, temperature, maxTokens) {
    const sys = `${system}\nReply with one JSON object only, matching this JSON Schema (respect maxLength and maxItems):\n${JSON.stringify(schema)}`;
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { authorization: `Bearer ${this.env.GROQ_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model: GROQ_MODEL, temperature, top_p: 0.95, max_tokens: maxTokens, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: sys }, { role: 'user', content: user }] }),
      });
      const j = await r.json().catch(() => ({}));
      this.usage.groqReq++;
      if (r.status === 429) {
        const msg = (j.error && j.error.message) || '';
        if (/per day|\(TPD\)|\(RPD\)/i.test(msg)) throw Object.assign(new Error('groq daily limit'), { daily: true });
        const after = Math.min(60, parseFloat(r.headers.get('retry-after')) || 10);
        await wait(after * 1000 + 300);
        continue;
      }
      if (r.status === 400 && j.error && j.error.failed_generation) return parse(j.error.failed_generation);
      if (r.status === 401 || r.status === 403) throw Object.assign(new Error('groq key rejected'), { fallback: true });
      if (!r.ok) throw Object.assign(new Error(`groq ${r.status}: ${JSON.stringify(j).slice(0, 160)}`), { fallback: r.status >= 500 });
      const t = (j.usage && j.usage.total_tokens) || 0;
      this.usage.groqTok += t; this.jobTokens += t;
      if (this.usage.groqTok >= GROQ_DAY_TOKENS) this.usage.groqOut = true;
      return parse(j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content);
    }
    throw Object.assign(new Error('groq kept rate limiting'), { fallback: true });
  }

  async cf(system, user, schema, temperature, maxTokens) {
    const messages = [{ role: 'system', content: system + '\nReply with JSON only.' }, { role: 'user', content: user }];
    let last;
    for (const model of CF_MODELS) {
      for (const strict of [true, false]) {
        try {
          const input = { messages, max_tokens: maxTokens, temperature: Math.min(temperature, 1.5) };
          if (strict) input.response_format = { type: 'json_schema', json_schema: schema };
          else messages[0].content = system + `\nReply with one JSON object only, matching this JSON Schema:\n${JSON.stringify(schema)}`;
          const r = await this.env.AI.run(model, input);
          this.usage.cfReq++;
          return parse(r && (r.response !== undefined ? r.response : r));
        } catch (e) {
          last = e;
          if (/4006|daily free allocation|neurons/i.test(e.message)) throw e;
        }
      }
    }
    throw last;
  }
}
