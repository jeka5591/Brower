const { test } = require('node:test');
const assert = require('node:assert/strict');
const { model, verify } = require('../translation');
const path = require('node:path');
const registry = require('../languages.json');

test('packaged English and Russian models load offline and match their hashes', async () => {
  for (const key of ['enru', 'ruen']) {
    const files = await model(key, path.resolve(__dirname, '../node_modules'), null, () =>
      assert.fail('Network request'),
    );
    assert.ok(files.model.byteLength > 1000000 && files.shortlist.byteLength > 0);
    assert.equal(files.vocabs.length, 1);
  }
});
test('only registered, checksum-verified translation files can be loaded', async () => {
  await assert.rejects(model('../other'), /Unknown language/);
  assert.throws(() => verify(Buffer.from('bad'), { size: 3, hash: 'invalid' }), /Invalid/);
  for (const [pair, files] of Object.entries(registry)) {
    assert.ok(registry[pair.slice(2) + pair.slice(0, 2)]);
    assert.ok(files.model && files.lex && (files.vocab || (files.srcvocab && files.trgvocab)));
    for (const entry of Object.values(files)) {
      assert.match(entry.hash, /^[a-f0-9]{64}$/);
      assert.match(entry.path, /^[\w.-]+$/);
      assert.ok(entry.size > 0);
    }
  }
});
