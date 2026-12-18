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
const { Library } = require('./library');
const { Updater } = require('./updates');
const { destination, webURL } = require('./navigation');

const BAR = 94;
const APP_ID = 'dev.kivox.browser';
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
let layer, panelName, window, active, library, updater, privateSession;
let serial = 0,
  iconName = 'icon',
  appearance;
let checking = false,
  updateState = { message: 'Проверка обновлений…' };
const windowsIcon = () =>
  path.join(process.resourcesPath, iconName === 'icon' ? 'Kivox.ico' : iconName + '.ico');
function setAppearance(prefs) {
  if (!prefs) return;
  if (appearance?.theme !== prefs.theme) {
    nativeTheme.themeSource = prefs.theme === 'white' ? 'light' : 'dark';
    window.setBackgroundColor(prefs.theme === 'white' ? '#ffffff' : '#000000');
  }
  appearance = prefs;
  const next = ['icon', 'ice', 'prism', 'orbit'].includes(prefs.icon) ? prefs.icon : 'icon';
  if (next !== iconName) {
    iconName = next;
    const file = path.join(__dirname, 'assets', iconName + '.png');
    if (process.platform === 'darwin') app.dock?.setIcon(file);
    else window.setIcon(process.platform === 'win32' && app.isPackaged ? windowsIcon() : file);
  }
}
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
  const icon = windowsIcon();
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
    event.sender !== layer?.webContents ||
    panelName !== 'settings' ||
    event.senderFrame !== event.sender.mainFrame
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
  const list = [...downloads.values()]
    .filter((entry) => entry.private === !!current()?.private)
    .reverse()
    .map(({ info }) => info);
  window.webContents.send('downloads', list);
  if (panelName === 'downloads') layer?.webContents.send('downloads', list);
}

function sendPanel() {
  if (!layer || layer.webContents.isDestroyed()) return;
  layer.webContents.send('panel', {
    name: panelName,
    version: app.getVersion(),
    appearance,
    update: updateState,
  });
}
async function checkUpdates() {
  if (checking || !updater) return;
  checking = true;
  updateState = { message: 'Проверка обновлений…', busy: true };
  sendPanel();
  try {
    const next = await updater.check((version) => {
      updateState = { message: 'Загружается версия ' + version, busy: true };
      sendPanel();
    });
    updateState = next
      ? { message: 'Версия ' + next.version + ' готова к запуску', ready: true }
      : { message: 'Установлена последняя версия' };
  } catch {
    updateState = { message: 'Проверка не удалась. Повторим позже.' };
  } finally {
    checking = false;
    sendPanel();
  }
}

function showPanel(name) {
  if (!['downloads', 'settings', 'history', 'bookmarks'].includes(name) || layer) return;
  panelName = name;
  const view = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
      contextIsolation: true,
      additionalArguments:
        app.isPackaged && process.platform === 'win32' ? ['--kivox-desktop-icon'] : [],
    },
  });
  layer = view;
  view.setBackgroundColor('#00000000');
  const wc = view.webContents;
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('render-process-gone', () => {
    if (layer === view) hidePanel();
  });
  window.contentView.addChildView(view);
  fitPage();
  wc.loadFile(path.join(__dirname, 'ui/panel.html'), {
    query: { panel: name, theme: nativeTheme.themeSource },
  })
    .then(() => {
      if (layer !== view) return;
      sendPanel();
      sendDownloads();
      wc.focus();
    })
    .catch(() => {
      if (layer === view) hidePanel();
    });
}

function hidePanel() {
  if (!layer) return;
  const view = layer;
  layer = null;
  panelName = null;
  window.contentView.removeChildView(view);
  view.webContents.close();
  (current()?.view?.webContents ?? window.webContents).focus();
}

ipcMain.handle('library', (event, action, data) => {
  if (
    !layer ||
    layer.webContents !== event.sender ||
    event.senderFrame !== event.sender.mainFrame ||
    !['history', 'bookmarks'].includes(panelName)
  )
    return [];
  if (action === 'remove' && Number.isSafeInteger(data.id)) library.remove(panelName, data.id);
  if (action === 'clear' && panelName === 'history') library.clearHistory();
  if (action !== 'list') send();
  return library.query(panelName, data);
});

function toggleBookmark() {
  const tab = current();
  if (!tab?.view || tab.error) return;
  const url = tab.view.webContents.getURL();
  if (!webURL(url)) return;
  library.toggle(url, tab.title);
  send();
}

function trackDownload(_event, item) {
  const info = { id: ++downloadId, name: item.getFilename(), state: 'progressing' };
  const entry = { info, item, private: this === privateSession };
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
  if (!entry || entry.private !== !!current()?.private) return;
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
      private: tab.private,
      bookmarked: !!tab.url && library.has(tab.url),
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
  layer?.setBounds({ x: 0, y: 0, width, height });
}

function layout() {
  if (!window) return;
  const view = !current()?.error ? current()?.view : null;
  const old = window.contentView.children.find((child) => child !== layer);
  if (old !== view) {
    if (old) window.contentView.removeChildView(old);
    if (view) window.contentView.addChildView(view, 0);
    fitPage();
  }
  send();
  sendDownloads();
}

function newTab(url, isPrivate = false) {
  active = ++serial;
  tabs.set(active, {
    private: isPrivate,
    title: isPrivate ? 'Инкогнито' : 'Новая вкладка',
    url: '',
    view: null,
    error: '',
  });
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
  if (tab.private && ![...tabs.values()].some((t) => t.private)) endPrivateSession();
}

function endPrivateSession() {
  const sessionToClear = privateSession;
  privateSession = null;
  if (sessionToClear) {
    sessionToClear.removeListener('will-download', trackDownload);
    sessionToClear.clearData().catch(() => {});
  }
  for (const [id, entry] of downloads) if (entry.private) downloads.delete(id);
  sendDownloads();
}

function configureSession(sites) {
  sites.on('will-download', trackDownload);
  sites.setPermissionRequestHandler((_wc, _p, reply) => reply(false));
  sites.setPermissionCheckHandler(() => false);
  return sites;
}
function sessionFor(tab) {
  if (!tab.private) return session.fromPartition('persist:kivox-web');
  if (!privateSession)
    privateSession = configureSession(session.fromPartition('private-' + serial, { cache: false }));
  return privateSession;
}
function visit(url) {
  if (!webURL(url)) return;
  const tab = current();
  tab.error = '';
  if (!tab.view) {
    tab.view = new WebContentsView({
      webPreferences: {
        session: sessionFor(tab),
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
      if (tab.view?.webContents === wc && webURL(url)) newTab(url, tab.private);
      return { action: 'deny' };
    });
    wc.on('page-title-updated', (_, title) => {
      if (tab.view?.webContents !== wc) return;
      tab.title = title;
      if (!tab.private) library.retitle(tab.visitId, title);
      send();
    });
    for (const event of ['did-navigate', 'did-navigate-in-page']) {
      wc.on(event, (_, url, mainFrame) => {
        if (tab.view?.webContents !== wc || (event === 'did-navigate-in-page' && !mainFrame)) return;
        tab.url = wc.getURL();
        if (!tab.private) tab.visitId = library.record(tab.url, wc.getTitle() || tab.url);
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
  const key = (input.code?.match(/^Key([A-Z])$/)?.[1] || input.key).toLowerCase();
  const panelKeys = { h: 'history', j: 'downloads', b: 'bookmarks' };
  if (
    !['t', 'w', 'l', 'r', 'd', ...Object.keys(panelKeys)].includes(key) &&
    !(key === 'n' && input.shift)
  )
    return;
  event.preventDefault();
  if (layer) return;
  if (panelKeys[key]) showPanel(panelKeys[key]);
  if (key === 'd') toggleBookmark();
  if (key === 'n') newTab(null, true);
  if (key === 't') newTab(null, current()?.private);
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
  if (layer && event.sender === layer.webContents && event.senderFrame === event.sender.mainFrame) {
    if (name === 'dismiss') hidePanel();
    if (name === 'download' && panelName === 'downloads') controlDownload(data);
    if (name === 'openSaved' && ['history', 'bookmarks'].includes(panelName) && webURL(data)) {
      hidePanel();
      visit(data);
    }
    if (panelName === 'settings') {
      if (name === 'appearance') {
        setAppearance(data);
        window.webContents.send('appearance', data);
      }
      if (name === 'checkUpdates') checkUpdates();
      if (name === 'restart' && updateState.ready) {
        app.relaunch();
        app.quit();
      }
    }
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
    case 'panel':
      showPanel(data);
      break;
    case 'appearance':
      setAppearance(data);
      break;
    case 'private':
      newTab(null, true);
      break;
    case 'bookmark':
      toggleBookmark();
      break;
    case 'minimize':
      window.minimize();
      break;
    case 'expand':
      if (window.isFullScreen()) window.setFullScreen(false);
      else if (window.isMaximized()) window.unmaximize();
      else window.maximize();
      break;
    case 'exit':
      window.close();
      break;
    case 'new':
      newTab(null, current()?.private);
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
      Object.assign(tab, {
        view: null,
        visitId: null,
        url: '',
        title: tab.private ? 'Инкогнито' : 'Новая вкладка',
        error: '',
      });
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
    frame: false,
    fullscreen: true,
    show: false,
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
  const syncWindow = () =>
    window.webContents.send('windowState', window.isFullScreen() || window.isMaximized());
  for (const name of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen'])
    window.on(name, syncWindow);
  window.once('ready-to-show', () => {
    window.show();
    syncWindow();
  });
  iconName = 'icon';
  appearance = null;
  newTab();
  window.loadFile(path.join(__dirname, 'ui/index.html'));
  window.on('closed', () => {
    window = null;
    layer?.webContents.close();
    layer = null;
    panelName = null;
    endPrivateSession();
    for (const tab of tabs.values()) tab.view?.webContents.close();
    tabs.clear();
  });
}
app.whenReady().then(() => {
  const profile = app.getPath('userData');
  if (app.isPackaged) {
    updater = new Updater(profile, app.getVersion(), (url, options) =>
      require('electron').net.fetch(url, options),
    );
    const next = updater.ready();
    if (next && path.resolve(process.execPath) !== path.resolve(next.exe)) {
      app.relaunch({ execPath: next.exe, args: [] });
      app.exit();
      return;
    }
    if (!app.requestSingleInstanceLock()) {
      app.quit();
      return;
    }
    // No other instance can be writing to a staging directory after we acquire the lock.
    updater.removeInterruptedDownloads().catch(() => {});
    app.on('second-instance', () => {
      if (window) {
        window.restore();
        window.show();
        window.focus();
      }
    });
    setTimeout(checkUpdates, 5000).unref();
    setInterval(checkUpdates, 6 * 60 * 60 * 1000).unref();
  } else updateState = { message: 'Режим разработки' };
  library = new Library(path.join(profile, 'library.sqlite'));
  configureSession(session.fromPartition('persist:kivox-web'));
  launch();
  app.on('activate', () => {
    if (!window) launch();
  });
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
