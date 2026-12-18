const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { PasswordStore, httpsOrigin } = require('../passwords');
const keychain = require('./vault-fixture.cjs');
test('only explicit HTTPS origins can store or retrieve logins', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const service = keychain();
  const store = new PasswordStore(db, service, 'linux');
  const origin = 'https://account.example';
  for (const url of [
    'http://example.org',
    'file:///test',
    'https://me:pass@account.example',
    'data:,test',
  ])
    assert.equal(httpsOrigin(url), null);
  await assert.rejects(store.save('http://account.example', 'test', 'demo'));
  await store.save(origin, 'alice', 'demo123');
  const row = db.prepare('SELECT * FROM logins').get();
  assert.ok(!Buffer.from(row.payload).includes('demo123'));
  const reopened = new PasswordStore(db, service, 'linux');
  assert.deepEqual((await reopened.list()).entries, [{ id: row.id, username: 'alice', origin }]);
  for (const other of [
    'https://account.example:444',
    'https://account.example.evil',
    'http://account.example',
    'https://shop.account.example',
  ])
    assert.equal(await reopened.get(row.id, other), null);
  await reopened.save(origin, 'alice', 'updated');
  assert.equal((await reopened.list()).entries.length, 1);
  assert.equal((await reopened.get(row.id, origin)).password, 'updated');
  reopened.enabled = false;
  assert.equal(store.enabled, false);
  await assert.rejects(store.save(origin, 'bob', 'demo456'));
  reopened.remove(row.id);
  assert.equal(await store.get(row.id, origin), null);
});
test('does not store credentials with insecure or unavailable system storage', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  for (const backend of ['unknown', 'basic_text']) {
    const store = new PasswordStore(db, keychain(backend), 'linux');
    assert.equal(await store.available(), false);
    await assert.rejects(store.save('https://account.example', 'test', 'example'));
  }
  assert.equal(db.prepare('SELECT count(*) n FROM logins').get().n, 0);
});
