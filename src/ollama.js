// Talks to Ollama on this computer only. The address is a constant on purpose.
const { spawn } = require('child_process');

const HOST = 'http://127.0.0.1:11434';
const PREFERRED = ['qwen3:8b', 'qwen3:14b', 'qwen3:4b'];
const MEMORY = 16384;              // tokens the model can hold at once; Ollama's own default is too small for files

class BrainError extends Error { constructor(code) { super(code); this.code = code; } }       // offline, nomodel, notools, failed
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function running() {
  try { return (await fetch(HOST + '/api/version', { signal: AbortSignal.timeout(1500) })).ok; } catch (_) { return false; }
}

let starting = null;
function ensureRunning() {
  if (!starting) {
    starting = (async () => {
      if (await running()) return true;
      const child = spawn('ollama', ['serve'], { windowsHide: true, detached: true, stdio: 'ignore' });
      child.on('error', () => {});
      child.unref();
      for (let i = 0; i < 20; i++) { await wait(500); if (await running()) return true; }
      return false;
    })().finally(() => { starting = null; });
  }
  return starting;
}

async function models() {
  const res = await fetch(HOST + '/api/tags', { signal: AbortSignal.timeout(4000) });
  return ((await res.json()).models || []).map((m) => m.name);
}

function pick(wanted, have) {
  if (wanted && have.includes(wanted)) return wanted;
  return PREFERRED.find((m) => have.includes(m)) || have[0] || null;
}

// one answer, handed over in pieces as it is written; resolves to { content, tool_calls }
async function chat({ model: wanted, messages, tools, onText = () => {}, signal }) {
  if (!(await ensureRunning())) throw new BrainError('offline');
  const model = pick(wanted, await models());
  if (!model) throw new BrainError('nomodel');
  const res = await fetch(HOST + '/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
    body: JSON.stringify({ model, messages, tools, stream: true, think: false, keep_alive: '10m', options: { num_ctx: MEMORY, temperature: 0.2 } })
  });
  if (!res.ok) {
    const why = await res.text().catch(() => '');
    throw new BrainError(/does not support tools/i.test(why) ? 'notools' : res.status === 404 ? 'nomodel' : 'failed');
  }
  const out = { content: '', tool_calls: [] };
  let rest = '';
  const decoder = new TextDecoder();
  const take = (line) => {
    if (!line.trim()) return;
    const m = JSON.parse(line);
    if (m.error) throw new BrainError('failed');
    if (m.message && m.message.content) { out.content += m.message.content; onText(m.message.content); }
    if (m.message && m.message.tool_calls) out.tool_calls.push(...m.message.tool_calls);
  };
  for await (const chunk of res.body) {
    rest += decoder.decode(chunk, { stream: true });
    const lines = rest.split('\n');
    rest = lines.pop();
    lines.forEach(take);
  }
  take(rest);
  out.content = out.content.replace(/<think>[\s\S]*?(<\/think>|$)/gi, '');
  return out;
}

module.exports = { chat, models, pick, ensureRunning, BrainError };
