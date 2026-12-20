const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('kivox', {
  onIconStatus: (callback) => ipcRenderer.on('iconStatus', (_, value) => callback(value)),
  action: (name, data) => ipcRenderer.send('action', name, data),
  onTabs: (callback) => ipcRenderer.on('tabs', (_, tabs) => callback(tabs)),
  onDownloads: (callback) => ipcRenderer.on('downloads', (_, list) => callback(list)),
  onAddress: (callback) => ipcRenderer.on('address', () => callback()),
  onUpdate: (callback) => ipcRenderer.on('updateStatus', (_, state) => callback(state)),
  onLeaving: (callback) => ipcRenderer.on('leaving', () => callback()),
  onPanel: (callback) => ipcRenderer.on('panel', (_, state) => callback(state)),
  onWindow: (callback) => ipcRenderer.on('windowState', (_, expanded) => callback(expanded)),
  onAppearance: (callback) => ipcRenderer.on('appearance', (_, prefs) => callback(prefs)),
  onTour: (callback) => ipcRenderer.on('tour', () => callback()),
  onVaultLock: (callback) => ipcRenderer.on('vaultLock', () => callback()),
  passwords: (command, id) => ipcRenderer.invoke('passwords', command, id),
  library: (action, data) => ipcRenderer.invoke('library', action, data),
});
