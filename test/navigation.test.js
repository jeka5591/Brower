const test=require('node:test');
const assert=require('node:assert/strict');
const {destination,webURL}=require('../navigation');
test('Оба поисковика сохраняют специальные символы',()=>{
  for(const [engine,host,key] of [['Google','www.google.com','q'],['Яндекс','yandex.ru','text']]){
    const url=new URL(destination('часы & стекло +',engine));
    assert.equal(url.host,host);assert.equal(url.searchParams.get(key),'часы & стекло +');
  }
});
test('Адрес, явный поиск и запрещённые схемы',()=>{
  assert.equal(destination('example.com'),'https://example.com/');
  assert.equal(destination('http://localhost:9000/a'),'http://localhost:9000/a');
  assert.equal(new URL(destination('example.com','Google',true)).host,'www.google.com');
  assert.equal(webURL('file:///etc/hosts'),null);
  assert.equal(webURL('javascript:alert(1)'),null);
  assert.equal(destination('   '),null);
});

test('credentials are not navigated to or sent to search', () => {
  for (const url of ['https://example.org@other.test/', 'http://user:pass@host.test']) {
    assert.equal(webURL(url), null);
    assert.equal(destination(url), null);
    assert.equal(destination(url, 'Google', true), null);
  }
  assert.ok(webURL('https://example.org/@name'));
});
test('warn about executable, disguised and script downloads', () => {
  const { riskyDownload } = require('../navigation');
  for (const name of ['report.pdf.EXE ', 'file.cmd.', 'abc\u202etxt', 'test.ps1', 'open.desktop'])
    assert.ok(riskyDownload(name, ''));
  assert.ok(riskyDownload('photo', 'application/x-executable'));
  assert.equal(riskyDownload('notes.txt', 'text/plain'), false);
});
test('release notes cover this version and identify its predecessor', () => {
  const release = require('../release.json');
  assert.equal(release.version, require('../package.json').version);
  assert.ok(require('../updates').newer(release.version, release.previous));
  assert.ok(release.changes.length && !release.plans);
});
