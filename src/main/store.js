// All of Solo's data lives in one JSON file (solo.json in the app's data folder).
// Writes are debounced and atomic (write to .tmp, then rename).
const fs = require('fs');
const path = require('path');
const { Board, DEFAULT_SETTINGS } = require('./board');

class Store extends Board {
  constructor(dir) {
    fs.mkdirSync(dir, { recursive: true });
    let raw = null;
    const file = path.join(dir, 'solo.json');
    try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run */ }
    super(raw);
    this.file = file;
  }
  flush() {
    clearTimeout(this.timer);
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.file);
  }
}

module.exports = { Store, DEFAULT_SETTINGS };
