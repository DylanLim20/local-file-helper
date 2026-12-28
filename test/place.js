// Practice folders for the checks. Inside the project, because the app refuses folders in AppData (where Windows keeps temporary files).
const fs = require('fs');
const path = require('path');
const DIR = path.join(__dirname, '..', 'data');
const made = [];
exports.practice = () => { fs.mkdirSync(DIR, { recursive: true }); const d = fs.mkdtempSync(path.join(DIR, 'check-')); made.push(d); return d; };
process.on('exit', () => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });
