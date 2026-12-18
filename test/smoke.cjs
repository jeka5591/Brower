const { app, BrowserWindow, webContents, session } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'kivox-smoke-')));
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
  const shell = BrowserWindow.getAllWindows()[0].webContents;
  const js = (code) => shell.executeJavaScript(code);
  await until(() => js("!!document.querySelector('.tab.active')"));
  await until(() => js("!!document.querySelector('time').getAttribute('datetime')"));
  const click = (selector) => js('document.querySelector(' + JSON.stringify(selector) + ').click()');
  await click('#settings');
  assert.ok(await js("document.querySelector('#panel').open"));
  await click('#themes button:last-child');
  await click('#walls [data-value=halo]');
  await click('#glassTime');
  await click('#surfaces button:last-child');
  assert.ok(
    await js(
      "document.body.matches('[data-theme=white].matte') && document.querySelector('main').dataset.wall==='halo' && !document.querySelector('time').classList.contains('icy')",
    ),
  );
  assert.ok(await js("!document.querySelector('#full,#walls [data-value=white]')"));
  await click('#glassTime');
  const faces = new Set();
  for (const face of ['classic', 'fine', 'digital']) {
    await click('#faces [data-value=' + face + ']');
    assert.equal(await js("document.querySelector('time').dataset.face"), face);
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
  await click('#reset');
  await click('#dismiss');
  await click('#engine');
  await click('#engines button:last-child');
  assert.ok(await js("JSON.parse(localStorage.getItem('kivox.appearance')).engine==='Google'"));
  await click('#shortcuts .shortcut:last-child button');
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
  await click('#save');
  assert.ok(
    await js("document.querySelector('#shortcuts img').parentNode.title==='https://example.org/'"),
  );
  await click('#shortcuts .shortcut:nth-last-child(2) .edit');
  await click('#remove');
  assert.ok(await js("!document.querySelector('#shortcuts img')"));
  await js("document.querySelector('#new').click()");
  await until(() => js("document.querySelectorAll('.tab').length===2"));
  const server = http.createServer((req, res) => {
    if (req.url === '/download') {
      res.setHeader('Content-Disposition', 'attachment; filename=test.txt');
      res.end('Kivox test');
    } else
      res.end(
        '<title>Test site</title><body style="height:3000px"><a href="/two">Next</a><a href="/download" download>File</a>',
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
  await guest().executeJavaScript("document.querySelector('a').click()", true);
  await until(() => js("document.querySelector('#url').value.endsWith('/two')"));
  await until(() => js("!document.querySelector('#back').disabled"));
  await js("document.querySelector('#back').click()");
  await until(() => !!guest());
  const target = path.join(app.getPath('userData'), 'test.txt');
  session
    .fromPartition('persist:kivox-web')
    .once('will-download', (_, item) => item.setSavePath(target));
  await until(() => !guest().isLoading());
  await guest().executeJavaScript("document.querySelector('[download]').click()", true);
  await until(() => fs.existsSync(target));
  const site = guest();
  await site.executeJavaScript('window.scrollTo(0,500);window.testState=42');
  await click('#downloads');
  const children = () => BrowserWindow.getAllWindows()[0].contentView.children;
  await until(() => children().length === 2);
  assert.equal(children()[0].webContents, site);
  const layer = children()[1].webContents;
  const panelJs = (code) => layer.executeJavaScript(code);
  await until(() => panelJs("document.querySelector('#transfers')?.textContent.includes('Готово')"));
  assert.ok(
    await site.executeJavaScript(
      "document.visibilityState==='visible' && scrollY===500 && window.testState===42",
    ),
  );
  assert.equal(fs.readFileSync(target, 'utf8'), 'Kivox test');
  await panelJs("document.querySelector('#transfers button:last-child').click()");
  await until(() => panelJs("!document.querySelector('.transfer')"));
  assert.ok(fs.existsSync(target));
  await panelJs("document.querySelector('#dismiss').click()");
  await until(() => BrowserWindow.getAllWindows()[0].contentView.children.length === 1);
  assert.equal(children()[0].webContents, site);
  assert.equal(await site.executeJavaScript('scrollY'), 500);
  server.close();
  console.log('PASS: themes, clock, shortcuts, tabs, isolated navigation, history and file download');
}
run()
  .then(() => app.exit(0))
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
