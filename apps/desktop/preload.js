// Jedyne, co strona gry może zrobić z komputerem: ekran i wyjście. Reszta zostaje zamknięta.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('strobeDesktop', {
  get: () => ipcRenderer.invoke('screen:get'),
  set: (patch) => ipcRenderer.invoke('screen:set', patch),
  onChange: (cb) => ipcRenderer.on('screen:changed', (_e, state) => cb(state)),
  quit: () => ipcRenderer.send('app:quit'),
});
