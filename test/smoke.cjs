const {app,BrowserWindow,webContents}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'kivox-smoke-')));
require('../main');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn){
  for(let i=0;i<120;i++){if(await fn())return;await pause(100);}
  throw new Error('Проверка превысила время ожидания: '+fn);
}
async function run(){
  await app.whenReady();
  const shell=BrowserWindow.getAllWindows()[0].webContents;
  const js=code=>shell.executeJavaScript(code);
  await until(()=>js("!!document.querySelector('.tab.active')"));
  await js("document.querySelector('#custom').click()");
  assert.ok(await js("document.querySelector('dialog').open"));
  await js("const s=document.querySelector('[name=wall]');s.value='Ночной фьорд';s.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#dismiss').click();");
  assert.equal(await js("document.querySelector('#caption').textContent"),'Ночной фьорд');
  await js("document.querySelector('#new').click()");
  await until(()=>js("document.querySelectorAll('.tab').length===2"));
  const server=http.createServer((_,res)=>res.end('<title>Test site</title><a href="/two">Next</a>'));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port+'/';
  await js("document.querySelector('#url').value="+JSON.stringify(url)+";document.querySelector('#urlform').requestSubmit()");
  const guest=()=>webContents.getAllWebContents().find(w=>w.getURL()===url);
  await until(()=>guest()?.getTitle()==='Test site');
  assert.equal(await guest().executeJavaScript("typeof window.kivox+' '+typeof require"),'undefined undefined');
  await guest().executeJavaScript("document.querySelector('a').click()",true);
  await until(()=>js("document.querySelector('#url').value.endsWith('/two')"));
  await until(()=>js("!document.querySelector('#back').disabled"));
  await js("document.querySelector('#back').click()");
  await until(()=>!!guest());
  server.close();
  console.log('PASS: settings, tab creation, site navigation, isolation and history');
}
run().then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
