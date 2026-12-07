// The Mac's side of cloud mode. While Solo runs, it mirrors the board to the server every few
// minutes. On sleep or quit it hands off right away. When it's back, it pulls what the server
// wrote while you were gone and merges it in.
const { mergeDelta } = require('./cloudsync');

class CloudLink {
  constructor(store, engine, onMerged) {
    this.store = store;
    this.engine = engine;
    this.onMerged = onMerged;
    this.sentRev = -1;
    this.busy = null;
    this.last = null;
  }
  get s() { return this.store.data.settings; }
  get configured() { return !!(this.s.cloudUrl && this.s.cloudKey); }
  get on() { return this.configured && this.s.cloud !== false && this.store.data.me.onboarded; }

  async call(path, body, ms = 20000) {
    const r = await fetch(this.s.cloudUrl.replace(/\/$/, '') + path, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: 'Bearer ' + this.s.cloudKey, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(ms),
    });
    if (!r.ok) throw new Error(r.status === 401 ? 'the server rejected the key' : 'server error ' + r.status);
    return r.json();
  }

  // away: true when the Mac is about to sleep or Solo is quitting
  ping(opts = {}) {
    if (this.busy && !opts.away) return this.busy;
    const p = this._ping(opts).finally(() => { if (this.busy === p) this.busy = null; });
    return (this.busy = p);
  }
  async _ping({ away = false, ms } = {}) {
    if (!this.configured || !this.store.data.me.onboarded) return null;
    try {
      const body = { enabled: this.s.cloud !== false, away };
      const rev = this.store.rev;
      if (body.enabled && (away || rev !== this.sentRev)) {
        body.board = this.store.data;
        body.urgent = this.engine.urgent.map(({ urgent, ...u }) => u);
      }
      const r = await this.call('/api/sync', body, ms);
      if (body.board) this.sentRev = rev;
      this.last = { ok: true, at: Date.now() };
      if (!away && r.pending > 0) await this.pull();
      return r;
    } catch (e) {
      this.last = { ok: false, at: Date.now(), error: e.name === 'TimeoutError' ? 'timed out' : e.message };
      return null;
    }
  }

  async pull() {
    const { delta, ids, awayFrom } = await this.call('/api/delta');
    if (!ids.length) return;
    const got = mergeDelta(this.store.data, delta);
    this.store.index();
    this.store.save();
    await this.call('/api/ack', { ids }).catch(() => { /* the next upload tells the server anyway */ });
    this.onMerged(got, awayFrom);
  }

  async status() {
    if (!this.configured) return { configured: false };
    try { return { configured: true, ...(await this.call('/api/status', null, 8000)), last: this.last }; } catch (e) { return { configured: true, error: e.message, last: this.last }; }
  }

  start() {
    this.ping();
    this.timer = setInterval(() => { if (this.configured) this.ping(); }, 3 * 60000);
  }
}

module.exports = { CloudLink };
