// Anti-lag guard: same model, but generation shouldn't make the rest of the Mac stutter.
//  - gaps between model calls, so the GPU isn't pegged back-to-back
//  - smaller prompt batches (shorter GPU bursts = smoother UI) and capped CPU threads
//  - Ollama's runner process gets a lower priority (max smooth: background QoS)
//  - backs off when the Mac is hot or the CPU is busy; max smooth also waits for you to pause
// Replies owed to you skip most of the waiting so the conversation still feels live.
const os = require('os');
const { execFile } = require('child_process');

const MODES = {
  off:      { gap: 0,    batch: 512, threads: 0,    nice: 0,  bg: false, idleWait: 0,     loadMax: 99 },
  balanced: { gap: 1500, batch: 128, threads: 0.5,  nice: 10, bg: false, idleWait: 0,     loadMax: 1.3 },
  max:      { gap: 4000, batch: 64,  threads: 0.35, nice: 15, bg: true,  idleWait: 20000, loadMax: 0.7 },
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const run = (cmd, args) => new Promise(r => execFile(cmd, args, { timeout: 3000 }, (e, out) => r(e ? '' : String(out))));

class Guard {
  constructor(getSettings) {
    this.getSettings = getSettings;
    this.power = null;          // electron powerMonitor, set by main once the app is ready
    this.onWait = null;         // (reason|null) => void, for the status line
    this.lastEnd = 0;
    this.lastRenice = 0;
    this.reniced = new Set();
  }
  get mode() { return MODES[this.getSettings().antiLag] || MODES.balanced; }

  options() {
    const m = this.mode, o = {};
    if (m.batch < 512) o.num_batch = m.batch;
    if (m.threads) o.num_thread = Math.max(2, Math.round(os.cpus().length * m.threads));
    return o;
  }

  thermal() {
    try { return this.power && this.power.getCurrentThermalState ? this.power.getCurrentThermalState() : 'nominal'; } catch { return 'nominal'; }
  }
  idleSeconds() {
    try { return this.power ? this.power.getSystemIdleTime() : 999; } catch { return 999; }
  }
  busy() { return os.loadavg()[0] / os.cpus().length; }

  async before(urgent) {
    const m = this.mode;
    if (m === MODES.off) return;
    const gap = urgent ? m.gap / 3 : m.gap;
    const wait = this.lastEnd + gap - Date.now();
    if (wait > 0) await sleep(wait);

    // too hot: hold background work until it cools (urgent replies just slow down)
    for (let i = 0; i < 40; i++) {
      const t = this.thermal();
      if (t !== 'serious' && t !== 'critical') break;
      if (urgent) { await sleep(3000); break; }
      this.say('Mac is warm, cooling down');
      await sleep(15000);
    }
    // CPU busy with something else (a game, an export): back off a bit
    if (!urgent) {
      for (let i = 0; i < 6 && this.busy() > m.loadMax; i++) { this.say('Mac is busy, waiting'); await sleep(5000); }
    }
    // max smooth: wait for a pause in your typing/clicking before background work
    if (!urgent && m.idleWait) {
      const until = Date.now() + m.idleWait;
      while (Date.now() < until && this.idleSeconds() < 2) { this.say('Waiting for a quiet moment'); await sleep(1000); }
    }
    this.say(null);
  }

  after() {
    this.lastEnd = Date.now();
    if (Date.now() - this.lastRenice > 20000) { this.lastRenice = Date.now(); this.deprioritize().catch(() => {}); }
  }

  say(reason) { if (this.onWait) this.onWait(reason); }

  // lower the priority of Ollama's model runner (it's our own user's process, no sudo needed)
  async deprioritize() {
    const m = this.mode;
    if (!m.nice) return;
    const out = await run('/usr/bin/pgrep', ['-f', 'ollama (runner|llama)|ollama_llama_server']);
    for (const pid of out.split(/\s+/).filter(Boolean)) {
      const key = pid + ':' + m.nice + m.bg;
      if (this.reniced.has(key)) continue;
      await run('/usr/bin/renice', ['-n', String(m.nice), '-p', pid]);
      if (m.bg) await run('/usr/sbin/taskpolicy', ['-b', '-p', pid]);
      this.reniced.add(key);
    }
  }
}

module.exports = { Guard };
