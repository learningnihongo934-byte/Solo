// A tiny EventEmitter (on/off/emit), so the engine runs the same in Electron and on Cloudflare Workers.
class EventEmitter {
  on(name, fn) { ((this._ev || (this._ev = {}))[name] || (this._ev[name] = [])).push(fn); return this; }
  off(name, fn) { const l = this._ev && this._ev[name]; if (l) this._ev[name] = l.filter(f => f !== fn); return this; }
  emit(name, ...args) { const l = this._ev && this._ev[name]; if (!l) return false; for (const f of [...l]) f(...args); return true; }
}
module.exports = { EventEmitter };
