const {
  app,
  BrowserWindow,
  dialog,
  WebContentsView,
  safeStorage,
  session,
  Menu,
  nativeTheme,
  shell,
  screen,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { Library } = require('./library');
const { detectScanner, scanDownload, quarantined, guardHttp } = require('./shield');
const { Updater } = require('./updates');
const { destination, webURL, riskyDownload } = require('./navigation');

const BAR = 94;
const APP_ID = 'dev.kivox.browser';
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);

const { PasswordStore, httpsOrigin } = require('./passwords');
const { siteIcon } = require('./site-content');
const { pageTools } = require('./page-tools');
const controllers = new Set();
const vaultLocks = new Set();
let library, updater, privateSession, passwords, appearance;
let checking = false,
  updateState = { message: 'Проверить наличие обновлений' };
let serial = 0,
  iconName = 'icon';
function broadcast(method) {
  for (const controller of controllers) controller[method]();
}
function setAppearance(prefs) {
  if (!prefs) return;
  appearance = prefs;
  iconName = ['icon', 'ice', 'prism', 'orbit'].includes(prefs.icon) ? prefs.icon : 'icon';
  broadcast('applyAppearance');
}
const windowsIcon = () =>
  path.join(process.resourcesPath, iconName === 'icon' ? 'Kivox.ico' : iconName + '.ico');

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

const downloads = new Map();
const latestDownload = new Map();
let downloadId = 0,
  downloadTimer;

function sendDownloads() {
  clearTimeout(downloadTimer);
  downloadTimer = null;
  broadcast('refreshDownloads');
}
const scanner = detectScanner();
let scanQueue = Promise.resolve();
const quarantinePath = () => path.join(app.getPath('userData'), 'Shield', 'Quarantine');

function checkDownload(entry) {
  const { info } = entry;
  info.scan = scanner ? 'scanning' : 'unavailable';
  if (!scanner) return;
  // Loading multiple signature databases concurrently is expensive.
  scanQueue = scanQueue
    .then(async () => {
      info.scan = await scanDownload(entry.path, quarantinePath(), scanner);
      sendDownloads();
    })
    .catch(() => {
      info.scan = 'failed';
      sendDownloads();
    });
}

let clearing = false;
async function clearQuarantine(window) {
  if (clearing) return;
  clearing = true;
  try {
    const files = await quarantined(quarantinePath());
    if (!files.length) {
      await dialog.showMessageBox(window, { message: 'Карантин пуст.' });
      return;
    }
    const { response } = await dialog.showMessageBox(window, {
      type: 'warning',
      message: 'Переместить файлы из карантина в корзину?',
      detail: 'Количество файлов — ' + files.length + '. Не открывайте их из корзины.',
      buttons: ['Отмена', 'В корзину'],
      defaultId: 0,
      cancelId: 0,
    });
    if (response !== 1) return;
    for (const file of files) await shell.trashItem(file);
    await dialog.showMessageBox(window, { message: 'Файлы перемещены в корзину.' });
  } catch {
    if (!window.isDestroyed())
      dialog.showErrorBox('Kivox · Карантин', 'Не удалось очистить карантин.');
  } finally {
    clearing = false;
  }
}

function trackDownload(event, item) {
  const filename = item.getFilename();
  if (riskyDownload(filename, item.getMimeType())) {
    const display = filename.replace(/[\p{Cc}\p{Cf}]/gu, '');
    const host = URL.parse(item.getURL())?.hostname || 'Источник неизвестен';
    const choice = dialog.showMessageBoxSync({
      type: 'warning',
      title: 'Kivox · Загрузки',
      message: 'Скачать потенциально опасный файл?',
      detail:
        host +
        '\n' +
        display +
        '\n\nФайл может запускать код или изменять систему. Скачивайте его только из проверенного источника.',
      buttons: ['Отмена', 'Скачать'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    if (choice !== 1) {
      event.preventDefault();
      return;
    }
  }
  const info = { id: ++downloadId, name: filename, state: 'progressing' };
  const entry = { info, item, private: this === privateSession };
  downloads.set(info.id, entry);
  latestDownload.set(entry.private, info.id);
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
    if (state === 'completed') checkDownload(entry);
    sendDownloads();
  });
  update(null, 'progressing');
  sendDownloads();
}

async function removeOldVersions() {
  try {
    const launchPaths = [];
    const launcher = app.commandLine.getSwitchValue('kivox-launcher');
    if (launcher && path.isAbsolute(launcher) && fs.existsSync(launcher))
      launchPaths.push(launcher);
    if (process.platform === 'win32') {
      const shortcut = path.join(app.getPath('desktop'), 'Kivox.lnk');
      if (fs.existsSync(shortcut)) {
        const { target, icon } = shell.readShortcutLink(shortcut);
        for (const file of [target, icon]) if (file && fs.existsSync(file)) launchPaths.push(file);
      }
    }
    await updater.removeOldVersions(launchPaths);
  } catch {
    // Leave the updates directory alone when a launch path cannot be verified.
    console.warn('Kivox: не удалось проверить каталог обновлений.');
  }
}

function updateProgress(version, percent) {
  updateState = {
    version,
    percent,
    busy: true,
    message: percent === 100 ? 'Проверяем и распаковываем…' : 'Загрузка Kivox ' + version,
  };
  broadcast('sendPanel');
}

async function checkUpdates(download = false) {
  if (checking || !updater || (download && !updateState.available)) return;
  checking = true;
  const expected = updateState.version;
  updateState = { message: download ? 'Подготовка загрузки…' : 'Проверка обновлений…', busy: true };
  broadcast('sendPanel');
  try {
    const next = download
      ? await updater.download(expected, updateProgress)
      : await updater.check();
    if (!next) updateState = { message: 'Установлена последняя версия', current: true };
    else if (next.exe)
      updateState = {
        message: 'Kivox ' + next.version + ' готов к запуску',
        version: next.version,
        ready: true,
      };
    else
      updateState = {
        message: 'Доступен Kivox ' + next.version,
        version: next.version,
        size: next.size,
        available: true,
      };
  } catch {
    updateState = {
      failed: true,
      message: download
        ? 'Не удалось скачать обновление. Проверьте версию ещё раз.'
        : 'Проверка не удалась. Повторите позже.',
    };
  } finally {
    checking = false;
    broadcast('sendPanel');
  }
}

function endPrivateSession() {
  if ([...controllers].some((c) => c.hasPrivate())) return;
  const sessionToClear = privateSession;
  privateSession = null;
  if (sessionToClear) {
    sessionToClear.removeListener('will-download', trackDownload);
    sessionToClear.clearData().catch(() => {});
  }
  latestDownload.delete(true);
  for (const [id, entry] of downloads) if (entry.private) downloads.delete(id);
  sendDownloads();
}

function configureSession(sites) {
  sites.on('will-download', trackDownload);
  guardHttp(sites, async (origin) => {
    const { response } = await dialog.showMessageBox({
      type: 'warning',
      title: 'Kivox',
      message: 'Сайт использует HTTP без шифрования',
      detail:
        origin +
        '\n\nДанные могут быть прочитаны или изменены в пути. Не вводите пароли и данные карты. Разрешение действует до конца сеанса для этого адреса.',
      buttons: ['Отмена', 'Продолжить'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    return response === 1;
  });
  sites.setPermissionRequestHandler((_wc, _p, reply) => reply(false));
  sites.setDevicePermissionHandler(() => false);
  sites.setPermissionCheckHandler(() => false);
  return sites;
}
function sessionFor(tab) {
  if (!tab.private) return session.fromPartition('persist:kivox-web');
  if (!privateSession)
    privateSession = configureSession(session.fromPartition('private-' + serial, { cache: false }));
  return privateSession;
}

function launch(privateWindow = false) {
  let active,
    layer,
    panelName,
    appliedIcon = 'icon';
  Menu.setApplicationMenu(null);
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const width = Math.min(1260, Math.round(area.width * 0.92));
  const height = Math.min(840, Math.round(area.height * 0.9));
  let window = new BrowserWindow({
    frame: false,
    movable: true,
    show: false,
    width,
    height,
    x: area.x + Math.floor((area.width - width) / 2),
    y: area.y + Math.floor((area.height - height) / 2),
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
    },
  });

  const tools = pageTools(window, () => (current()?.error ? null : current()?.view?.webContents));
  const controller = {
    clearOffers() {
      for (const tab of tabs.values()) tab.offer = false;
      send();
    },
    window,
    privateWindow,
    activateNormal,
    send,
    refreshDownloads,
    sendPanel,
    applyAppearance,
    hasPrivate: () => [...tabs.values()].some((t) => t.private),
  };
  controllers.add(controller);
  function applyAppearance() {
    if (!window || window.isDestroyed()) return;
    if (appliedIcon !== iconName) {
      appliedIcon = iconName;
      const file = path.join(__dirname, 'assets', iconName + '.png');
      if (process.platform === 'darwin') app.dock?.setIcon(file);
      else window.setIcon(process.platform === 'win32' && app.isPackaged ? windowsIcon() : file);
    }
    window.webContents.send('appearance', appearance);
  }
  function bindPasswordForm(tab, wc) {
    function clearOffer() {
      if (tab.offer) {
        tab.offer = false;
        send();
      }
    }
    wc.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) clearOffer();
    });
    wc.on('did-navigate', clearOffer);
    wc.ipc.on('loginOffer', (event, filled) => {
      if (
        tab.view?.webContents !== wc ||
        event.senderFrame !== wc.mainFrame ||
        !httpsOrigin(wc.getURL())
      )
        return;
      tab.offer = filled === true && passwords.enabled;
      send();
    });
  }
  function requestForm(site, frame, channel, payload, reply) {
    return new Promise((resolve, reject) => {
      const finish = (error, result) => {
        clearTimeout(timeout);
        if (!site.isDestroyed()) site.ipc.removeListener(reply, receive);
        site.removeListener('destroyed', abort);
        site.removeListener('did-navigate', abort);
        if (error) reject(error);
        else resolve(result);
      };
      const abort = () => finish(Error('Form unavailable'));
      function receive(event, data) {
        if (event.senderFrame === frame && frame === site.mainFrame) finish(null, data);
      }
      const timeout = setTimeout(abort, 3000);
      site.once('destroyed', abort);
      site.once('did-navigate', abort);
      site.ipc.on(reply, receive);
      try {
        frame.send(channel, payload);
      } catch {
        abort();
      }
    });
  }
  function bindPanel(wc) {
    const owner = current(),
      site = owner?.view?.webContents;
    const frame = site?.mainFrame;
    const origin = site && httpsOrigin(site.getURL());
    const matchesSite = () =>
      origin &&
      owner === current() &&
      owner.view?.webContents === site &&
      !site.isDestroyed() &&
      site.mainFrame === frame &&
      httpsOrigin(site.getURL()) === origin &&
      !owner.error;
    let busy = false,
      epoch = 0,
      expires = 0,
      lockTimer;
    const host = window;
    function revoke() {
      expires = 0;
      clearTimeout(lockTimer);
    }
    function lock() {
      epoch++;
      revoke();
      if (!wc.isDestroyed()) wc.send('vaultLock');
    }
    const onBlur = () => {
      if (expires || busy) lock();
    };
    if (['settings', 'passwords'].includes(panelName)) vaultLocks.add(lock);
    host.on('blur', onBlur);
    wc.once('destroyed', () => {
      clearTimeout(lockTimer);
      vaultLocks.delete(lock);
      host.removeListener('blur', onBlur);
    });
    wc.ipc.handle('passwords', async (event, command, id) => {
      const generation = epoch;
      const active = () =>
        generation === epoch &&
        !wc.isDestroyed() &&
        layer?.webContents === wc &&
        !layer.closing &&
        ['settings', 'passwords'].includes(panelName) &&
        !owner.private &&
        current() === owner;
      const allowed = () => active() && Date.now() < expires;
      const denied = { error: 'Действие недоступно.' };
      if (event.senderFrame !== wc.mainFrame || !active()) return denied;
      if (command === 'lock') {
        lock();
        return {};
      }
      if (busy && command === 'list' && !allowed())
        return { locked: true, setup: !passwords.pin.configured };
      if (busy) return denied;
      busy = true;
      try {
        if (command === 'beginChange' || command === 'change') {
          if (panelName !== 'settings' || !passwords.pin.configured) return denied;
          revoke();
          if (command === 'beginChange') return { locked: true, changing: true };
          if (!(await passwords.available()) || !active()) return denied;
          const error = await passwords.pin.authorize('change', id, active);
          if (error) return { locked: true, changing: true, error };
          for (const other of vaultLocks) if (other !== lock) other();
          return { locked: true, changed: true };
        }
        if (command === 'setup' || command === 'unlock' || !allowed()) {
          if (!(await passwords.available())) return { available: false, entries: [] };
          if (!active()) return denied;
          const error =
            command === 'setup' || command === 'unlock'
              ? await passwords.pin.authorize(command, id, active)
              : null;
          if (!active()) return denied;
          if (error || !['setup', 'unlock'].includes(command))
            return { locked: true, setup: !passwords.pin.configured, error };
          expires = Date.now() + 60000;
          clearTimeout(lockTimer);
          lockTimer = setTimeout(lock, 60000);
        }
        if (!allowed()) return denied;
        if (command === 'reveal') {
          if (panelName !== 'settings' || !Number.isSafeInteger(id)) return denied;
          const password = await passwords.reveal(id);
          return password && allowed() ? { password } : denied;
        }
        if (command === 'toggle') {
          passwords.enabled = !!id;
          if (!passwords.enabled) broadcast('clearOffers');
        }
        if (command === 'remove' && Number.isSafeInteger(id)) passwords.remove(id);
        if (command === 'save') {
          if (!matchesSite() || !owner.offer || !passwords.enabled) throw Error();
          const pair = await requestForm(site, frame, 'saveRequested', origin, 'loginResponse');
          if (!pair || !matchesSite() || !allowed()) throw Error();
          await passwords.save(origin, pair.username, pair.password);
          owner.offer = false;
          send();
        }
        if (command === 'fill' && Number.isSafeInteger(id)) {
          if (!matchesSite()) throw Error();
          const data = await passwords.get(id, origin);
          if (!data || !matchesSite() || !allowed()) throw Error();
          if (!(await requestForm(site, frame, 'fillRequested', data, 'fillResult'))) throw Error();
          owner.offer = false;
          send();
          return { filled: true };
        }
        const list = await passwords.list();
        if (!allowed()) return denied;
        return {
          ...list,
          entries:
            panelName === 'passwords'
              ? list.entries.filter((x) => x.origin === origin)
              : list.entries,
          enabled: passwords.enabled,
          origin: matchesSite() ? origin : null,
          offer: !!owner.offer,
        };
      } catch {
        return {
          error: 'Проверьте, что форма входа открыта и системное хранилище разблокировано.',
        };
      } finally {
        busy = false;
      }
    });
    wc.ipc.on('action', handleAction);
    wc.ipc.handle('library', (event, action, data) => {
      if (
        !layer ||
        layer.webContents !== event.sender ||
        event.senderFrame !== event.sender.mainFrame ||
        !['history', 'bookmarks'].includes(panelName)
      )
        return [];
      if (action === 'remove' && Number.isSafeInteger(data.id)) library.remove(panelName, data.id);
      if (action === 'clear' && panelName === 'history') library.clearHistory();
      if (action !== 'list') broadcast('send');
      return library.query(panelName, data);
    });
  }
  const tabs = new Map();
  const current = () => tabs.get(active);

  let lastSentDownload = 0;
  function refreshDownloads() {
    if (!window || window.isDestroyed()) return;
    const privateTab = !!current()?.private;
    const latest = latestDownload.get(privateTab) || 0;
    if (latest !== lastSentDownload) {
      lastSentDownload = latest;
      window.webContents.send('downloads', latest);
    }
    if (panelName === 'downloads' && layer && !layer.closing) {
      const list = [];
      for (const entry of downloads.values()) {
        if (entry.private === privateTab) list.push(entry.info);
      }
      layer.webContents.send('downloads', list.reverse());
    }
  }

  function sendPanel() {
    window?.webContents.send('updateStatus', updateState);
    if (!layer || layer.webContents.isDestroyed()) return;
    layer.webContents.send('panel', {
      name: panelName,
      openUpdates: layer.openUpdates,
      version: require('./package.json').version,
      appearance,
      privateWindow,
      privateTab: !!current()?.private,
      zoom: tools.zoom(),
      page: current()?.error ? '' : current()?.view?.webContents.getURL() || '',
      update: updateState,
      scanner: scanner?.name,
    });
  }
  function switchPanel(next) {
    if (!layer) return showPanel(next);
    const previous = layer;
    previous.next = next === panelName ? null : next;
    if (previous.closing) return;
    previous.closing = true;
    previous.webContents.send('leaving');
    setTimeout(() => {
      if (layer !== previous) return;
      hidePanel();
      if (previous.next) showPanel(previous.next);
    }, 140);
  }

  function showPanel(name) {
    const openUpdates = name === 'updates';
    if (openUpdates) name = 'settings';
    if (
      !['downloads', 'settings', 'history', 'bookmarks', 'engines', 'passwords'].includes(name) ||
      layer
    )
      return;
    panelName = name;
    const view = new WebContentsView({
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        sandbox: true,
        contextIsolation: true,
      },
    });
    layer = view;
    layer.openUpdates = openUpdates;
    view.setBackgroundColor('#00000000');
    const wc = view.webContents;
    bindPanel(wc);
    wc.on('before-input-event', shortcuts);
    wc.on('will-navigate', (e) => e.preventDefault());
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('render-process-gone', () => {
      if (layer === view) hidePanel();
    });
    window.contentView.addChildView(view);
    fitPage();
    wc.loadFile(path.join(__dirname, 'ui/panel.html'), {
      query: { panel: name },
    })
      .then(() => {
        if (layer !== view) return;
        sendPanel();
        if (panelName === 'downloads') refreshDownloads();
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

  function toggleBookmark() {
    const tab = current();
    if (!tab?.view || tab.error) return;
    const url = tab.view.webContents.getURL();
    if (!webURL(url)) return;
    library.toggle(url, tab.title);
    broadcast('send');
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
    } else if (
      command === 'reveal' &&
      info.state === 'completed' &&
      entry.path &&
      !['scanning', 'isolated', 'suspect'].includes(info.scan)
    ) {
      shell.showItemInFolder(entry.path);
    } else if (command === 'remove') {
      downloads.delete(id);
      if (latestDownload.get(entry.private) === id) latestDownload.delete(entry.private);
    }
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
        privateWindow,
        offer: !!tab.offer,
        bookmarked: id === active && !!tab.url && library.has(tab.url),
        title: tab.title,
        favicon: tab.favicon,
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
    layer?.setBounds({ x: 0, y: BAR, width, height: Math.max(1, height - BAR) });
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
    refreshDownloads();
  }

  function newTab(url, isPrivate = privateWindow) {
    if (layer) hidePanel();
    const previous = active;
    active = ++serial;
    tabs.set(active, {
      private: isPrivate,
      previous,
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
    if (!tabs.size && privateWindow) {
      tab.view?.webContents.close();
      window.close();
      return;
    }
    if (!tabs.size) newTab();
    else layout();
    tab.view?.webContents.close();
    if (tab.private && ![...tabs.values()].some((t) => t.private)) endPrivateSession();
  }

  function activateNormal() {
    const tab = current();
    if (!tab?.private || privateWindow) return;
    hidePanel();
    const normal =
      tabs.get(tab.previous)?.private === false
        ? tab.previous
        : [...tabs.keys()].find((id) => !tabs.get(id).private);
    if (normal === undefined) newTab();
    else {
      active = normal;
      layout();
    }
  }

  function togglePrivate() {
    const tab = current();
    if (!tab.private) {
      newTab(null, true);
      return;
    }
    const id = active;
    if (privateWindow) {
      const target = [...controllers].find((c) => !c.privateWindow);
      if (target) {
        target.activateNormal();
        const normal = target.window;
        if (normal.isMinimized()) normal.restore();
        normal.show();
        normal.focus();
      } else launch();
    } else activateNormal();
    closeTab(id);
  }
  function visit(url) {
    if (!webURL(url)) return;
    const tab = current();
    tab.error = '';
    if (!tab.view) {
      tab.view = new WebContentsView({
        webPreferences: {
          session: sessionFor(tab),
          ...(tab.private ? {} : { preload: path.join(__dirname, 'login-preload.js') }),
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          webSecurity: true,
          allowRunningInsecureContent: false,
          webviewTag: false,
          navigateOnDragDrop: false,
        },
      });
      const wc = tab.view.webContents;
      if (!tab.private) bindPasswordForm(tab, wc);
      for (const event of ['will-navigate', 'will-redirect']) {
        wc.on(event, (e, target) => {
          if (!webURL(target ?? e.url)) e.preventDefault();
        });
      }
      wc.setWindowOpenHandler(({ url }) => {
        if (tab.view?.webContents === wc && webURL(url)) newTab(url, tab.private);
        return { action: 'deny' };
      });
      let iconTask = 0,
        iconRequested = false;
      function fetchIcon(candidates) {
        if (wc !== tab.view?.webContents || !webURL(wc.getURL())) return;
        iconRequested = true;
        const task = ++iconTask;
        siteIcon(wc, candidates)
          .then((png) => {
            if (!png || task !== iconTask || wc.isDestroyed() || tab.view?.webContents !== wc)
              return;
            tab.favicon = png;
            if (!tab.private) library.setFavicon(tab.visitId, png);
            send();
          })
          .catch(() => {});
      }
      wc.on('page-favicon-updated', (_, icons) => fetchIcon(icons));
      wc.on('did-finish-load', () => {
        if (!iconRequested) fetchIcon([]);
      });
      wc.on('page-title-updated', (_, title) => {
        if (tab.view?.webContents !== wc) return;
        tab.title = title;
        if (!tab.private) library.retitle(tab.visitId, title);
        send();
      });
      for (const event of ['did-navigate', 'did-navigate-in-page']) {
        wc.on(event, (_, url, mainFrame) => {
          if (tab.view?.webContents !== wc || (event === 'did-navigate-in-page' && !mainFrame))
            return;
          if (event === 'did-navigate') {
            iconTask++;
            iconRequested = false;
            tab.favicon = null;
          }
          tab.url = wc.getURL();
          tab.title = wc.getTitle() || (webURL(tab.url) ? new URL(tab.url).hostname : tab.url);
          if (!tab.private) tab.visitId = library.record(tab.url, tab.title, tab.favicon);
          send();
        });
      }
      wc.on('did-fail-load', (_, code, description, failedURL, mainFrame) => {
        if (mainFrame && code !== -3) {
          tab.error =
            code === -20
              ? 'Переход заблокирован. Проверьте адрес и безопасность соединения.'
              : description;
          tab.url = failedURL;
          layout();
        }
      });
      wc.on('before-input-event', shortcuts);
    }
    tab.url = url;
    tab.favicon = null;
    tab.title = new URL(url).hostname;
    layout();
    tab.view.webContents.loadURL(url).catch(() => {});
  }

  function shortcuts(event, input) {
    if (input.type !== 'keyDown' || !(input.control || input.meta)) return;
    const key = (input.code?.match(/^Key([A-Z])$/)?.[1] || input.key).toLowerCase();
    const panelKeys = { h: 'history', j: 'downloads', b: 'bookmarks' };
    if (
      ![
        't',
        'w',
        'l',
        'r',
        'd',
        'n',
        's',
        'p',
        '+',
        '=',
        '-',
        '0',
        ...Object.keys(panelKeys),
      ].includes(key)
    )
      return;
    event.preventDefault();
    if (panelKeys[key]) return switchPanel(panelKeys[key]);
    if (layer) hidePanel();
    if (key === 'd') toggleBookmark();
    if (key === 'n') input.shift ? newTab(null, true) : launch();
    if (key === 't') newTab();
    if (key === 's') tools.save();
    if (key === 'p') tools.print();
    if (['+', '=', '-', '0'].includes(key))
      tools.changeZoom(key === '0' ? 0 : key === '-' ? -1 : 1);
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

  function handleAction(event, name, data) {
    if (
      layer &&
      event.sender === layer.webContents &&
      event.senderFrame === event.sender.mainFrame
    ) {
      if (name === 'leave') {
        if (!layer.closing) switchPanel(null);
        return;
      }
      if (name === 'dismiss') {
        hidePanel();
        return;
      }
      if (panelName === 'engines' && name === 'engine' && ['Google', 'Яндекс'].includes(data)) {
        hidePanel();
        setAppearance({ ...appearance, engine: data });
        window.webContents.focus();
        window.webContents.send('address');
        return;
      }

      if (name === 'download' && panelName === 'downloads') controlDownload(data);
      if (name === 'clearQuarantine' && panelName === 'settings' && !current()?.private)
        clearQuarantine(window);
      if (name === 'openSaved' && ['history', 'bookmarks'].includes(panelName) && webURL(data)) {
        hidePanel();
        visit(data);
      }
      if (panelName === 'settings') {
        if (name === 'tool') {
          if (data === 'zoomIn' || data === 'zoomOut' || data === 'zoomReset') {
            tools.changeZoom(data === 'zoomReset' ? 0 : data === 'zoomIn' ? 1 : -1);
            sendPanel();
            return;
          }
          hidePanel();
          if (data === 'tour') {
            if (current()?.view) newTab();
            window.webContents.send('tour');
          }
          if (data === 'window') launch();
          if (data === 'privateWindow') launch(true);
          if (data === 'new') newTab();
          if (data === 'print') tools.print();
          if (data === 'save') tools.save();
          return;
        }
        if (name === 'appearance') {
          const previous = iconName;
          setAppearance({ ...data, engine: appearance.engine });
          if (app.isPackaged && process.platform === 'win32' && previous !== iconName) {
            let status;
            try {
              status = updateDesktopIcon();
            } catch {
              status = 'Не удалось обновить ярлык Kivox.';
            }
            layer.webContents.send('iconStatus', status);
          }
        }
        if (name === 'checkUpdates') checkUpdates();
        if (name === 'downloadUpdate') checkUpdates(true);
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
    if (
      layer &&
      ['new', 'close', 'select', 'home', 'private', 'visit', 'back', 'forward', 'reload'].includes(
        name,
      )
    )
      hidePanel();
    const history = current()?.view?.webContents.navigationHistory;
    switch (name) {
      case 'state':
        sendPanel();
        send();
        sendDownloads();
        break;
      case 'panel':
        switchPanel(data);
        break;
      case 'appearance':
        if (appearance) applyAppearance();
        else setAppearance(data);
        break;
      case 'dismissOffer':
        current().offer = false;
        send();
        break;
      case 'engine':
        if (['Google', 'Яндекс'].includes(data)) setAppearance({ ...appearance, engine: data });
        break;
      case 'private':
        togglePrivate();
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
          offer: false,
          visitId: null,
          favicon: null,
          url: '',
          title: tab.private ? 'Инкогнито' : 'Новая вкладка',
          error: '',
        });
        layout();
        view?.webContents.close();
        break;
      }
      case 'visit':
        if (typeof data?.text === 'string')
          visit(destination(data.text, data.engine, data.searchOnly));
        break;
    }
  }
  window.webContents.ipc.on('action', handleAction);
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

  newTab();
  window.loadFile(path.join(__dirname, 'ui/index.html'));
  window.on('closed', () => {
    controllers.delete(controller);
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
      const launcher = app.commandLine.getSwitchValue('kivox-launcher') || process.execPath;
      app.relaunch({ execPath: next.exe, args: ['--kivox-launcher=' + launcher] });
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
      const window = BrowserWindow.getAllWindows()[0];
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
  nativeTheme.themeSource = 'dark';
  passwords = new PasswordStore(library.db, safeStorage);
  configureSession(session.fromPartition('persist:kivox-web'));
  launch();
  if (updater) {
    BrowserWindow.getAllWindows()[0].once('ready-to-show', removeOldVersions);
  }
  app.on('activate', () => {
    if (!controllers.size) launch();
  });
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
