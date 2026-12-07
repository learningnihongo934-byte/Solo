// Solo's cloud server. While your Mac is awake, the app mirrors the board here every few minutes.
// When the pings stop (Mac asleep, off, or Solo quit), this Durable Object keeps the board alive
// with the same engine the app uses, on free cloud AI. When the Mac comes back, the app pulls
// everything written here and local AI takes over again.
import { DurableObject } from 'cloudflare:workers';
import { Board } from '../src/main/board.js';
import { Engine } from '../src/main/engine.js';
import { collectDelta, mergeDelta, deltaIds, isCloud } from '../src/main/cloudsync.js';
import { CloudLLM, GROQ_DAY_TOKENS, CF_DAY_JOBS } from './cloudllm.js';

const MIN = 60000;
const QUIET = 6 * MIN;      // no ping for this long = you're not online
const CHUNK = 400000;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/') return new Response('Solo cloud: nothing to see here.\n');
    if (!env.SOLO_KEY || req.headers.get('authorization') !== `Bearer ${env.SOLO_KEY}`) return new Response('no', { status: 401 });
    const stub = env.CLOUD.get(env.CLOUD.idFromName('board'));
    return stub.fetch(req);
  },
};

export class Cloud extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    this.busy = false;
    this.ready = ctx.blockConcurrencyWhile(() => this.boot());
  }

  async boot() {
    this.meta = (await this.ctx.storage.get('meta')) || { mode: 'local', enabled: true, lastSeen: 0, awayFrom: 0, next: 0, urgent: [], known: [], made: { threads: 0, comments: 0, dms: 0 }, log: [] };
    const n = (await this.ctx.storage.get('parts')) || 0;
    this.board = null;
    if (n) {
      const keys = [...Array(n).keys()].map(i => 'b' + i);
      const got = await this.ctx.storage.get(keys);
      this.setBoard(JSON.parse(keys.map(k => got.get(k)).join('')));
    }
  }
  setBoard(raw) {
    const b = new Board(raw);
    b.id = prefix => prefix + '_' + (++this.meta.next).toString(36);   // server ids: c_1a
    b.flush = () => {};
    this.board = b;
    this.engine = null;
  }
  async saveBoard() {
    if (!this.board) return;
    const s = JSON.stringify(this.board.data);
    const parts = {};
    for (let i = 0; i * CHUNK < s.length; i++) parts['b' + i] = s.slice(i * CHUNK, (i + 1) * CHUNK);
    const n = Object.keys(parts).length;
    const old = (await this.ctx.storage.get('parts')) || 0;
    await this.ctx.storage.put({ ...parts, parts: n });
    if (old > n) await this.ctx.storage.delete([...Array(old - n).keys()].map(i => 'b' + (n + i)));
  }
  saveMeta() { return this.ctx.storage.put('meta', this.meta); }
  log(line) { this.meta.log = [...(this.meta.log || []).slice(-30), `${new Date().toISOString().slice(5, 16)} ${line}`]; }

  async fetch(req) {
    await this.ready;
    const path = new URL(req.url).pathname;
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    if (path === '/api/sync') return Response.json(await this.sync(body));
    if (path === '/api/delta') {
      const d = this.delta();
      return Response.json({ delta: d, ids: deltaIds(d), awayFrom: this.meta.awayFrom });
    }
    if (path === '/api/ack') {
      const known = new Set(this.meta.known); for (const id of body.ids || []) known.add(id);
      this.meta.known = [...known]; await this.saveMeta();
      return Response.json({ ok: true });
    }
    if (path === '/api/status') return Response.json(this.status());
    return new Response('not found', { status: 404 });
  }

  delta() { return this.board ? collectDelta(this.board.data, new Set(this.meta.known)) : { posts: [], comments: [], inbox: [], msgs: [] }; }

  status() {
    const llm = new CloudLLM(this.env, this.meta);
    const u = llm.usage;
    return {
      mode: this.meta.mode, enabled: this.meta.enabled, lastSeen: this.meta.lastSeen, awayFrom: this.meta.awayFrom,
      groq: !!this.env.GROQ_KEY, usage: { ...u, groqPct: Math.round(100 * u.groqTok / GROQ_DAY_TOKENS) }, made: this.meta.made,
      pending: deltaIds(this.delta()).length, log: (this.meta.log || []).slice(-8),
    };
  }

  // the app pings with { enabled, away, board?, urgent? }
  async sync(b) {
    const now = Date.now();
    this.meta.lastSeen = now;
    this.meta.enabled = b.enabled !== false;
    if (b.board) {
      if (this.busy) this.pendingUpload = b.board;
      else this.applyUpload(b.board);
    }
    if (Array.isArray(b.urgent)) this.meta.urgent = b.urgent.filter(u => u.type !== 'thread' || u.sub).slice(0, 30);
    if (b.away && this.meta.enabled) {
      if (this.meta.mode !== 'away') { this.meta.mode = 'away'; this.meta.awayFrom = now; this.log('Mac went away'); }
      await this.ctx.storage.setAlarm(now + 3000);
    } else {
      if (this.meta.mode === 'away') this.log('Mac is back');
      this.meta.mode = 'local';
      if (this.meta.enabled) await this.ctx.storage.setAlarm(now + QUIET + 30000);   // watchdog: no ping by then = away
      else await this.ctx.storage.deleteAlarm();
    }
    await this.saveMeta();
    if (b.board && !this.busy) await this.saveBoard();
    return { ok: true, mode: this.meta.mode, pending: deltaIds(this.delta()).length };
  }

  // the Mac's board replaces ours, but anything we wrote that it hasn't pulled yet is kept
  applyUpload(raw) {
    const keep = this.delta();
    const known = new Set();
    const note = x => { if (isCloud(x.id)) known.add(x.id); };
    raw.posts.forEach(note); raw.comments.forEach(note); (raw.inbox || []).forEach(note);
    for (const ch of Object.values(raw.chats || {})) (ch.msgs || []).forEach(note);
    mergeDelta(raw, keep);
    this.meta.known = [...known];
    this.setBoard(raw);
    this.pendingUpload = null;
  }

  async alarm() {
    await this.ready;
    const now = Date.now();
    if (!this.meta.enabled || !this.board) return;
    if (this.meta.mode === 'local') {
      if (now - this.meta.lastSeen < QUIET) return this.ctx.storage.setAlarm(this.meta.lastSeen + QUIET + 30000);
      this.meta.mode = 'away'; this.meta.awayFrom = this.meta.lastSeen;
      this.log('no pings from the Mac, taking over');
    }
    await this.tick();
  }

  async tick() {
    if (this.busy || this.meta.mode !== 'away') return;
    this.busy = true;
    const llm = new CloudLLM(this.env, this.meta);
    let delay = 5 * MIN;
    try {
      if (llm.out) { delay = this.untilTomorrow(); return; }
      if (!this.engine) {
        this.engine = new Engine(this.board, llm);
        this.engine.away = () => true;   // nobody is at this Mac: big bursts are fine
      }
      const eng = this.engine;
      eng.llm = llm; eng.names.llm = llm;
      eng.urgent = (this.meta.urgent || []).map(u => ({ ...u, due: Math.min(u.due || 0, Date.now()) }));
      eng.jobs = []; eng.nextBackground = 0; eng.lastItemEnd = 0;
      let job = eng.nextJob();
      if (job && job.learning) { eng.jobs = []; eng.nextBackground = 0; job = eng.nextJob(); }
      if (job && !job.learning) {
        const before = { p: this.board.data.posts.length, c: this.board.data.comments.length, m: deltaIds(this.delta()).length };
        await eng.run(job);
        const made = this.meta.made;
        made.threads += this.board.data.posts.length - before.p;
        made.comments += this.board.data.comments.length - before.c;
        if (job.type === 'dm') made.dms++;
        if (!llm.jobTokens) llm.usage.cfJobs++;   // no Groq tokens = Workers AI did it
        this.meta.avgTok = Math.round(0.8 * (this.meta.avgTok || 6000) + 0.2 * Math.max(1500, llm.jobTokens || 6000));
        this.log(`${job.type}${job.urgent ? ' (for you)' : ''}: +${this.board.data.posts.length - before.p} threads, +${this.board.data.comments.length - before.c} comments`);
      }
      this.meta.urgent = eng.urgent.map(({ urgent, ...u }) => u);
      delay = this.pace(llm);
      if (this.meta.urgent.length) delay = Math.min(delay, 40000);
    } catch (e) {
      this.log('error: ' + String(e.message).slice(0, 120));
      delay = e.out ? this.untilTomorrow() : 2 * MIN;
    } finally {
      this.busy = false;
      if (this.pendingUpload) this.applyUpload(this.pendingUpload);
      await this.saveBoard();
      await this.saveMeta();
      if (this.meta.mode === 'away') await this.ctx.storage.setAlarm(Date.now() + delay);
      else if (this.meta.enabled) await this.ctx.storage.setAlarm(this.meta.lastSeen + QUIET + 30000);
    }
  }

  untilTomorrow() {
    const t = new Date(); t.setUTCHours(24, 2, 0, 0);
    return t - Date.now();
  }
  // spread the free quota over what's left of the day (a bit front-loaded: we don't know when you're back)
  pace(llm) {
    const u = llm.usage;
    const left = Math.max(MIN, this.untilTomorrow());
    const groqJobs = this.env.GROQ_KEY && !u.groqOut ? Math.max(0, GROQ_DAY_TOKENS - u.groqTok) / (this.meta.avgTok || 6000) : 0;
    const cfJobs = u.cfOut ? 0 : Math.max(0, CF_DAY_JOBS - (u.cfJobs || 0));
    const jobs = groqJobs + cfJobs;
    if (jobs < 1) return this.untilTomorrow();
    return Math.max(45000, Math.min(20 * MIN, 0.7 * left / jobs));
  }
}
