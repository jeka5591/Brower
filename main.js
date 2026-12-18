const {
  app,
  BrowserWindow,
  WebContentsView,
  ipcMain,
  session,
  Menu,
  nativeTheme,
  shell,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { destination, webURL } = require('./navigation');

const BAR = 94;
const APP_ID = 'dev.kivox.browser';
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
let downloadLayer;
let window,
  active,
  overlay = false;
let serial = 0;
const tabs = new Map();
const current = () => tabs.get(active);

function updateDesktopIcon() {
  const shortcut = path.join(app.getPath('desktop'), 'Kivox.lnk');
  const exists = fs.existsSync(shortcut);
  if (exists) {
    const old = shell.readShortcutLink(shortcut);
    if (path.basename(old.target).toLowerCase() !== 'kivox.exe') {
      return 'Ярлык Kivox занят другой программой.';
    }
  }
  const icon = path.join(process.resourcesPath, 'Kivox.ico');
  const ok = shell.writeShortcutLink(shortcut, exists ? 'update' : 'create', {
    target: process.execPath,
    cwd: path.dirname(process.execPath),
    icon,
    iconIndex: 0,
    appUserModelId: APP_ID,
  });
  return ok ? 'Ярлык Kivox на рабочем столе обновлён.' : 'Не удалось сохранить ярлык.';
}

ipcMain.handle('desktopIcon', (event) => {
  if (
    !app.isPackaged ||
    process.platform !== 'win32' ||
    event.sender !== window?.webContents ||
    event.senderFrame !== window.webContents.mainFrame
  )
    return;
  try {
    return updateDesktopIcon();
  } catch {
    return 'Не удалось обновить ярлык Kivox на рабочем столе.';
  }
});
const downloads = new Map();
let downloadId = 0,
  downloadTimer;

function sendDownloads() {
  clearTimeout(downloadTimer);
  downloadTimer = null;
  if (!window || window.isDestroyed()) return;
  const list = [...downloads.values()].reverse().map(({ info }) => info);
  window.webContents.send('downloads', list);
  downloadLayer?.webContents.send('downloads', list);
}

// Native site views paint above the shell DOM. Keep the site attached and
// put a transparent, local-only view above it for the downloads popover.
function showDownloads() {
  if (downloadLayer) return;
  const layer = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
      contextIsolation: true,
    },
  });
  downloadLayer = layer;
  layer.setBackgroundColor('#00000000');
  layer.webContents.on('will-navigate', (event) => event.preventDefault());
  layer.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.contentView.addChildView(layer);
  fitPage();
  layer.webContents
    .loadFile(path.join(__dirname, 'ui/downloads.html'), {
      query: { theme: nativeTheme.themeSource },
    })
    .then(() => {
      if (downloadLayer !== layer) return;
      sendDownloads();
      layer.webContents.focus();
    })
    .catch(() => {
      if (downloadLayer === layer) hideDownloads();
    });
}

function hideDownloads() {
  if (!downloadLayer) return;
  const layer = downloadLayer;
  downloadLayer = null;
  window.contentView.removeChildView(layer);
  layer.webContents.close();
  (current()?.view?.webContents ?? window.webContents).focus();
}

function trackDownload(_event, item) {
  const info = { id: ++downloadId, name: item.getFilename(), state: 'progressing' };
  const entry = { info, item };
  downloads.set(info.id, entry);
  function update(_event, state) {
    Object.assign(info, {
      state,
      received: item.getReceivedBytes(),
      total: item.getTotalBytes(),
      paused: item.isPaused(),
      resumable: item.canResume(),
    });
    if (!downloadTimer) downloadTimer = setTimeout(sendDownloads, 180);
  }
  item.on('updated', update);
  item.once('done', (event, state) => {
    update(event, state);
    entry.item = null;
    entry.path = item.getSavePath();
    if (entry.path) info.name = path.basename(entry.path);
    info.done = true;
    sendDownloads();
  });
  update(null, 'progressing');
  sendDownloads();
}

function controlDownload({ id, command }) {
  const entry = downloads.get(id);
  if (!entry) return;
  const { item, info } = entry;
  if (item) {
    if (command === 'pause') item.pause();
    if (command === 'resume' && item.canResume()) item.resume();
    if (command === 'cancel') {
      item.cancel();
      return;
    }
    info.paused = item.isPaused();
    info.resumable = item.canResume();
  } else if (command === 'reveal' && info.state === 'completed' && entry.path) {
    shell.showItemInFolder(entry.path);
  } else if (command === 'remove') downloads.delete(id);
  sendDownloads();
}

function send() {
  if (!window || window.isDestroyed()) return;
  window.webContents.send(
    'tabs',
    [...tabs].map(([id, tab]) => ({
      id,
      active: id === active,
      title: tab.title,
      url: tab.url,
      back: !!tab.view?.webContents.navigationHistory.canGoBack(),
      forward: !!tab.view?.webContents.navigationHistory.canGoForward(),
      error: tab.error,
    })),
  );
}

function fitPage() {
  const [width, height] = window.getContentSize();
  current()?.view?.setBounds({ x: 0, y: BAR, width, height: Math.max(1, height - BAR) });
  downloadLayer?.setBounds({ x: 0, y: 0, width, height });
}

function layout() {
  if (!window) return;
  const view = !overlay && !current()?.error ? current()?.view : null;
  const old = window.contentView.children.find((child) => child !== downloadLayer);
  if (old !== view) {
    if (old) window.contentView.removeChildView(old);
    if (view) window.contentView.addChildView(view, 0);
    fitPage();
  }
  send();
}

function newTab(url) {
  active = ++serial;
  tabs.set(active, { title: 'Новая вкладка', url: '', view: null, error: '' });
  if (url) visit(url);
  else layout();
}

function closeTab(id) {
  const tab = tabs.get(id);
  if (!tab) return;
  const ids = [...tabs.keys()],
    index = ids.indexOf(id);
  tabs.delete(id);
  if (active === id) active = ids[index + 1] ?? ids[index - 1];
  if (!tabs.size) newTab();
  else layout();
  tab.view?.webContents.close();
}

function visit(url) {
  if (!webURL(url)) return;
  const tab = current();
  tab.error = '';
  if (!tab.view) {
    tab.view = new WebContentsView({
      webPreferences: {
        partition: 'persist:kivox-web',
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    const wc = tab.view.webContents;
    for (const event of ['will-navigate', 'will-redirect']) {
      wc.on(event, (e, target) => {
        if (!webURL(target)) e.preventDefault();
      });
    }
    wc.setWindowOpenHandler(({ url }) => {
      if (webURL(url)) newTab(url);
      return { action: 'deny' };
    });
    wc.on('page-title-updated', (_, title) => {
      tab.title = title;
      send();
    });
    for (const event of ['did-navigate', 'did-navigate-in-page']) {
      wc.on(event, () => {
        tab.url = wc.getURL();
        send();
      });
    }
    wc.on('did-fail-load', (_, code, description, failedURL, mainFrame) => {
      if (mainFrame && code !== -3) {
        tab.error = description;
        tab.url = failedURL;
        layout();
      }
    });
    wc.on('before-input-event', shortcuts);
  }
  tab.url = url;
  tab.title = new URL(url).hostname;
  layout();
  tab.view.webContents.loadURL(url).catch(() => {});
}

function shortcuts(event, input) {
  if (input.type !== 'keyDown' || !(input.control || input.meta)) return;
  const key = input.key.toLowerCase();
  if (!['t', 'w', 'l', 'r'].includes(key)) return;
  event.preventDefault();
  if (key === 't') newTab();
  if (key === 'w') closeTab(active);
  if (key === 'l') {
    window.webContents.focus();
    window.webContents.send('address');
  }
  if (key === 'r') reload();
}
function reload() {
  if (current().error) visit(current().url);
  else current().view?.webContents.reload();
}

ipcMain.on('action', (event, name, data) => {
  if (
    downloadLayer &&
    event.sender === downloadLayer.webContents &&
    event.senderFrame === event.sender.mainFrame
  ) {
    if (name === 'download') controlDownload(data);
    if (name === 'dismissDownloads') hideDownloads();
    return;
  }
  if (
    !window ||
    event.sender !== window.webContents ||
    event.senderFrame !== window.webContents.mainFrame
  )
    return;
  const history = current()?.view?.webContents.navigationHistory;
  switch (name) {
    case 'state':
      send();
      sendDownloads();
      break;
    case 'downloads':
      showDownloads();
      break;
    case 'theme':
      nativeTheme.themeSource = data === 'white' ? 'light' : 'dark';
      window.setBackgroundColor(data === 'white' ? '#ffffff' : '#000000');
      break;
    case 'new':
      newTab();
      break;
    case 'close':
      closeTab(data);
      break;
    case 'select':
      if (tabs.has(data)) {
        active = data;
        layout();
      }
      break;
    case 'overlay':
      overlay = data === true;
      layout();
      break;
    case 'back':
      if (history?.canGoBack()) {
        current().error = '';
        layout();
        history.goBack();
      }
      break;
    case 'forward':
      if (history?.canGoForward()) {
        current().error = '';
        layout();
        history.goForward();
      }
      break;
    case 'reload':
      reload();
      break;
    case 'home': {
      const tab = current(),
        view = tab.view;
      Object.assign(tab, { view: null, url: '', title: 'Новая вкладка', error: '' });
      layout();
      view?.webContents.close();
      break;
    }
    case 'visit':
      if (typeof data?.text === 'string') visit(destination(data.text, data.engine, data.searchOnly));
      break;
  }
});

function launch() {
  Menu.setApplicationMenu(null);
  window = new BrowserWindow({
    width: 1260,
    height: 840,
    minWidth: 650,
    minHeight: 470,
    title: 'Kivox',
    icon:
      process.platform === 'win32' && app.isPackaged
        ? path.join(process.resourcesPath, 'Kivox.ico')
        : path.join(__dirname, 'assets/icon.png'),
    backgroundColor: '#000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
      contextIsolation: true,
      additionalArguments:
        app.isPackaged && process.platform === 'win32' ? ['--kivox-desktop-icon'] : [],
    },
  });
  window.webContents.on('will-navigate', (e) => e.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('before-input-event', shortcuts);
  window.on('resize', fitPage);
  overlay = false;
  newTab();
  window.loadFile(path.join(__dirname, 'ui/index.html'));
  window.on('closed', () => {
    window = null;
    downloadLayer?.webContents.close();
    downloadLayer = null;
    for (const tab of tabs.values()) tab.view?.webContents.close();
    tabs.clear();
  });
}
app.whenReady().then(() => {
  const sites = session.fromPartition('persist:kivox-web');
  sites.on('will-download', trackDownload);
  sites.setPermissionRequestHandler((_wc, _p, reply) => reply(false));
  sites.setPermissionCheckHandler(() => false);
  launch();
  app.on('activate', () => {
    if (!window) launch();
  });
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
