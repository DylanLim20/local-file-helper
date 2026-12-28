const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Files, Refused, tooWide, diff } = require('../src/files');
const { practice } = require('./place');

function setup() {
  const base = practice();
  const root = path.join(base, 'notes');
  fs.mkdirSync(path.join(root, 'trips'), { recursive: true });
  fs.mkdirSync(path.join(root, 'node_modules'));
  fs.mkdirSync(path.join(base, 'notes-private'));
  fs.writeFileSync(path.join(base, 'outside.txt'), 'outside');
  fs.writeFileSync(path.join(base, 'notes-private', 'x.txt'), 'outside too');
  fs.writeFileSync(path.join(root, 'todo.md'), 'milk\nbread\neggs\n');
  fs.writeFileSync(path.join(root, 'windows.txt'), 'one\r\ntwo\r\nthree\r\n');
  fs.writeFileSync(path.join(root, 'trips', 'japan.md'), 'Kyoto in spring\nBook the train to Osaka\n');
  fs.writeFileSync(path.join(root, '.env'), 'KEY=1');
  fs.writeFileSync(path.join(root, 'spotify-token.json'), '{}');
  fs.writeFileSync(path.join(root, 'picture.png'), Buffer.from([137, 80, 0, 0, 1]));
  fs.writeFileSync(path.join(root, 'node_modules', 'big.js'), 'milk');
  fs.symlinkSync(path.join(base, 'notes-private'), path.join(root, 'shortcut'), 'junction');
  return { base, root, f: new Files(root) };
}
const no = (fn, why) => assert.throws(fn, (e) => e instanceof Refused && (!why || why.test(e.message)));

test('nothing leads out of the folder', () => {
  const { base, f } = setup();
  for (const p of ['../outside.txt', '..', 'trips/../../outside.txt', '..\\outside.txt', path.join(base, 'outside.txt'), '../notes-private/x.txt', 'C:\\Windows\\win.ini', '\\\\server\\share\\x', '/etc/passwd', 'C:x.txt']) {
    no(() => f.read(p)); no(() => f.planCreate(p + '.new', 'x')); no(() => f.list(p));
  }
});
test('a link inside the folder cannot lead out either', () => {
  const { base, f } = setup();
  no(() => f.read('shortcut/x.txt'), /outside/);
  no(() => f.list('shortcut'), /outside/);
  no(() => f.planCreate('shortcut/new.txt', 'x'), /outside/);
  assert.ok(!f.list('').includes('shortcut'));
  assert.equal(f.search('outside'), 'Nothing found.');
  assert.equal(fs.existsSync(path.join(base, 'notes-private', 'new.txt')), false);
});
test('a link put there after you said yes is caught too', () => {
  const { base, root, f } = setup();
  const plan = f.planCreate('later/new.txt', 'x');
  fs.symlinkSync(path.join(base, 'notes-private'), path.join(root, 'later'), 'junction');
  no(() => f.apply(plan), /outside/);
  assert.equal(fs.existsSync(path.join(base, 'notes-private', 'new.txt')), false);
});
test('passwords and keys stay closed and hidden', () => {
  const { f } = setup();
  for (const p of ['.env', '.env.local', 'spotify-token.json', 'my passwords.txt', 'id_rsa', 'server.pem', 'vault.kdbx', 'client_secret.json']) no(() => f.place(p, { mustExist: false }), /passwords or keys/);
  assert.ok(!/env|token/.test(f.list('')));
  f.place('tokenizer.md', { mustExist: false }); f.place('secretary.md', { mustExist: false });
});
test('odd names are refused', () => {
  const { f } = setup();
  for (const p of ['todo.md:hidden', 'con', 'nul.txt', 'a?.txt', 'end.']) no(() => f.planCreate(p, 'x'));
});
test('it lists, reads and searches', () => {
  const { f } = setup();
  assert.match(f.list(''), /^trips\/\n/);
  assert.ok(!f.list('').includes('node_modules'));
  assert.equal(f.read('todo.md'), 'milk\nbread\neggs\n');
  assert.match(f.search('osaka'), /trips\/japan\.md:2: Book the train to Osaka/);
  assert.match(f.search('japan'), /trips\/japan\.md {2}\(name\)/);
  assert.equal(f.search('milk').split('\n').length, 1);
  assert.match(f.search('train to Osaka', 'trips/japan.md'), /^trips\/japan\.md:2: Book the train/);
  assert.equal(f.search('milk', 'trips'), 'Nothing found.');
  assert.match(f.search('train to osaka money'), /^trips\/japan\.md:2: Book the train/);
  assert.match(f.matching('Which trains should I be booking?'), /Book the train/);
  assert.equal(f.matching('what is this about?'), '');
  assert.equal(f.matching('the KEY in .env'), '');
  no(() => f.read('picture.png'), /not a text file/);
  no(() => f.read('missing.md'), /There is no/);
  no(() => f.read('trips'), /folder/);
});
test('the names the AI gets leave out secrets and links', () => {
  const { f } = setup();
  assert.deepEqual(f.names().split('\n'), ['picture.png', 'todo.md', 'windows.txt', 'trips/japan.md']);
  assert.match(f.names(2), /and more/);
});
test('the best files for a question come along, long ones only in part', () => {
  const { root, f } = setup();
  assert.match(f.nearby('When is my train?'), /^--- trips\/japan\.md\nKyoto in spring\nBook the train/);
  fs.writeFileSync(path.join(root, 'diary.txt'), Array.from({ length: 900 }, (_, i) => (i === 500 ? 'the dentist is at nine' : `line ${i}`)).join('\n'));
  const near = f.nearby('when is the dentist');
  assert.match(near, /line 499\nthe dentist is at nine\nline 501/);
  assert.ok(near.length < 2000 && !near.includes('line 700'));
  assert.equal(f.nearby('the KEY in .env'), '');
});
test('it says so when a folder is too big to search whole', () => {
  const { root } = setup();
  assert.match(new Files(root, { mostFiles: 2 }).search('zebra'), /^Nothing found\.\n\(only the first 2 files/);
  assert.equal(new Files(root).search('zebra'), 'Nothing found.');
});
test('long files come in parts', () => {
  const { root, f } = setup();
  fs.writeFileSync(path.join(root, 'long.txt'), 'a'.repeat(7000) + 'THE END');
  assert.match(f.read('long.txt'), /^\[part 1 of 2\]/);
  assert.match(f.read('long.txt', 2), /THE END$/);
  assert.match(f.read('long.txt', 99), /^\[part 2 of 2\]/);
});
test('planning a change writes nothing', () => {
  const { root, f } = setup();
  f.planCreate('new.md', 'hello'); f.planEdit('todo.md', 'milk', 'oat milk');
  assert.equal(fs.existsSync(path.join(root, 'new.md')), false);
  assert.equal(fs.readFileSync(path.join(root, 'todo.md'), 'utf8'), 'milk\nbread\neggs\n');
});
test('an edit changes only its own piece and keeps Windows line endings', () => {
  const { root, f } = setup();
  f.apply(f.planEdit('windows.txt', 'one\ntwo', 'one\n2'));
  assert.equal(fs.readFileSync(path.join(root, 'windows.txt'), 'utf8'), 'one\r\n2\r\nthree\r\n');
  no(() => f.planEdit('todo.md', 'e', 'x'), /more than once/);
  no(() => f.planEdit('todo.md', 'cheese', 'x'), /not in the file/);
});
test('text with dollar signs is written exactly', () => {
  const { root, f } = setup();
  f.apply(f.planEdit('todo.md', 'milk', "$& $1 $' milk"));
  assert.equal(fs.readFileSync(path.join(root, 'todo.md'), 'utf8'), "$& $1 $' milk\nbread\neggs\n");
});
test('a file you changed meanwhile is left alone', () => {
  const { root, f } = setup();
  const edit = f.planEdit('todo.md', 'milk', 'tea'), create = f.planCreate('new.md', 'mine');
  fs.writeFileSync(path.join(root, 'todo.md'), 'milk and my new line\n');
  fs.writeFileSync(path.join(root, 'new.md'), 'yours');
  no(() => f.apply(edit), /changed in the meantime/);
  assert.throws(() => f.apply(create));
  assert.equal(fs.readFileSync(path.join(root, 'todo.md'), 'utf8'), 'milk and my new line\n');
  assert.equal(fs.readFileSync(path.join(root, 'new.md'), 'utf8'), 'yours');
});
test('letters it cannot keep are refused instead of damaged', () => {
  const { root, f } = setup();
  fs.writeFileSync(path.join(root, 'old.txt'), Buffer.from([0x63, 0x61, 0x66, 0xe9]));
  no(() => f.planEdit('old.txt', 'caf', 'x'), /cannot keep safe/);
});
test('whole drives, your home and Windows are too wide', () => {
  for (const p of ['C:\\', 'D:\\', os.homedir(), path.dirname(os.homedir()), 'C:\\Windows', 'C:\\Windows\\System32', 'C:\\Program Files', path.join(os.homedir(), 'AppData', 'Roaming')]) assert.equal(tooWide(p), true, p);
  assert.equal(tooWide(path.join(os.homedir(), 'Documents')), false);
});
test('the difference shows what goes and what comes', () => {
  assert.deepEqual(diff('a\nb\nc\nd\ne\nf', 'a\nb\nc\nX\ne\nf'), [['…', ''], [' ', 'b'], [' ', 'c'], ['-', 'd'], ['+', 'X'], [' ', 'e'], [' ', 'f']]);
  assert.deepEqual(diff('', 'new'), [['+', 'new']]);
});
test('no function in the program is written twice (the second would silently win)', () => {
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'src'))) {
    const names = [...fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8').matchAll(/^ {2}(?:async )?\*?([a-zA-Z]+)\(.*\) \{/gm)].map((m) => m[1]).filter((n) => !['if', 'for', 'while', 'switch'].includes(n));
    assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), [], f);
  }
});
