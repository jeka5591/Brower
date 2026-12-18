const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Library } = require('../library');

test('history and bookmarks survive relaunch and are deleted independently', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kivox-test-'));
  const file = path.join(dir, 'library.sqlite');
  let library = new Library(file);
  t.after(() => {
    library.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const url = 'https://example.org/';
  const id = library.record(url, 'Example');
  library.retitle(id, 'Проверка');
  library.toggle(url, 'Пример');
  library.db.close();
  library = new Library(file);
  assert.ok(library.has(url));
  assert.equal(library.query('history', { search: 'проверка' })[0].url, url);
  assert.equal(library.query('bookmarks', { search: 'ПРИМЕР' })[0].url, url);
  library.clearHistory();
  assert.deepEqual(library.query('history'), []);
  assert.ok(library.has(url));
  library.toggle(url, 'Пример');
  assert.ok(!library.has(url));
  assert.equal(library.record('file:///test', 'local'), null);
});
