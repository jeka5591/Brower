const { test } = require('node:test');
const assert = require('node:assert/strict');
const { translationURL } = require('../page-tools');
test('send only the requested page or text to translation, rejecting stale and credential URLs', () => {
  const page = 'https://example.org/a?x=a&y=b#private';
  const lang = 'ru';
  const translated = new URL(translationURL({ lang, page }, page));
  assert.equal(translated.host, 'translate.google.com');
  assert.equal(translated.searchParams.get('u'), page.split('#')[0]);
  const text = 'a + b = c & д';
  const query = new URL(translationURL({ text, page, lang }, page));
  assert.equal(query.searchParams.get('text'), text);
  assert.ok(!query.href.includes('example.org'));
  assert.equal(translationURL({ lang, page }, 'https://example.org/b'), null);
  for (const url of ['file:///test', 'https://user:pw@example.org']) {
    assert.equal(translationURL({ lang, page: url }, url), null);
  }
});
