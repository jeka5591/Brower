const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('kivox', {
  action: (name, data) => ipcRenderer.send('action', name, data),
  onTabs: callback => ipcRenderer.on('tabs', (_, tabs) => callback(tabs)),
  onAddress: callback => ipcRenderer.on('address', () => callback())
});
