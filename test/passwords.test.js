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

test('PIN setup requires confirmation, a live panel and preserves existing logins', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const os = keychain();
  const store = new PasswordStore(db, os, 'linux');
  await store.save('https://example.test', 'user', 'existing');
  const pin = '012345';
  const setup = (code, confirm, active = true) =>
    store.pin.authorize('setup', { pin: code, confirm }, () => active);
  for (const invalid of ['12345', '1'.repeat(13), '12345a', '１２３４５６', null])
    assert.match(await setup(invalid, invalid), /цифр/);
  assert.match(await setup(pin, '999999'), /не совпадают/);
  assert.ok(await setup(pin, pin, false));
  assert.equal(store.pin.configured, false);
  assert.equal(await setup(pin, pin), null);
  assert.equal(store.pin.configured, true);
  assert.ok(await setup('999999', '999999'));
  const record = db.prepare('SELECT verifier FROM vault_pin').get();
  assert.ok(!Buffer.from(record.verifier).includes(pin));
  const reopened = new PasswordStore(db, os, 'linux');
  assert.equal(await reopened.pin.authorize('unlock', { pin }, () => true), null);
  assert.equal(await reopened.reveal(1), 'existing');
  const locked = new PasswordStore(db, keychain(), 'linux');
  await assert.rejects(locked.pin.authorize('unlock', { pin }, () => true));
});
test('PIN failures are serialized and the delay survives a restart', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const os = keychain();
  const store = new PasswordStore(db, os, 'linux');
  const pin = '987654321012';
  assert.equal(await store.pin.authorize('setup', { pin, confirm: pin }, () => true), null);
  const attempt = () => store.pin.authorize('unlock', { pin: '999999' }, () => true);
  const pending = attempt();
  assert.match(await attempt(), /идёт/);
  assert.match(await pending, /Неверный/);
  for (let i = 0; i < 3; i++) assert.match(await attempt(), /Неверный/);
  assert.match(await attempt(), /30 с/);
  const reopened = new PasswordStore(db, os, 'linux');
  const unlock = () => reopened.pin.authorize('unlock', { pin }, () => true);
  assert.match(await unlock(), /Повторите/);
  db.exec('UPDATE vault_pin SET retry=0');
  assert.equal(await unlock(), null);
  assert.equal(db.prepare('SELECT failures FROM vault_pin').get().failures, 0);
});

test('changing a PIN requires the old code and preserves encrypted logins across restarts', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const os = keychain();
  const store = new PasswordStore(db, os, 'linux');
  const pin = '012345',
    newPin = '001234567890';
  const next = { pin, newPin, confirm: newPin };
  const change = (params = {}, active = true) =>
    store.pin.authorize('change', { ...next, ...params }, () => active);
  const verifier = () => db.prepare('SELECT verifier FROM vault_pin').get().verifier;
  assert.ok(await change());
  assert.equal(await store.pin.authorize('setup', { pin, confirm: pin }, () => true), null);
  const original = verifier();
  await store.save('https://account.test', 'user', 'existing');
  const payload = () => db.prepare('SELECT payload FROM logins').get().payload;
  const before = payload();
  for (const invalid of [
    { pin: undefined },
    { newPin: '01234', confirm: '01234' },
    { newPin: pin, confirm: pin },
    { confirm: '123456' },
  ]) {
    assert.ok(await change(invalid));
  }
  assert.match(await change({ pin: '123456' }), /Неверный/);
  assert.ok(await change({}, false));
  const seal = os.encryptStringAsync;
  os.encryptStringAsync = async () => {
    throw Error('locked');
  };
  await assert.rejects(change(), /locked/);
  os.encryptStringAsync = seal;
  assert.deepEqual(verifier(), original);
  assert.equal(await store.pin.authorize('unlock', { pin }, () => true), null);
  assert.equal(await change(), null);
  const reopened = new PasswordStore(db, os, 'linux');
  assert.notDeepEqual(verifier(), original);
  assert.deepEqual(payload(), before);
  assert.match(await reopened.pin.authorize('unlock', { pin }, () => true), /Неверный/);
  assert.equal(await reopened.pin.authorize('unlock', { pin: newPin }, () => true), null);
  assert.equal(await reopened.reveal(1), 'existing');
});

test('changing a PIN and unlocking share the attempt limit', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const { pin } = new PasswordStore(db, keychain(), 'linux');
  const current = '123456';
  const params = { pin: '999999', newPin: '222222', confirm: '222222' };
  await pin.authorize('setup', { pin: current, confirm: current }, () => true);
  for (let i = 0; i < 4; i++)
    assert.match(await pin.authorize('change', params, () => true), /Неверный/);
  assert.match(await pin.authorize('unlock', params, () => true), /30 с/);
  assert.match(await pin.authorize('change', { ...params, pin: current }, () => true), /Повторите/);
});
