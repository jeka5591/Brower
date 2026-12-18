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

test('migrates duplicates and keeps one fresh record with the icon for each address', () => {
  const { DatabaseSync } = require('node:sqlite');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kivox-migrate-'));
  const file = path.join(dir, 'library.sqlite');
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE history(id INTEGER PRIMARY KEY AUTOINCREMENT,url TEXT,title TEXT,visited INTEGER);
    INSERT INTO history(url,title,visited) VALUES('https://site.test/','old',1),('https://site.test/','latest',2);`);
  old.close();
  const library = new Library(file);
  try {
    const [entry] = library.query('history');
    assert.equal(entry.title, 'latest');
    library.setFavicon(entry.id, 'icon');
    library.record('https://site.test/page', 'another');
    const fresh = library.record(entry.url, 'reopened');
    library.retitle(entry.id, 'stale title');
    const rows = library.query('history');
    assert.equal(rows.length, 2);
    assert.equal(rows[0].id, fresh);
    assert.equal(rows[0].title, 'reopened');
    assert.equal(rows[0].favicon, 'icon');
    library.clearHistory();
    library.setFavicon(fresh, 'late icon');
    assert.equal(library.query('history').length, 0);
  } finally {
    library.db.close();
    fs.rmSync(dir, { recursive: true });
  }
});
