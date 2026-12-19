const { test } = require('node:test');
const assert = require('node:assert/strict');
const { TranslationEngine, model, verify } = require('../translation');
const path = require('node:path');
const { EventEmitter } = require('node:events');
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

function fakeHost() {
  const host = new EventEmitter();
  host.ipc = new EventEmitter();
  host.isDestroyed = () => false;
  host.calls = [];
  host.send = (_, { id, name, args }) => {
    host.calls.push(name);
    if (name === 'stop') return;
    const result = name === 'translate' ? args[0].texts.map((text) => ({ target: text })) : null;
    queueMicrotask(() => host.ipc.emit('bergamot-result', {}, { id, result }));
  };
  return host;
}

test('loads both pivot packs alongside WASM, reuses them and expires after 60 idle seconds', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const host = fakeHost();
  const loads = [];
  const engine = new TranslationEngine(host, false, async (pair) => loads.push(pair));
  const route = [
    { from: 'fr', to: 'en' },
    { from: 'en', to: 'ru' },
  ];
  const first = engine.run(route, ['one', 'two']);
  assert.deepEqual(host.calls, ['initialize']);
  assert.deepEqual(loads, ['fren', 'enru']);
  assert.deepEqual(await first, ['one', 'two']);
  t.mock.timers.tick(59000);
  await engine.run(route, ['three']);
  t.mock.timers.tick(59999);
  assert.deepEqual(host.calls, [
    'initialize',
    'loadTranslationModel',
    'loadTranslationModel',
    'translate',
    'translate',
  ]);
  t.mock.timers.tick(1);
  assert.equal(host.calls.at(-1), 'stop');
  await engine.run(route, ['again']);
  assert.deepEqual(loads, ['fren', 'enru', 'fren', 'enru']);
  engine.stop();
});

test('cancellation aborts a pending pack and a retry starts a fresh worker', async () => {
  const host = fakeHost();
  const engine = new TranslationEngine(host, false, (key, signal) =>
    key === 'fren'
      ? new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(Error('aborted')));
        })
      : {},
  );
  const first = engine.prepare([{ from: 'fr', to: 'en' }]);
  await new Promise((resolve) => setImmediate(resolve));
  engine.stop();
  await assert.rejects(first, /aborted/);
  assert.deepEqual(await engine.run([{ from: 'ru', to: 'en' }], ['text']), ['text']);
  assert.deepEqual(host.calls, [
    'initialize',
    'stop',
    'initialize',
    'loadTranslationModel',
    'translate',
  ]);
  engine.stop();
});
