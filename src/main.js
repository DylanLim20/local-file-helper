// Local File Helper: ask about the files in one folder. The AI is Ollama on this computer; nothing is sent anywhere else.
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const { Settings } = require('./settings');
const { Files, Refused } = require('./files');
const { Agent } = require('./agent');
const ollama = require('./ollama');
const { openLink } = require('./link');

// run from the project folder, everything it keeps stays inside that folder
if (process.env.LFH_DATA) app.setPath('userData', path.resolve(process.env.LFH_DATA));
else if (!app.isPackaged) app.setPath('userData', path.join(__dirname, '..', 'data', 'app'));

if (!app.requestSingleInstanceLock()) app.quit();
app.setAppUserModelId('com.dylanlim.localfilehelper');

let settings, win, link, agent = null, working = null, nextCard = 1;
const cards = new Map();           // questions waiting for your yes or no

const tell = (event) => { if (win && !win.isDestroyed()) win.webContents.send('event', event); };
const mine = (e) => win && !win.isDestroyed() && e.sender === win.webContents;

function openFolder(folder) {
  const files = new Files(folder);
  agent = new Agent({
    files, folderName: path.basename(files.root),
    chat: (m) => ollama.chat({ ...m, model: settings.get('model') }),
    ask: (plan) => new Promise((resolve) => {
      const id = nextCard++;
      cards.set(id, resolve);
      tell({ type: 'ask', id, plan });
      if (win.isMinimized()) win.restore();
      win.show();
      win.flashFrame(!win.isFocused());
    }),
    onStep: (step) => tell({ type: 'step', step }),
    onText: (text) => tell({ type: 'text', text })
  });
  settings.set('folder', files.root);
}

async function state() {
  let have = null;
  try { have = await ollama.models(); } catch (_) { /* Ollama is closed */ }
  return { folder: agent ? agent.files.root : '', name: agent ? agent.folderName : '', model: settings.get('model'), models: have, busy: !!working };
}

function noToAll() { for (const [id, resolve] of cards) { resolve(false); tell({ type: 'answered', id, yes: false }); } cards.clear(); }

// one question at a time, from the window or from another app
async function run(question, { short = false } = {}) {
  const text = String(question || '').trim();
  if (!text) return { error: 'empty' };
  if (!agent) return { error: 'nofolder' };
  if (working) return { error: 'busy' };
  working = new AbortController();
  tell({ type: 'start', question: text });
  let out;
  try {
    out = { answer: await agent.send(text, { signal: working.signal, short }) };
  } catch (e) {
    out = { error: e && e.name === 'AbortError' ? 'stopped' : (e && e.code && /^[a-z]+$/.test(e.code) ? e.code : 'failed') };
  }
  working = null;
  noToAll();
  tell({ type: 'end', ...out });
  return out;
}

ipcMain.handle('state', (e) => (mine(e) ? state() : null));
ipcMain.handle('set-model', (e, m) => { if (mine(e)) settings.set('model', m); return state(); });
ipcMain.handle('choose-folder', async (e) => {
  if (!mine(e) || working) return null;
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'], defaultPath: settings.get('folder') || undefined });
  if (r.canceled || !r.filePaths[0]) return null;
  try { openFolder(r.filePaths[0]); } catch (err) { return { ...(await state()), problem: err instanceof Refused ? err.message : 'That folder cannot be opened.' }; }
  return { ...(await state()), changed: true };
});
ipcMain.on('send', (e, text) => { if (mine(e)) run(text); });
ipcMain.on('stop', (e) => { if (mine(e) && working) { working.abort(); noToAll(); } });
ipcMain.on('answer', (e, id, yes) => {
  if (!mine(e) || !cards.has(id)) return;
  const resolve = cards.get(id);
  cards.delete(id);
  tell({ type: 'answered', id, yes });
  resolve(yes);
});

function showWindow() { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }

app.on('second-instance', () => { if (win) showWindow(); });
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => { if (link) link.close(); });
app.on('web-contents-created', (_e, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (e) => e.preventDefault());
});

app.whenReady().then(async () => {
  settings = new Settings(app.getPath('userData'));
  if (settings.get('folder')) { try { openFolder(settings.get('folder')); } catch (_) { /* moved or gone: choose again */ } }
  win = new BrowserWindow({
    width: 760, height: 680, minWidth: 460, minHeight: 420, show: false, autoHideMenuBar: true, title: 'Local File Helper',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.removeMenu();
  win.once('ready-to-show', () => win.show());
  win.on('focus', () => win.flashFrame(false));
  win.on('closed', () => { if (working) working.abort(); });
  win.loadFile(path.join(__dirname, '..', 'ui', 'index.html'));
  ollama.ensureRunning().catch(() => {});
  link = await openLink({
    name: 'local-file-helper', title: 'Local File Helper', version: app.getVersion(),
    routes: {
      'POST /ask': async (body) => { const r = await run(body.question, { short: true }); if (r.error === 'nofolder') showWindow(); return r; },
      'POST /show': () => { showWindow(); return { ok: true }; }
    }
  }).catch(() => null);
});
