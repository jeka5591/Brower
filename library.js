const { DatabaseSync } = require('node:sqlite');
const { webURL } = require('./navigation');

class Library {
  constructor(filename) {
    this.db = new DatabaseSync(filename);
    this.db.function('fold', (value) => value.toLowerCase());
    this.db.exec(`
      PRAGMA busy_timeout=2000;
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY AUTOINCREMENT, url TEXT, title TEXT, visited INTEGER);
      CREATE TABLE IF NOT EXISTS bookmarks(id INTEGER PRIMARY KEY AUTOINCREMENT, url TEXT UNIQUE, title TEXT, visited INTEGER);
    `);
    this.saved = this.db.prepare('SELECT 1 FROM bookmarks WHERE url=?');
  }
  has(url) {
    return !!this.saved.get(url);
  }
  record(url, title) {
    if (!webURL(url)) return null;
    const result = this.db
      .prepare('INSERT INTO history(url,title,visited) VALUES(?,?,?)')
      .run(url, title, Date.now());
    return result.lastInsertRowid;
  }
  retitle(id, title) {
    if (id) this.db.prepare('UPDATE history SET title=? WHERE id=?').run(title, id);
  }
  toggle(url, title) {
    if (!webURL(url)) return;
    if (this.has(url)) this.db.prepare('DELETE FROM bookmarks WHERE url=?').run(url);
    else
      this.db
        .prepare('INSERT INTO bookmarks(url,title,visited) VALUES(?,?,?)')
        .run(url, title, Date.now());
  }
  query(type, { search = '', offset = 0 } = {}) {
    const table = type === 'history' ? 'history' : 'bookmarks';
    if (!search)
      return this.db
        .prepare('SELECT * FROM ' + table + ' ORDER BY id DESC LIMIT 100 OFFSET ?')
        .all(offset);
    const needle = search.toLowerCase();
    return this.db
      .prepare(
        'SELECT * FROM ' +
          table +
          ' WHERE instr(fold(url),?) OR instr(fold(title),?) ORDER BY id DESC LIMIT 100 OFFSET ?',
      )
      .all(needle, needle, offset);
  }
  remove(type, id) {
    const table = type === 'history' ? 'history' : 'bookmarks';
    this.db.prepare('DELETE FROM ' + table + ' WHERE id=?').run(id);
  }
  clearHistory() {
    this.db.exec('DELETE FROM history');
  }
}
module.exports = { Library };
