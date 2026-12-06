const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('solo', {
  call: (name, ...args) => ipcRenderer.invoke('solo', name, args),
  on: cb => ipcRenderer.on('solo:event', (_e, ev) => cb(ev)),
});
