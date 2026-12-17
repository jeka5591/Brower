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
