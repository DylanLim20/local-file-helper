// Lets another app on this computer (Orca, for example) use this one.
//
// How it stays private:
//  - it only listens on 127.0.0.1, so nothing outside this computer can reach it
//  - every start makes a new secret code, written to a file in your own home folder; without it every request is refused
//  - anything sent by a web page carries an Origin line, and those are always refused
//
// The file: <home>/.desk-helpers/<name>.json  { name, title, version, port, token, pid }
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const FOLDER = path.join(os.homedir(), '.desk-helpers');
const MAX_BODY = 64 * 1024;

function sameSecret(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const parts = [];
    req.on('data', (d) => { size += d.length; if (size > MAX_BODY) { reject(new Error('too big')); req.destroy(); } else parts.push(d); });
    req.on('end', () => {
      const text = Buffer.concat(parts).toString('utf8');
      if (!text) { resolve({}); return; }
      try { const v = JSON.parse(text); resolve(v && typeof v === 'object' ? v : {}); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

// routes: { 'POST /snip': async (body) => result }
async function openLink({ name, title, version, routes, folder = FOLDER }) {
  const token = crypto.randomBytes(24).toString('hex');
  let port = 0;
  const server = http.createServer(async (req, res) => {
    const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); };
    if (req.headers.origin || req.headers.host !== `127.0.0.1:${port}`) { send(403, { error: 'refused' }); return; }
    if (!sameSecret(req.headers.authorization || '', `Bearer ${token}`)) { send(401, { error: 'refused' }); return; }
    if (req.method === 'GET' && req.url === '/hello') { send(200, { name, title, version }); return; }
    const route = routes[`${req.method} ${req.url}`];
    if (!route) { send(404, { error: 'unknown' }); return; }
    let body;
    try { body = await readBody(req); } catch (_) { if (!res.destroyed) send(400, { error: 'unreadable' }); return; }
    try { send(200, await route(body)); } catch (e) { send(500, { error: (e && e.code) || 'failed' }); }
  });
  server.requestTimeout = 0;                       // a snip waits for you to drag the box
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  port = server.address().port;

  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `${name}.json`);
  fs.writeFileSync(file, JSON.stringify({ name, title, version, port, token, pid: process.pid }), { mode: 0o600 });

  return {
    port, token, file,
    close() {
      try { if (JSON.parse(fs.readFileSync(file, 'utf8')).token === token) fs.unlinkSync(file); } catch (_) { /* already gone */ }
      server.close();
      server.closeAllConnections();
    }
  };
}

module.exports = { openLink, FOLDER };
