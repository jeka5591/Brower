const { app, BrowserWindow, webContents, session, dialog } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'kivox-smoke-')));
const vault = require('../passwords');
vault.PasswordStore = class TestVault extends vault.PasswordStore {
  constructor(db) {
    super(db, require('./vault-fixture.cjs')(), 'linux');
  }
};
require('../main');
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(fn) {
  for (let i = 0; i < 120; i++) {
    if (await fn()) return;
    await pause(100);
  }
  throw new Error('Проверка превысила время ожидания: ' + fn);
}
async function run() {
  await app.whenReady();
  const firstWindow = BrowserWindow.getAllWindows()[0];
  assert.ok(!firstWindow.isFullScreen() && !firstWindow.isMaximized());
  const shell = firstWindow.webContents;
  const js = (code) => shell.executeJavaScript(code);
  await until(() => js("!!document.querySelector('.tab.active')"));
  await until(() => js("!!document.querySelector('time').getAttribute('datetime')"));
  const click = (selector) =>
    js('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const children = () => firstWindow.contentView.children;
  const panel = () => children().at(-1)?.webContents;
  const panelJs = (code) => panel().executeJavaScript(code);
  async function press(selector) {
    const target = panel();
    try {
      await panelJs('document.querySelector(' + JSON.stringify(selector) + ').click()');
    } catch (error) {
      if (target === panel() || !error.message.includes('disposed')) throw error;
    }
  }
  async function open(id) {
    await click('#' + id);
    await until(() =>
      panel()
        ?.getURL()
        .includes('panel.html?panel=' + id),
    );
    await until(() => panelJs("!!document.querySelector('#panel')?.open"));
    if (id === 'settings') {
      await until(() => panelJs("document.querySelector('#logos').children.length===4"));
      assert.ok(await panelJs("document.querySelector('#customize').hidden"));
    }
  }
  async function dismiss() {
    const layer = panel();
    await press('#dismiss');
    await until(() => panel() !== layer);
  }
  await until(() => js("document.querySelector('#tour').open"));
  // Wait beyond the former 4.7-second automatic advance.
  await pause(5200);
  assert.ok(await js("$('#tour').open && $('#tourNext').textContent === 'Далее'"));
  for (let i = 1; i <= 4; i++) {
    assert.equal(await js("document.querySelector('#tourCount').textContent"), i + ' / 4');
    await click('#tourNext');
  }
  assert.ok(await js("!document.querySelector('#tour').open"));
  await open('settings');
  await press('#tools');
  await press('[data-tool=tour]');
  await until(() => js("document.querySelector('#tour').open"));
  await click('#tourSkip');
  await until(() => children().length === 0);
  await click('#submit');
  assert.equal(
    await js("document.querySelector('#searchAlert:not([hidden])')?.textContent.trim()"),
    'Заполните это поле',
  );
  await js("document.querySelector('#query').dispatchEvent(new Event('input'))");
  assert.ok(await js("document.querySelector('#searchAlert').hidden"));
  await open('settings');
  await press('#custom');
  await press('#logos [data-value=prism]');
  assert.ok(await panelJs("!document.querySelector('#themes')"));
  await press('#walls [data-value=halo]');
  await press('#glassTime');
  await press('#surfaces button:last-child');
  await until(() =>
    js(
      "document.body.classList.contains('matte') && document.querySelector('#brandIcon').src.endsWith('prism.png')",
    ),
  );
  assert.ok(
    await js(
      "document.body.matches('.matte') && document.querySelector('main').dataset.wall==='halo' && !document.querySelector('time').classList.contains('icy')",
    ),
  );
  assert.ok(await panelJs("!document.querySelector('#full,#walls [data-value=white]')"));
  await press('#glassTime');
  const faces = new Set();
  for (const face of ['classic', 'fine', 'digital']) {
    await press('#faces [data-value=' + face + ']');
    await until(() => js("document.querySelector('time').dataset.face===" + JSON.stringify(face)));
    faces.add(await js("document.querySelector('time').style.getPropertyValue('--digits')"));
  }
  assert.equal(faces.size, 3);
  assert.ok(
    await js(`(async()=>{
    const map=new Image();
    map.src=document.querySelector('#timeMap').getAttribute('href');
    await map.decode();
    const canvas=document.createElement('canvas');
    const ctx=canvas.getContext('2d');
    ctx.drawImage(map,0,0,100,30);
    return ctx.getImageData(0,0,100,30).data.some((v,i)=>i%4===0 && Math.abs(v-128)>20);
  })()`),
  );
  const top = (selector) =>
    js("document.querySelector('" + selector + "').getBoundingClientRect().top");
  const searchTop = await top('#search'),
    clockTop = await top('#clock');
  await panelJs(
    "const slider=document.querySelector('#ranges label:last-child input');slider.value=90;slider.dispatchEvent(new Event('input'))",
  );
  await until(async () => (await top('#clock')) > clockTop);
  assert.equal(await top('#search'), searchTop);
  await press('#reset');
  await press('#surfaces button:first-child');
  await until(() => js("!document.body.classList.contains('matte')"));
  const settingsView = panel();
  await click('#expand');
  await pause(120);
  assert.equal(panel(), settingsView);
  if (firstWindow.isMaximized()) await click('#expand');
  await open('downloads');
  assert.ok(await js("!document.querySelector('#shield')"));
  await until(() => panelJs("!!$('#transfers p')"));
  assert.ok(await panelJs("$('#downloadPage').childElementCount===1 && !$('#scannerName')"));
  assert.ok(await panelJs("!$('#downloadPage').textContent.includes('Kivox Shield')"));
  assert.ok(await panelJs("!!$('#toolsBody #emptyQuarantine')"));
  for (const scan of ['clean', 'unavailable', 'scanning', 'suspect', 'isolated', 'failed']) {
    const row = await panelJs(`(() => {
      const row = transfer({state:'completed', done:true, name:'test.txt', received:42, scan:'${scan}'});
      return [row.querySelectorAll('small').length, row.querySelector('small').textContent,
        !!row.querySelector('[data-icon="folder-open"]')];
    })()`);
    assert.equal(row[0], 1);
    assert.ok(row[1].includes('42 Б'));
    assert.equal(row[2], !['scanning', 'suspect', 'isolated'].includes(scan));
    if (scan === 'clean') assert.equal(row[1], 'Готово · 42 Б');
    if (scan === 'suspect') assert.match(row[1], /Не открывайте/);
  }
  await dismiss();
  await open('settings');
  await dismiss();
  await click('#engine');
  await click('#engines button:last-child');
  await until(() =>
    js("document.querySelector('#urlEngine').getAttribute('aria-label')?.includes('Google')"),
  );
  assert.ok(await js("JSON.parse(localStorage.getItem('kivox.appearance')).engine==='Google'"));
  await click('#shortcuts .shortcut:last-child button');
  assert.ok(
    await js(
      "$('#shortcut').matches('.glass[open]') && getComputedStyle($('#shortcut')).backdropFilter.includes('blur')",
    ),
  );
  const png = fs.readFileSync(path.join(__dirname, '../assets/icon.png')).toString('base64');
  await js(`(() => {
    const input=document.querySelector('#logo');
    const data=new DataTransfer();
    data.items.add(new File([Uint8Array.from(atob('${png}'),c=>c.charCodeAt(0))],'logo.png',{type:'image/png'}));
    input.files=data.files;
    input.dispatchEvent(new Event('change'));
    document.querySelector('#site').value='example.org';
  })()`);
  await until(() => js("!!document.querySelector('#logoPreview img')"));
  assert.ok(await js("!!document.querySelector('#shortcuts img')"));
  await click('#quit');
  assert.ok(
    await js(
      "document.querySelector('#shortcuts img').parentNode.dataset.tip==='https://example.org/'",
    ),
  );
  await click('#shortcuts .shortcut:nth-last-child(2) .edit');
  await click('#clearLogo');
  assert.ok(await js("!document.querySelector('#shortcuts img')"));
  await click('#remove');
  assert.ok(await js("!document.querySelector('#shortcuts img')"));
  await js("document.querySelector('#new').click()");
  await until(() => js("document.querySelectorAll('.tab').length===2"));
  const server = http.createServer((req, res) => {
    if (req.url === '/favicon.ico') {
      res.setHeader('Content-Type', 'image/png');
      return res.end(Buffer.from(png, 'base64'));
    }
    if (req.url === '/warning') {
      res.setHeader('Content-Disposition', 'attachment; filename=sample.cmd');
      return res.end('test');
    }
    if (req.url === '/download') {
      res.setHeader('Content-Disposition', 'attachment; filename=test.txt');
      res.end('Kivox test');
    } else
      res.end(
        '<title>Test site</title><link rel="icon" href="/favicon.ico"><body style="height:3000px"><p>Hello world!</p><textarea>Never translate this</textarea><a href="/two">Next</a><a href="/download" download>File</a>',
      );
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  await js(
    "document.querySelector('#url').value=" +
      JSON.stringify(url) +
      ";document.querySelector('#urlform').requestSubmit()",
  );
  const guest = () => webContents.getAllWebContents().find((w) => w.getURL() === url);
  await until(() => guest()?.getTitle() === 'Test site');
  assert.equal(
    await guest().executeJavaScript("typeof window.kivox+' '+typeof require"),
    'undefined undefined',
  );
  await until(() => js("!!document.querySelector('.tab.active img.favicon')"));
  await guest().executeJavaScript("document.querySelector('a').click()", true);
  await until(() => js("document.querySelector('#url').value.endsWith('/two')"));
  await until(() => js("!document.querySelector('#back').disabled"));
  await js("document.querySelector('#back').click()");
  await until(() => !!guest());
  await until(() => js("!document.querySelector('#httpWarning').hidden"));
  const originalWarningDialog = dialog.showMessageBoxSync;
  let warning;
  dialog.showMessageBoxSync = (options) => {
    warning = options;
    return 0;
  };
  try {
    await until(() => !guest().isLoading());
    await guest().executeJavaScript(
      `(() => {
      const link = document.createElement('a');
      link.href = '/warning';
      link.download = 'sample.cmd';
      link.click();
    })()`,
      true,
    );
    await until(() => warning);
    assert.equal(warning.defaultId, 0);
    assert.match(warning.detail, /sample\.cmd/);
  } finally {
    dialog.showMessageBoxSync = originalWarningDialog;
  }
  const target = path.join(app.getPath('userData'), 'test.txt');
  session
    .fromPartition('persist:kivox-web')
    .once('will-download', (_, item) => item.setSavePath(target));
  await until(() => !guest().isLoading());
  await guest().executeJavaScript("document.querySelector('[download]').click()", true);
  await until(() => fs.existsSync(target));
  const site = guest();
  await site.executeJavaScript('window.scrollTo(0,500);window.testState=42');
  await click('#urlEngine');
  await until(
    () =>
      panel()?.getURL().includes('panel=engines') &&
      panelJs("!!document.querySelector('#topEngines button')"),
  );
  await press('#topEngines button');
  await until(() => panel() === site);
  await until(() => js("document.querySelector('#engine').ariaLabel.includes('Яндекс')"));
  assert.ok(await js("!$('#translate')"));
  await open('settings');
  await press('#updates');
  assert.ok(await panelJs("!$('#changesTitle') && !$('#rollback') && !$('#translator')"));
  await panelJs(
    "renderUpdate({version:'0.6.0',update:{available:true,version:'0.6.1',size:1048576,message:'Доступно'}})",
  );
  assert.match(await panelJs("$('#update').textContent"), /Скачать/);
  assert.ok(await panelJs("!$('#cleanVersions') && !$('#oldSize') && !$('.version.storage')"));
  await panelJs(
    "renderUpdate({version:'0.5.0',update:{version:'0.5.1',percent:42,busy:true,message:'Загрузка'}})",
  );
  assert.equal(await panelJs("document.querySelector('#progressLine progress').value"), 42);
  await panelJs(
    "renderUpdate({version:'0.5.0',update:{ready:true,version:'0.5.1',message:'Готово'}})",
  );
  assert.ok(
    await panelJs("!!document.querySelector('.version[data-phase=ready] #updateSymbol svg')"),
  );
  await dismiss();
  await open('settings');
  await press('#tools');
  await press('[data-tool=zoomIn]');
  await until(() => Math.round(site.getZoomFactor() * 100) === 110);
  await press('[data-tool=zoomReset]');
  await until(() => Math.round(site.getZoomFactor() * 100) === 100);
  await dismiss();
  const saved = path.join(app.getPath('userData'), 'page.mhtml');
  const originalDialog = dialog.showSaveDialog;
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: saved });
  await open('settings');
  await press('#tools');
  await press('[data-tool=save]');
  await until(() => fs.existsSync(saved) && fs.readFileSync(saved, 'utf8').includes('Test site'));
  dialog.showSaveDialog = originalDialog;
  const originalPrint = site.print;
  let printed = false;
  site.print = (options) => {
    printed = options.silent === false;
  };
  await open('settings');
  await press('#tools');
  await press('[data-tool=print]');
  await until(() => printed);
  site.print = originalPrint;
  await open('settings');
  assert.equal(children()[0].webContents, site);
  await press('#custom');
  assert.ok(
    await site.executeJavaScript(
      "document.visibilityState==='visible' && scrollY===500 && window.testState===42",
    ),
  );
  await dismiss();
  await open('settings');
  await dismiss();
  await open('downloads');
  assert.equal(children()[0].webContents, site);
  await until(() => panelJs("!!$('#transfers .transfer')"));
  assert.ok(
    await site.executeJavaScript(
      "document.visibilityState==='visible' && scrollY===500 && window.testState===42",
    ),
  );
  assert.equal(fs.readFileSync(target, 'utf8'), 'Kivox test');
  await until(() =>
    panelJs("!!$('#transfers [data-scan]') && !$('#transfers [data-scan=scanning]')"),
  );
  await panelJs("document.querySelector('#transfers button:last-child').click()");
  await until(() => panelJs("!document.querySelector('.transfer')"));
  assert.ok(fs.existsSync(target));
  await panelJs("document.querySelector('#dismiss').click()");
  await until(() => firstWindow.contentView.children.length === 1);
  assert.equal(children()[0].webContents, site);
  assert.equal(await site.executeJavaScript('scrollY'), 500);
  await click('#star');
  await until(() => js("document.querySelector('#star').getAttribute('aria-pressed')==='true'"));
  await open('bookmarks');
  await until(() =>
    panelJs("document.querySelector('#items .entry strong')?.textContent==='Test site'"),
  );
  await dismiss();
  await site.executeJavaScript(
    "localStorage.setItem('test','regular');document.cookie='test=regular'",
  );
  async function openPrivate() {
    await click('#private');
    await until(() => js("!document.querySelector('#privateNotice').hidden"));
    assert.ok(
      await js(
        "document.querySelector('#privateNotice').getBoundingClientRect().bottom > document.querySelector('#clock').getBoundingClientRect().top",
      ),
    );
    await js(
      "document.querySelector('#url').value=" +
        JSON.stringify(url + 'private') +
        ";document.querySelector('#urlform').requestSubmit()",
    );
    await until(() => panel()?.getURL() === url + 'private' && !panel().isLoading());
    const wc = panel();
    assert.notEqual(wc.session, site.session);
    assert.ok(!wc.session.isPersistent());
    assert.ok(await wc.executeJavaScript("!localStorage.getItem('test')&&!document.cookie"));
    return wc;
  }
  async function closePrivate() {
    await click('#tabs .tab.active button:last-child');
    await until(() => panel() === site);
    assert.equal(await site.executeJavaScript('localStorage.getItem("test")'), 'regular');
  }
  const firstPrivate = await openPrivate();
  await firstPrivate.executeJavaScript(
    "localStorage.setItem('test','private');document.cookie='test=private'",
  );
  await open('settings');
  await press('#passwords');
  assert.ok(
    await panelJs("document.querySelector('#passwordStatus').textContent.includes('инкогнито')"),
  );
  await dismiss();
  const firstSession = firstPrivate.session;
  const privateTarget = path.join(app.getPath('userData'), 'private-download.txt');
  firstSession.once('will-download', (_, item) => item.setSavePath(privateTarget));
  await firstPrivate.executeJavaScript("document.querySelector('[download]').click()", true);
  await until(() => fs.existsSync(privateTarget));
  await open('downloads');
  await until(() =>
    panelJs("document.querySelector('#transfers').textContent.includes('private-download.txt')"),
  );
  await dismiss();
  await closePrivate();
  await open('downloads');
  await until(() =>
    panelJs("document.querySelector('#transfers p')?.textContent.includes('пока нет')"),
  );
  await dismiss();
  const nextPrivate = await openPrivate();
  assert.notEqual(nextPrivate.session, firstSession);
  await click('#private');
  await until(() => panel() === site);
  await until(() => js("document.querySelector('#privateNotice').hidden"));
  await open('history');
  await until(() => panelJs("!!document.querySelector('#items .entry')"));
  assert.ok(await panelJs("!!document.querySelector('#items .favicon')"));
  const history = await panelJs("document.querySelector('#items').textContent");
  assert.ok(history.includes('/two') && !history.includes('/private'));
  await press('#clear');
  await press('#erase');
  await until(() => panelJs("document.querySelector('#items').textContent==='История пуста'"));
  await dismiss();
  await open('bookmarks');
  await until(() => panelJs("!!document.querySelector('#items .entry')"));
  await press('#items .entry button:last-child');
  await until(() => js("document.querySelector('#star').getAttribute('aria-pressed')==='false'"));
  await dismiss();
  for (const name of ['window', 'privateWindow']) {
    await open('settings');
    await press('#windows');
    await press('[data-tool=' + name + ']');
    await until(() => BrowserWindow.getAllWindows().length === 2);
    const second = BrowserWindow.getAllWindows().find((w) => w !== firstWindow);
    const other = (code) => second.webContents.executeJavaScript(code);
    await until(() => other("!!document.querySelector('.tab.active')"));
    assert.equal(
      await other("!document.querySelector('#privateNotice').hidden"),
      name === 'privateWindow',
    );
    assert.ok(await other("!document.querySelector('#tour').open"));
    await other("document.querySelector('#new').click()");
    await until(() => other("document.querySelectorAll('.tab').length===2"));
    assert.equal(
      await other("!document.querySelector('#privateNotice').hidden"),
      name === 'privateWindow',
    );
    assert.equal(panel(), site);
    if (name === 'privateWindow') {
      await click('#private');
      await until(() => js("!document.querySelector('#privateNotice').hidden"));
      await other("document.querySelector('.tab.active button:last-child').click()");
      await until(() => other("document.querySelectorAll('.tab').length===1"));
      await other("document.querySelector('#private').click()");
    } else second.close();
    await until(() => BrowserWindow.getAllWindows().length === 1);
    if (name === 'privateWindow') {
      await until(() => js("document.querySelector('#privateNotice').hidden"));
      await click('.tab:last-child button:last-child');
      await until(() => js("document.querySelectorAll('.tab').length===2"));
    }
    assert.equal(panel(), site);
  }
  await open('settings');
  await press('#windows');
  await press('[data-tool=new]');
  await until(() => js("document.querySelectorAll('.tab').length===3"));
  await until(() => children().length === 0);

  const web = session.fromPartition('persist:kivox-web');
  const fixture = 'https://account.example.test/';
  web.protocol.handle(
    'https',
    () =>
      new Response('<form><input id="login"><input type=password id="pwd"></form>', {
        headers: { 'content-type': 'text/html' },
      }),
  );
  await js(
    "document.querySelector('#url').value=" +
      JSON.stringify(fixture) +
      ";document.querySelector('#urlform').requestSubmit()",
  );
  await until(() => panel()?.getURL() === fixture && !panel().isLoading());
  const account = panel();
  await account.executeJavaScript(
    "document.querySelector('#login').value='example';document.querySelector('#pwd').focus()",
  );
  account.focus();
  account.insertText('demo-password');
  await until(() => js("!document.querySelector('#offer').hidden"));
  async function enterPin(setup = false, pin = '012345') {
    await until(() => panelJs("document.querySelector('#pinForm')?.hidden === false"));
    assert.equal(await panelJs("document.querySelector('#pinConfirm').hidden"), !setup);
    await panelJs(
      "document.querySelector('#pin').value='" +
        pin +
        "';document.querySelector('#pinConfirm').value='" +
        (setup ? pin : '') +
        "';document.querySelector('#pinForm').requestSubmit()",
    );
  }
  await click('#showOffer');
  await until(() => panel()?.getURL().includes('panel=passwords') && !panel().isLoading());
  await enterPin(true);
  await until(() => panelJs("!document.querySelector('#savePassword').hidden"));
  await press('#savePassword');
  await until(() => panel() === account);
  await account.executeJavaScript("document.querySelector('form').reset()");
  await open('settings');
  await press('#passwords');
  await until(() => panelJs("!document.querySelector('#pinForm').hidden"));
  for (const command of ['list', 'fill', 'reveal', 'remove']) {
    const response = await panelJs("kivox.passwords('" + command + "',1)");
    assert.ok(response.locked && !response.entries && !response.password);
  }
  await enterPin(false, '123456');
  await until(() =>
    panelJs("document.querySelector('#passwordStatus').textContent.includes('Неверный')"),
  );
  await enterPin();
  await until(() => panelJs("!!document.querySelector('#accounts .action')"));
  await press('#accounts .action');
  await until(() => panel() === account);
  assert.ok(
    await account.executeJavaScript(
      "document.querySelector('#login').value==='example'&&document.querySelector('#pwd').value==='demo-password'",
    ),
  );
  await open('settings');
  await press('#passwords');
  await enterPin();
  await until(() => panelJs("!!document.querySelector('#accounts [data-icon=eye]')"));
  await press('#accounts [data-icon=eye]');
  await until(() =>
    panelJs("document.querySelector('#accounts code').textContent === 'demo-password'"),
  );
  firstWindow.emit('blur');
  await until(() =>
    panelJs(
      "!document.querySelector('#accounts .entry') && !document.querySelector('#pinForm').hidden",
    ),
  );
  assert.ok((await panelJs("kivox.passwords('reveal',1)")).locked);
  await enterPin();
  await until(() => panelJs("!document.querySelector('#lockVault').hidden"));
  await press('#changePin');
  await until(() => panelJs("!$('#newPin').hidden && !$('#accounts .entry')"));
  assert.ok((await panelJs("kivox.passwords('reveal',1)")).locked);
  await press('#changePin');
  await until(() => panelJs("$('#newPin').hidden && !$('#pinForm').hidden"));
  await enterPin();
  await until(() => panelJs("!$('#lockVault').hidden"));
  await press('#lockVault');
  await until(() =>
    panelJs(
      "!document.querySelector('#accounts .entry') && !document.querySelector('#pinForm').hidden",
    ),
  );
  await press('#changePin');
  await until(() => panelJs("!$('#newPin').hidden"));
  async function changePin(current, confirm, message) {
    await panelJs(
      "$('#pin').value='" +
        current +
        "';$('#newPin').value='123457';$('#pinConfirm').value='" +
        confirm +
        "';$('#pinForm').requestSubmit()",
    );
    await until(() => panelJs("$('#passwordStatus').textContent.includes('" + message + "')"));
    assert.ok(await panelJs("!$('#newPin').value && !$('#pin').value && !$('#pinConfirm').value"));
  }
  await changePin('012345', '000000', 'не совпадают');
  await changePin('123456', '123457', 'Неверный');
  await changePin('012345', '123457', 'изменён');
  assert.ok((await panelJs("kivox.passwords('list')")).locked);
  await enterPin();
  await until(() => panelJs("$('#passwordStatus').textContent.includes('Неверный')"));
  await enterPin(false, '123457');
  await until(() => panelJs("!!document.querySelector('#accounts [data-icon=trash-2]')"));
  await press('#accounts [data-icon=eye]');
  await until(() => panelJs("$('#accounts code').textContent === 'demo-password'"));
  await press('#accounts [data-icon=trash-2]');
  assert.ok(
    await panelJs("document.querySelector('.deletePrompt').textContent.includes('Вы уверены?')"),
  );
  await press('.deletePrompt button:first-child');
  assert.ok(await panelJs("!!document.querySelector('#accounts .entry')"));
  await press('#accounts [data-icon=trash-2]');
  await press('.deletePrompt button:last-child');
  await until(() => panelJs("!document.querySelector('#accounts .entry')"));
  await dismiss();
  web.protocol.unhandle('https');
  server.close();
  console.log(
    'PASS: tour, windows, private tabs, tools, PIN, password prompts, clock, shortcuts, tabs, isolated navigation, settings, history, bookmarks, private sessions and downloads',
  );
}
run()
  .then(() => app.exit(0))
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
