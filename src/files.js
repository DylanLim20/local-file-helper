// The only part of the app that touches files. It works in one folder and refuses everything outside it.
//
// Rules it keeps, whatever the AI asks for:
//  - every path is checked after following shortcuts and links, so nothing can lead out of the folder
//  - files that look like passwords, keys or logins are never opened, listed as readable, or changed
//  - reading is free; a change is only prepared here (plan…) and is written by apply() after you said yes
//  - there is no delete
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const SKIP = new Set(['node_modules', '.git', '.svn', '.hg', '$recycle.bin', 'system volume information', '__pycache__', '.venv', 'venv']);
const SECRET = /^\.env(\..*)?$|^\.npmrc$|^\.netrc$|^id_(rsa|dsa|ecdsa|ed25519)|\.(pem|key|pfx|p12|kdbx|ppk|keystore|jks)$|(^|[^a-z])(passwords?|passwd|secrets?|credentials?|tokens?)([^a-z]|$)/i;
const BAD_NAME = /[<>:"|?*\u0000-\u001f]|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)|[. ]$/i;
const BIGGEST = 2 * 1024 * 1024;
const PAGE = 7000;                 // letters of a file handed over at once
const MAX_LIST = 150;
const MAX_HITS = 40;
const MAX_LOOK = 4000;             // files a search opens at most
const SMALL = new Set('about after all also and any are been before but can could did does don for from get give had has have her him his how into its just know like look make many me mine more much must need not now off one our out over please said say says she should show some tell than that the their them then there these they this those was were what when where which who why will with would write wrote you your file files folder notes note'.split(' '));

class Refused extends Error {}
const refuse = (why) => { throw new Refused(why); };

const inside = (root, full) => { const r = path.relative(root, full); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
const print = (text) => crypto.createHash('sha256').update(text).digest('hex');

// a whole drive, your home folder or Windows itself is too much to hand over
function tooWide(folder) {
  const full = path.resolve(folder), same = (a) => a && path.resolve(a).toLowerCase() === full.toLowerCase();
  if (path.parse(full).root.toLowerCase() === full.toLowerCase()) return true;
  if ([os.homedir(), path.dirname(os.homedir()), process.env.ProgramData].some(same)) return true;
  return [process.env.SystemRoot, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], path.join(os.homedir(), 'AppData')]
    .filter(Boolean).some((d) => inside(path.resolve(d).toLowerCase(), full.toLowerCase()));
}

class Files {
  constructor(folder, { mostFiles = MAX_LOOK } = {}) {
    this.mostFiles = mostFiles;
    this.root = fs.realpathSync.native(folder);
    if (!fs.statSync(this.root).isDirectory()) refuse('That is not a folder.');
    if (tooWide(this.root)) refuse('That folder is too wide.');
  }

  name(full) { return path.relative(this.root, full).split(path.sep).join('/') || '.'; }

  // turns what the AI wrote into a real place inside the folder, or refuses
  place(wanted, { mustExist = true } = {}) {
    const text = String(wanted === undefined || wanted === null ? '' : wanted).trim().replace(/^["'`]|["'`]$/g, '');
    if (text.length > 400) refuse('That path is too long.');
    const full = path.resolve(this.root, text || '.');
    if (!inside(this.root, full)) refuse('That is outside the folder.');
    const parts = path.relative(this.root, full).split(path.sep).filter(Boolean);
    if (parts.some((p) => BAD_NAME.test(p))) refuse('That is not a usable name.');
    if (parts.some((p) => SECRET.test(p))) refuse('That looks like a file with passwords or keys, so it stays closed.');
    let near = full;
    while (!fs.existsSync(near)) { if (mustExist) refuse(`There is no ${this.name(full)}.`); near = path.dirname(near); }
    if (!inside(this.root, fs.realpathSync.native(near))) refuse('That leads outside the folder.');
    return full;
  }

  entries(dir) {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((e) => !SKIP.has(e.name.toLowerCase()) && !SECRET.test(e.name) && !e.isSymbolicLink())
      .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
  }

  list(folder) {
    const dir = this.place(folder);
    if (!fs.statSync(dir).isDirectory()) refuse('That is a file, not a folder.');
    const all = this.entries(dir);
    const rows = all.slice(0, MAX_LIST).map((e) => {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) return `${this.name(full)}/`;
      const s = fs.statSync(full);
      return `${this.name(full)}  (${size(s.size)}, ${s.mtime.toISOString().slice(0, 10)})`;
    });
    if (all.length > MAX_LIST) rows.push(`… and ${all.length - MAX_LIST} more`);
    return rows.length ? rows.join('\n') : 'This folder is empty.';
  }

  // every line that shares words with a sentence, best first
  rank(sentence, folder, ms = 1500) {
    const words = [...new Set(String(sentence).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])].filter((w) => (w.length > 2 || /[^\x00-\x7f]/.test(w)) && !SMALL.has(w)).slice(0, 12);
    if (!words.length) return [];
    const tests = words.map((w) => new RegExp(`(?<![\\p{L}\\p{N}])${w.length > 4 ? w.replace(/(?:ing|ed|es|s)$/, '') : w}`, 'iu'));
    const score = (t) => tests.reduce((n, r) => n + (r.test(t) ? 1 : 0), 0);
    const found = [], queue = [this.place(folder)], end = Date.now() + ms;
    while (queue.length && Date.now() < end) {
      const dir = queue.shift();
      let list;
      try { list = this.entries(dir); } catch (_) { continue; }
      for (const e of list) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) { queue.push(full); continue; }
        if (Date.now() > end) break;
        const inName = score(this.name(full).replace(/[_-]+/g, ' '));
        let lines = [];
        try { lines = this.text(full).plain.split('\n'); } catch (_) { /* a picture, or too big */ }
        if (inName) found.push({ score: inName, full, line: 0, text: '' });
        lines.forEach((l, i) => { const n = score(l); if (n) found.push({ score: n + inName, full, line: i + 1, text: l.trim().slice(0, 200) }); });
      }
    }
    return found.sort((a, b) => b.score - a.score);
  }

  matching(sentence, folder, most = 12) {
    return this.rank(sentence, folder).slice(0, most).map((x) => (x.line ? `${this.name(x.full)}:${x.line}: ${x.text}` : `${this.name(x.full)}  (name)`)).join('\n');
  }

  // the two files that fit a question best: a short one whole, a long one around the lines that match
  nearby(sentence, files = 2, most = 1800) {
    const best = this.rank(sentence), chosen = [...new Set(best.map((x) => x.full))].slice(0, files);
    return chosen.map((full) => {
      let plain;
      try { plain = this.text(full).plain; } catch (_) { return ''; }
      if (plain.length > most) {
        const lines = plain.split('\n'), keep = new Set([0]);
        for (const x of best.filter((b) => b.full === full && b.line).slice(0, 8)) for (let i = Math.max(0, x.line - 3); i < Math.min(lines.length, x.line + 3); i++) keep.add(i);
        plain = [...keep].sort((a, b) => a - b).map((i, n, all) => (n && all[n - 1] !== i - 1 ? '…\n' : '') + lines[i]).join('\n').slice(0, most) + '\n… (the file is longer)';
      }
      return `--- ${this.name(full)}\n${plain.trim()}`;
    }).filter(Boolean).join('\n');
  }

  // the first names in the folder and the folders inside it, so the AI knows what there is
  names(most = 80) {
    const out = [], queue = [this.root];
    while (queue.length && out.length < most) {
      const dir = queue.shift();
      let list;
      try { list = this.entries(dir); } catch (_) { continue; }
      for (const e of list) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) queue.push(full); else if (out.push(this.name(full)) >= most) break;
      }
    }
    return out.join('\n') + (out.length >= most ? '\n(and more; use list_files)' : '');
  }

  // the words of a text file, with its line endings remembered
  text(full) {
    const s = fs.statSync(full);
    if (s.isDirectory()) refuse('That is a folder, not a file.');
    if (s.size > BIGGEST) refuse(`That file is too big (${size(s.size)}).`);
    const raw = fs.readFileSync(full);
    if (raw.includes(0)) refuse('That is not a text file.');
    const words = raw.toString('utf8');
    if (words.includes('\ufffd') && !raw.includes(Buffer.from('\ufffd'))) refuse('That file uses letters this app cannot keep safe.');
    return { words, plain: words.replace(/^\ufeff/, '').replace(/\r\n/g, '\n'), bom: words.startsWith('\ufeff'), crlf: /\r\n/.test(words) };
  }

  read(file, part = 1) {
    const full = this.place(file);
    const { plain } = this.text(full);
    if (!plain) return 'This file is empty.';
    const parts = Math.ceil(plain.length / PAGE), n = Math.min(parts, Math.max(1, Math.floor(Number(part)) || 1));
    const piece = plain.slice((n - 1) * PAGE, n * PAGE);
    return parts === 1 ? piece : `[part ${n} of ${parts}]\n${piece}`;
  }

  // every file and folder under a place, or just the one file
  *walk(where, end = Infinity) {
    const from = this.place(where);
    if (!fs.statSync(from).isDirectory()) { yield { full: from, folder: false }; return; }
    const queue = [from];
    let files = 0;
    this.cut = false;                 // true when there was more than it could look at
    while (queue.length) {
      const dir = queue.shift();
      let list;
      try { list = this.entries(dir); } catch (_) { continue; }      // a folder Windows keeps closed
      for (const e of list) {
        if (files >= this.mostFiles || Date.now() > end) { this.cut = true; return; }
        const full = path.join(dir, e.name), folder = e.isDirectory();
        if (folder) queue.push(full); else files++;
        yield { full, folder };
      }
    }
  }

  lines(full) { try { return this.text(full).plain.split('\n'); } catch (_) { return []; } }     // a picture, or too big

  search(words, where) {
    const want = String(words || '').trim().toLowerCase();
    if (!want) refuse('Search for what?');
    const hits = [];
    for (const { full, folder } of this.walk(where)) {
      if (path.basename(full).toLowerCase().includes(want)) hits.push(`${this.name(full)}${folder ? '/' : ''}  (name)`);
      if (!folder) {
        this.lines(full).forEach((l, i) => {
          const at = l.toLowerCase().indexOf(want);
          if (at >= 0 && hits.length < MAX_HITS) hits.push(`${this.name(full)}:${i + 1}: ${l.slice(Math.max(0, at - 60), at + 140).trim()}`);
        });
      }
      if (hits.length >= MAX_HITS) return hits.slice(0, MAX_HITS).join('\n') + '\n… there may be more';
    }
    const part = this.cut ? `\n(only the first ${this.mostFiles} files were looked at; try a folder inside this one)` : '';
    return (hits.join('\n') || this.matching(want, where) || 'Nothing found.') + part;
  }

  // every line that shares words with a sentence, best first
  rank(sentence, where, ms = 1500) {
    const words = [...new Set(String(sentence).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])].filter((w) => (w.length > 2 || /[^\x00-\x7f]/.test(w)) && !SMALL.has(w)).slice(0, 12);
    if (!words.length) return [];
    const tests = words.map((w) => new RegExp(`(?<![\\p{L}\\p{N}])${w.length > 4 ? w.replace(/(?:ing|ed|es|s)$/, '') : w}`, 'iu'));
    const score = (t) => tests.reduce((n, r) => n + (r.test(t) ? 1 : 0), 0);
    const found = [];
    for (const { full, folder } of this.walk(where, Date.now() + ms)) {
      if (folder) continue;
      const inName = score(this.name(full).replace(/[_-]+/g, ' '));
      if (inName) found.push({ score: inName, full, line: 0, text: '' });
      this.lines(full).forEach((l, i) => { const n = score(l); if (n) found.push({ score: n + inName, full, line: i + 1, text: l.trim().slice(0, 200) }); });
    }
    return found.sort((x, y) => y.score - x.score);
  }

  matching(sentence, folder, most = 12) {
    return this.rank(sentence, folder).slice(0, most).map((x) => (x.line ? `${this.name(x.full)}:${x.line}: ${x.text}` : `${this.name(x.full)}  (name)`)).join('\n');
  }

  // the two files that fit a question best: a short one whole, a long one around the lines that match
  nearby(sentence, files = 2, most = 1800) {
    const best = this.rank(sentence), chosen = [...new Set(best.map((x) => x.full))].slice(0, files);
    return chosen.map((full) => {
      let plain;
      try { plain = this.text(full).plain; } catch (_) { return ''; }
      if (plain.length > most) {
        const lines = plain.split('\n'), keep = new Set([0]);
        for (const x of best.filter((b) => b.full === full && b.line).slice(0, 8)) for (let i = Math.max(0, x.line - 3); i < Math.min(lines.length, x.line + 3); i++) keep.add(i);
        plain = [...keep].sort((a, b) => a - b).map((i, n, all) => (n && all[n - 1] !== i - 1 ? '…\n' : '') + lines[i]).join('\n').slice(0, most) + '\n… (the file is longer)';
      }
      return `--- ${this.name(full)}\n${plain.trim()}`;
    }).filter(Boolean).join('\n');
  }

  // the first names in the folder and the folders inside it, so the AI knows what there is
  names(most = 80) {
    const out = [], queue = [this.root];
    while (queue.length && out.length < most) {
      const dir = queue.shift();
      let list;
      try { list = this.entries(dir); } catch (_) { continue; }
      for (const e of list) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) queue.push(full); else if (out.push(this.name(full)) >= most) break;
      }
    }
    return out.join('\n') + (out.length >= most ? '\n(and more; use list_files)' : '');
  }

  // the words of a text file, with its line endings remembered
  text(full) {
    const s = fs.statSync(full);
    if (s.isDirectory()) refuse('That is a folder, not a file.');
    if (s.size > BIGGEST) refuse(`That file is too big (${size(s.size)}).`);
    const raw = fs.readFileSync(full);
    if (raw.includes(0)) refuse('That is not a text file.');
    const words = raw.toString('utf8');
    if (words.includes('\ufffd') && !raw.includes(Buffer.from('\ufffd'))) refuse('That file uses letters this app cannot keep safe.');
    return { words, plain: words.replace(/^\ufeff/, '').replace(/\r\n/g, '\n'), bom: words.startsWith('\ufeff'), crlf: /\r\n/.test(words) };
  }

  read(file, part = 1) {
    const full = this.place(file);
    const { plain } = this.text(full);
    if (!plain) return 'This file is empty.';
    const parts = Math.ceil(plain.length / PAGE), n = Math.min(parts, Math.max(1, Math.floor(Number(part)) || 1));
    const piece = plain.slice((n - 1) * PAGE, n * PAGE);
    return parts === 1 ? piece : `[part ${n} of ${parts}]\n${piece}`;
  }

  search(words, folder) {
    const want = String(words || '').trim().toLowerCase();
    if (!want) refuse('Search for what?');
    const hits = [], queue = [this.place(folder)];
    let looked = 0;
    while (queue.length && hits.length < MAX_HITS && looked < MAX_LOOK) {
      const dir = queue.shift();
      let list;
      try { list = this.entries(dir); } catch (_) { continue; }
      for (const e of list) {
        const full = path.join(dir, e.name);
        if (e.name.toLowerCase().includes(want)) hits.push(`${this.name(full)}${e.isDirectory() ? '/' : ''}  (name)`);
        if (e.isDirectory()) { queue.push(full); continue; }
        if (++looked > MAX_LOOK) break;
        let plain;
        try { plain = this.text(full).plain; } catch (_) { continue; }
        const lines = plain.split('\n');
        for (let i = 0; i < lines.length && hits.length < MAX_HITS; i++) {
          const at = lines[i].toLowerCase().indexOf(want);
          if (at >= 0) hits.push(`${this.name(full)}:${i + 1}: ${lines[i].slice(Math.max(0, at - 60), at + 140).trim()}`);
        }
        if (hits.length >= MAX_HITS) break;
      }
    }
    if (!hits.length) return this.matching(want, folder, 12) || 'Nothing found.';
    return hits.slice(0, MAX_HITS).join('\n') + (hits.length >= MAX_HITS ? '\n… there may be more' : '');
  }

  // ---------------------------------------------------------------- changes: prepared here, shown to you, then applied
  planCreate(file, text) {
    const full = this.place(file, { mustExist: false });
    if (full === this.root) refuse('The new file needs a name.');
    if (fs.existsSync(full)) refuse(`${this.name(full)} is already there. Use edit_file to change it.`);
    const words = String(text === undefined || text === null ? '' : text).replace(/\r\n/g, '\n');
    if (words.length > BIGGEST) refuse('That is too much text for one file.');
    return { kind: 'create', full, name: this.name(full), before: null, words, diff: diff('', words) };
  }

  planEdit(file, find, replace) {
    const full = this.place(file);
    const now = this.text(full);
    const from = String(find || '').replace(/\r\n/g, '\n'), to = String(replace === undefined || replace === null ? '' : replace).replace(/\r\n/g, '\n');
    if (!from) refuse('Say exactly which text to replace.');
    const at = now.plain.indexOf(from);
    if (at < 0) refuse('That text is not in the file. Read the file again and copy the text exactly.');
    if (now.plain.indexOf(from, at + 1) >= 0) refuse('That text is in the file more than once. Copy a longer piece.');
    const next = now.plain.slice(0, at) + to + now.plain.slice(at + from.length);
    if (next === now.plain) refuse('That changes nothing.');
    const words = (now.bom ? '\ufeff' : '') + (now.crlf ? next.replace(/\n/g, '\r\n') : next);
    return { kind: 'edit', full, name: this.name(full), before: print(now.words), words, diff: diff(now.plain, next) };
  }

  // called only after you said yes. Everything is checked again, because time has passed.
  apply(plan) {
    const full = this.place(plan.name, { mustExist: plan.kind === 'edit' });
    if (full !== plan.full) refuse('That file moved.');
    if (plan.kind === 'create') {
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, plan.words, { flag: 'wx' });       // never on top of a file that appeared meanwhile
    } else {
      if (print(this.text(full).words) !== plan.before) refuse('That file changed in the meantime, so nothing was written.');
      fs.writeFileSync(full, plan.words);
    }
  }
}

const size = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);

// what changes, line by line: [' ' | '-' | '+' | '…', text], with two lines around each change
function diff(before, after) {
  const a = before === '' ? [] : before.split('\n'), b = after === '' ? [] : after.split('\n');
  let top = 0, end = 0;
  while (top < a.length && top < b.length && a[top] === b[top]) top++;
  while (end < a.length - top && end < b.length - top && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const out = [];
  if (top > 2) out.push(['…', '']);
  for (const l of a.slice(Math.max(0, top - 2), top)) out.push([' ', l]);
  for (const l of a.slice(top, a.length - end)) out.push(['-', l]);
  for (const l of b.slice(top, b.length - end)) out.push(['+', l]);
  for (const l of a.slice(a.length - end, a.length - end + 2)) out.push([' ', l]);
  if (end > 2) out.push(['…', '']);
  return out;
}

module.exports = { Files, Refused, tooWide, diff };
