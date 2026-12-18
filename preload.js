const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('kivox', {
  desktopIcon: process.argv.includes('--kivox-desktop-icon')
    ? () => ipcRenderer.invoke('desktopIcon')
    : null,
  action: (name, data) => ipcRenderer.send('action', name, data),
  onTabs: (callback) => ipcRenderer.on('tabs', (_, tabs) => callback(tabs)),
  onDownloads: (callback) => ipcRenderer.on('downloads', (_, list) => callback(list)),
  onAddress: (callback) => ipcRenderer.on('address', () => callback()),
  onTranslationChanged: (callback) => ipcRenderer.on('translationChanged', () => callback()),
  onPanel: (callback) => ipcRenderer.on('panel', (_, state) => callback(state)),
  onWindow: (callback) => ipcRenderer.on('windowState', (_, expanded) => callback(expanded)),
  onAppearance: (callback) => ipcRenderer.on('appearance', (_, prefs) => callback(prefs)),
  passwords: (command, id) => ipcRenderer.invoke('passwords', command, id),
  library: (action, data) => ipcRenderer.invoke('library', action, data),
});
