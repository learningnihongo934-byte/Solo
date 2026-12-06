// Talks to a local Ollama server. One request at a time (the engine serialises calls).
const { spawn } = require('child_process');
const fs = require('fs');

const OLLAMA_BINS = ['/usr/local/bin/ollama', '/opt/homebrew/bin/ollama', '/Applications/Ollama.app/Contents/Resources/ollama'];

// output that ran out of tokens mid-way: cut back to the last complete object and close the brackets
function repairJson(text) {
  for (let pos = text.lastIndexOf('}'), tries = 0; pos > 0 && tries < 60; pos = text.lastIndexOf('}', pos - 1), tries++) {
    const cut = text.slice(0, pos + 1);
    const stack = [];
    let inStr = false, esc = false;
    for (const ch of cut) {
      if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') inStr = true;
      else if (ch === '{' || ch === '[') stack.push(ch);
      else if (ch === '}' || ch === ']') stack.pop();
    }
    if (inStr) continue;
    const closed = cut + stack.reverse().map(c => (c === '{' ? '}' : ']')).join('');
    try { return JSON.parse(closed); } catch { /* try an earlier cut */ }
  }
  return null;
}

class LLM {
  constructor(getSettings, guard) {
    this.getSettings = getSettings;
    this.guard = guard || null;
    this.urgent = false;
    this.pulling = null;
  }
  get url() { return this.getSettings().ollamaUrl.replace(/\/$/, ''); }
  get model() { return this.getSettings().model; }

  async status() {
    try {
      const r = await fetch(this.url + '/api/tags', { signal: AbortSignal.timeout(2500) });
      const j = await r.json();
      const models = (j.models || []).map(m => m.name);
      const want = this.model.includes(':') ? this.model : this.model + ':latest';
      return { up: true, models, hasModel: models.includes(want) || models.includes(this.model), pulling: this.pulling };
    } catch {
      return { up: false, models: [], hasModel: false, pulling: this.pulling };
    }
  }

  // Start `ollama serve` if nothing is listening (the Ollama app usually does this itself).
  async ensureServer() {
    if ((await this.status()).up) return true;
    const bin = OLLAMA_BINS.find(b => fs.existsSync(b));
    if (!bin) return false;
    try {
      const child = spawn(bin, ['serve'], { detached: true, stdio: 'ignore' });
      child.unref();
    } catch { return false; }
    for (let i = 0; i < 20; i++) {
      await new Promise(r => setTimeout(r, 500));
      if ((await this.status()).up) return true;
    }
    return false;
  }

  async pull(onProgress) {
    if (this.pulling) return;
    this.pulling = { status: 'starting', pct: 0 };
    try {
      const r = await fetch(this.url + '/api/pull', {
        method: 'POST', body: JSON.stringify({ model: this.model, stream: true }),
      });
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
          if (!line.trim()) continue;
          const j = JSON.parse(line);
          if (j.error) throw new Error(j.error);
          this.pulling = { status: j.status, pct: j.total ? Math.round((j.completed || 0) / j.total * 100) : this.pulling.pct };
          onProgress && onProgress(this.pulling);
        }
      }
    } finally {
      this.pulling = null;
      onProgress && onProgress(null);
    }
  }

  // Ask for JSON that matches `schema`. Returns the parsed object.
  async json(system, user, schema, { temperature = 0.95, maxTokens = 700, numCtx = 6144 } = {}) {
    const body = {
      model: this.model,
      stream: false,
      think: false,
      format: schema,
      keep_alive: '10m',
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      options: { temperature, top_p: 0.95, repeat_penalty: 1.08, num_predict: maxTokens, num_ctx: numCtx, ...(this.guard ? this.guard.options() : {}) },
    };
    if (this.guard) await this.guard.before(this.urgent);
    let r;
    try {
      r = await fetch(this.url + '/api/chat', {
        method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(240000),
      });
    } finally { if (this.guard) this.guard.after(); }
    if (!r.ok) throw new Error(`ollama ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const j = await r.json();
    let text = (j.message && j.message.content) || '';
    if (process.env.SOLO_DEBUG) console.log(`[llm] out ${j.eval_count} tok in ${(j.eval_duration / 1e9).toFixed(1)}s, prompt ${j.prompt_eval_count} tok in ${(j.prompt_eval_duration / 1e9).toFixed(1)}s, load ${(j.load_duration / 1e9).toFixed(1)}s, chars ${text.length}, ws ${(text.match(/\s/g) || []).length}`);
    text = text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    const start = text.indexOf('{');
    const raw = start > 0 ? text.slice(start) : text;
    try { return JSON.parse(raw); } catch (e) {
      const fixed = repairJson(raw);
      if (fixed) return fixed;
      throw e;
    }
  }
}

module.exports = { LLM };
