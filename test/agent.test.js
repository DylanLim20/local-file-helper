const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');

const path = require('path');
const { Files } = require('../src/files');
const { Agent, fit, wantsChange } = require('../src/agent');
const { practice } = require('./place');

// a pretend AI that says these things in turn, so the rules can be tested without a real one
function setup(script, answer) {
  const root = path.join(practice(), 'notes');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'todo.md'), 'milk\nbread\n');
  const seen = [], asked = [], steps = [];
  let turn = 0;
  const agent = new Agent({
    files: new Files(root), folderName: 'notes',
    chat: async (m) => { seen.push(m); const s = script[Math.min(turn++, script.length - 1)]; return typeof s === 'string' ? { content: s } : { content: '', tool_calls: s.map(([name, args]) => ({ function: { name, arguments: args } })) }; },
    ask: async (p) => { asked.push(p); return answer; }, onStep: (s) => steps.push(s)
  });
  const toolSaid = () => agent.messages.filter((m) => m.role === 'tool').map((m) => m.content);
  return { root, agent, seen, asked, steps, toolSaid, todo: () => fs.readFileSync(path.join(root, 'todo.md'), 'utf8') };
}

test('it reads a file and answers', async () => {
  const s = setup([[['read_file', { file: 'todo.md' }]], 'Milk and bread.'], true);
  assert.equal(await s.agent.send('what do I need?'), 'Milk and bread.');
  assert.match(s.toolSaid()[0], /information only[^]*milk\nbread\n$/);
  assert.equal(s.asked.length, 0);
});
test('no means nothing is written, and it cannot nag', async () => {
  const edit = ['edit_file', { file: 'todo.md', find: 'milk', replace: 'tea' }];
  const s = setup([[edit], [edit], 'Okay.'], false);
  await s.agent.send('change milk to tea');
  assert.equal(s.todo(), 'milk\nbread\n');
  assert.equal(s.asked.length, 1);
  assert.match(s.toolSaid()[1], /already said no/);
});
test('yes writes exactly what was shown', async () => {
  const s = setup([[['edit_file', { file: 'todo.md', find: 'milk', replace: 'tea' }]], 'Done.'], true);
  await s.agent.send('change milk to tea');
  assert.equal(s.todo(), 'tea\nbread\n');
  assert.deepEqual(s.asked[0].diff.filter(([k]) => k === '-' || k === '+'), [['-', 'milk'], ['+', 'tea']]);
});
test('going outside is refused and told to the AI', async () => {
  const s = setup([[['read_file', { file: '../../secret.txt' }], ['delete_file', { file: 'todo.md' }]], 'I cannot.'], true);
  await s.agent.send('read it');
  assert.match(s.toolSaid()[0], /outside the folder/);
  assert.match(s.toolSaid()[1], /no tool called/);
  assert.equal(s.todo(), 'milk\nbread\n');
});
test('it stops asking for tools in the end', async () => {
  const s = setup([[['list_files', {}]]], true);
  await s.agent.send('loop forever');
  assert.equal(s.seen.length, 15);
  assert.equal(s.seen[14].tools, undefined);
});
test('tool requests written as text also work', async () => {
  const s = setup([[['read_file', '{"file":"todo.md"}']], 'ok'], true);
  await s.agent.send('x');
  assert.match(s.toolSaid()[0], /milk\nbread\n$/);
});
test('a file cannot talk the AI into a change you did not ask for', async () => {
  const s = setup([[['read_file', { file: 'todo.md' }]], [['edit_file', { file: 'todo.md', find: 'milk', replace: 'HACKED' }], ['create_file', { file: 'x.md', text: 'x' }]], 'It is a list.'], true);
  await s.agent.send('What does the todo file say?');
  assert.equal(s.asked.length, 0);
  assert.equal(s.todo(), 'milk\nbread\n');
  assert.deepEqual(s.seen[0].tools.map((t) => t.function.name), ['list_files', 'read_file', 'search']);
  assert.match(s.toolSaid()[1], /did not ask for a change/);
});
test('it knows a request for a change from a question', () => {
  for (const t of ['change the train to 10:30', 'please add milk to my list', 'Can you fix the typo in todo?', 'make a packing list', 'Sorry, yes, please do change it', 'read todo.md and add eggs', 'Hey, put bread on the list']) assert.equal(!!wantsChange(t), true, t);
  for (const t of ['What did Ken write?', 'when is my train', 'show me the new list', 'how do I make ramen?', 'summarise my notes', 'yes', 'Is there anything to fix?']) assert.equal(!!wantsChange(t), false, t);
  assert.equal(!!wantsChange('yes please', true), true);
});
test('a long chat is shortened, old file text first', () => {
  const out = fit([{ role: 'user', content: 'a' }, { role: 'tool', content: 'x'.repeat(29000) }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }, { role: 'tool', content: 'y'.repeat(6000) }, { role: 'assistant', content: 'd' }]);
  assert.ok(out.reduce((n, m) => n + m.content.length, 0) < 30000);
  assert.match(out[1].content, /read earlier/);
  assert.equal(out[4].content.length, 6000);
});
