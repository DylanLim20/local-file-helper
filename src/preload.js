const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('helper', {
  state: () => ipcRenderer.invoke('state'),
  chooseFolder: () => ipcRenderer.invoke('choose-folder'),
  setModel: (m) => ipcRenderer.invoke('set-model', String(m)),
  send: (text) => ipcRenderer.send('send', String(text)),
  stop: () => ipcRenderer.send('stop'),
  answer: (id, yes) => ipcRenderer.send('answer', Number(id), yes === true),
  on: (cb) => ipcRenderer.on('event', (_e, event) => cb(event))
});
