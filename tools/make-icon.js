// Draws assets/icon.png from assets/icon.svg. Run: npx electron tools/make-icon.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
app.whenReady().then(async () => {
  const dir = path.join(__dirname, '..', 'assets');
  const svg = fs.readFileSync(path.join(dir, 'icon.svg'), 'utf8');
  const win = new BrowserWindow({ width: 512, height: 512, show: false, frame: false, transparent: true, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<body></body>'));
  const url = await win.webContents.executeJavaScript(`new Promise((ok, no) => { const i = new Image(); i.onerror = no; i.onload = () => {
    const c = document.createElement('canvas'); c.width = c.height = 512; c.getContext('2d').drawImage(i, 0, 0, 512, 512); ok(c.toDataURL('image/png')); };
    i.src = 'data:image/svg+xml;charset=utf-8,' + ${JSON.stringify(encodeURIComponent(svg))}; })`);
  fs.writeFileSync(path.join(dir, 'icon.png'), Buffer.from(url.split(',')[1], 'base64'));
  app.quit();
}).catch((e) => { console.error(e); app.exit(1); });
