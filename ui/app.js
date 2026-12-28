const $ = (id) => document.getElementById(id);
const log = $('log');
let state = null, answer = null, raw = '', wait = null;

const PROBLEMS = {
  offline: 'Ollama is not running', nomodel: 'Ollama has no model', notools: 'This model cannot use files. Choose another one.',
  failed: 'That did not work', nofolder: 'No folder chosen', stopped: 'Stopped'
};
const ICONS = {
  list: 'M3 5h14M3 10h14M3 15h14', read: 'M5 2.5h7l3.5 3.5v11.5H5zM12 2.5V6h3.5', search: 'M8.5 14a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11zM12.5 12.5L17 17',
  create: 'M10 4v12M4 10h12', edit: 'M4 16l1-4 8.5-8.5 3 3L8 15z', refused: 'M10 17.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15zM4.8 4.8l10.4 10.4'
};
const STEPS = { list: (w) => (w ? `Looked in ${w}` : 'Looked in the folder'), read: (w) => `Read ${w}`, search: (w) => `Searched “${w}”`, create: (w) => `Made ${w}`, edit: (w) => `Changed ${w}`, refused: (w) => w };

function make(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
function icon(d) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  s.setAttribute('viewBox', '0 0 20 20'); s.setAttribute('width', '15'); s.setAttribute('height', '15'); p.setAttribute('d', d); s.append(p);
  return s;
}
function add(node) {
  const near = log.scrollHeight - log.scrollTop - log.clientHeight < 90;
  if (wait && node !== wait) log.insertBefore(node, wait); else log.append(node);
  if (near) log.scrollTop = log.scrollHeight;
  return node;
}

// the little markdown models like to write, built as elements so file text can never become code
function inline(to, text) {
  for (const bit of text.split(/(\*\*[^*]+\*\*|`[^`]+`)/)) {
    if (/^\*\*[^*]+\*\*$/.test(bit)) to.append(make('strong', '', bit.slice(2, -2)));
    else if (/^`[^`]+`$/.test(bit)) to.append(make('code', '', bit.slice(1, -1)));
    else if (bit) to.append(bit);
  }
  return to;
}
function write(to, text) {
  const out = [];
  let list = null, code = null;
  for (const line of text.split('\n')) {
    if (/^\s*```/.test(line)) { if (code) code = null; else { const pre = make('pre'); code = make('code'); pre.append(code); out.push(pre); } list = null; continue; }
    if (code) { code.textContent += line + '\n'; continue; }
    const item = /^\s*(?:[-*•]|(\d+)[.)])\s+(.*)$/.exec(line);
    if (item) {
      const tag = item[1] ? 'OL' : 'UL';
      if (!list || list.tagName !== tag) { list = make(tag); if (item[1]) list.start = Number(item[1]); out.push(list); }
      list.append(inline(make('li'), item[2]));
      continue;
    }
    if (!line.trim()) { if (!item) continue; }
    list = null;
    const head = /^#{1,6}\s+(.*)$/.exec(line);
    out.push(inline(make(head ? 'h3' : 'p'), head ? head[1] : line));
  }
  to.replaceChildren(...out);
}

function showState(s) {
  if (!s) return;
  state = s;
  document.body.classList.toggle('empty', !s.folder);
  $('name').textContent = s.name || 'Choose folder';
  $('folder').title = s.folder;
  const list = s.models || [];
  $('model').replaceChildren(...[['', list.length ? 'Automatic' : 'None'], ...list.map((m) => [m, m])].map(([v, t]) => new Option(t, v)));
  $('model').value = list.includes(s.model) ? s.model : '';
  $('model').disabled = !list.length;
  if (s.problem) add(make('p', 'problem', s.problem));
  busy(s.busy);
}
function busy(on) {
  state.busy = on;
  document.body.classList.toggle('busy', on);
  $('folder').disabled = on;
  $('send').setAttribute('aria-label', on ? 'Stop' : 'Send');
  ready();
}
function ready() { $('send').disabled = !state || (!state.busy && (!state.folder || !$('text').value.trim())); }
function grow() { const t = $('text'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 168) + 'px'; }

function card({ id, plan }) {
  const c = make('section', 'card');
  c.dataset.id = id;
  c.append(make('h2', '', plan.kind === 'create' ? `Make ${plan.name}?` : `Change ${plan.name}?`));
  const d = make('div', 'diff');
  d.tabIndex = 0;
  for (const [kind, text] of plan.diff) { const l = make('div', { '+': 'add', '-': 'cut' }[kind] || 'same', text || (kind === '…' ? '' : ' ')); l.dataset.kind = kind; d.append(l); }
  const foot = make('footer'), no = make('button', 'no', 'No'), yes = make('button', 'yes', plan.kind === 'create' ? 'Make it' : 'Change it');
  no.type = yes.type = 'button';
  no.addEventListener('click', () => window.helper.answer(id, false));
  yes.addEventListener('click', () => window.helper.answer(id, true));
  foot.append(no, yes);
  c.append(d, foot);
  add(c);
  log.scrollTop = log.scrollHeight;
  no.focus();                      // so a stray Enter never says yes
}

function handle(e) {
  if (e.type === 'start') {
    add(make('div', 'you', e.question));
    answer = null; raw = '';
    wait = add(make('div', 'wait'));
    log.scrollTop = log.scrollHeight;
    busy(true);
  } else if (e.type === 'step') {
    answer = null; raw = '';
    const s = make('div', `step ${e.step.kind}`);
    s.append(icon(ICONS[e.step.kind]), make('span', '', STEPS[e.step.kind](e.step.what)));
    add(s);
  } else if (e.type === 'text') {
    raw += e.text;
    if (!raw.trim()) return;
    if (!answer) answer = add(make('div', 'answer'));
    const near = log.scrollHeight - log.scrollTop - log.clientHeight < 90;
    write(answer, raw);
    if (near) log.scrollTop = log.scrollHeight;
  } else if (e.type === 'ask') {
    answer = null; raw = '';
    card(e);
  } else if (e.type === 'answered') {
    const c = log.querySelector(`.card[data-id="${e.id}"] footer`);
    if (c) c.replaceChildren(make('p', '', e.yes ? 'Allowed' : 'Not allowed'));
    $('text').focus();
  } else if (e.type === 'end') {
    if (wait) { wait.remove(); wait = null; }
    if (e.error) add(make('p', 'problem', PROBLEMS[e.error] || PROBLEMS.failed));
    busy(false);
    $('text').focus();
  }
}
window.helper.on(handle);

$('ask').addEventListener('submit', (e) => {
  e.preventDefault();
  if (state.busy) { window.helper.stop(); return; }
  const text = $('text').value.trim();
  if (!text || !state.folder) return;
  $('text').value = ''; grow(); ready();
  window.helper.send(text);
});
$('text').addEventListener('input', () => { grow(); ready(); });
$('text').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!state.busy) $('ask').requestSubmit(); } });
$('folder').addEventListener('click', async () => { const s = await window.helper.chooseFolder(); if (s) { if (s.changed) log.replaceChildren(); showState(s); $('text').focus(); } });
$('model').addEventListener('change', async () => showState(await window.helper.setModel($('model').value)));
window.helper.state().then((s) => { showState(s); if (s && s.folder) $('text').focus(); });
