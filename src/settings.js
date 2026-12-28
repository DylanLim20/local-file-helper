// The two things the app remembers: the folder and the model.
const fs = require('fs');
const path = require('path');

const DEFAULTS = { folder: '', model: '' };

class Settings {
  constructor(dir) {
    this.file = path.join(dir, 'settings.json');
    fs.mkdirSync(dir, { recursive: true });
    this.values = { ...DEFAULTS };
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      for (const k of Object.keys(DEFAULTS)) if (typeof saved[k] === 'string') this.values[k] = saved[k];
    } catch (_) { /* first start */ }
  }
  get(k) { return this.values[k]; }
  set(k, v) { if (k in DEFAULTS) { this.values[k] = String(v); fs.writeFileSync(this.file, JSON.stringify(this.values, null, 2)); } }
}

module.exports = { Settings };
