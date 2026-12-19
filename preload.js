const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('kivox', {
  translation: (command, data) => ipcRenderer.invoke('translation', command, data),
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
  passwords: (command, id) => ipcRenderer.invoke('passwords', command, id),
  library: (action, data) => ipcRenderer.invoke('library', action, data),
});

// The shell outlives transient panels. Only its main process can start a worker.
let translator;
ipcRenderer.on('bergamot', (_, { id, name, args, packaged }) => {
  if (name === 'stop') {
    translator?.terminate();
    translator = null;
    return;
  }
  const fail = () => ipcRenderer.send('bergamot-result', { id, error: true });
  try {
    if (name === 'initialize') {
      const root = packaged ? 'vendor' : 'node_modules';
      translator = new Worker(
        '../' + root + '/@browsermt/bergamot-translator/worker/translator-worker.js',
      );
      translator.onmessage = ({ data }) => ipcRenderer.send('bergamot-result', data);
    }
    translator.onerror = fail;
    const files = name === 'loadTranslationModel' && args[1];
    const transfer = files ? [files.model, files.shortlist, ...files.vocabs] : [];
    translator.postMessage({ id, name, args }, transfer);
  } catch {
    fail();
  }
});
