const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('kivox', {
  desktopIcon: process.argv.includes('--kivox-desktop-icon')
    ? () => ipcRenderer.invoke('desktopIcon')
    : null,
  action: (name, data) => ipcRenderer.send('action', name, data),
  onTabs: (callback) => ipcRenderer.on('tabs', (_, tabs) => callback(tabs)),
  onDownloads: (callback) => ipcRenderer.on('downloads', (_, list) => callback(list)),
  onAddress: (callback) => ipcRenderer.on('address', () => callback()),
});
