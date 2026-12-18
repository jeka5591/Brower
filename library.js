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
    if (
      !this.db
        .prepare('PRAGMA table_info(history)')
        .all()
        .some((column) => column.name === 'favicon')
    ) {
      this.db.exec(`
        BEGIN;
        ALTER TABLE history ADD COLUMN favicon TEXT;
        DELETE FROM history WHERE id NOT IN (SELECT MAX(id) FROM history GROUP BY url);
        CREATE UNIQUE INDEX history_url ON history(url);
        COMMIT;
      `);
    }
    this.saved = this.db.prepare('SELECT 1 FROM bookmarks WHERE url=?');
  }
  has(url) {
    return !!this.saved.get(url);
  }
  record(url, title, favicon = null) {
    if (!webURL(url)) return null;
    const result = this.db
      .prepare(
        `INSERT INTO history(url,title,visited,favicon) VALUES(?,?,?,?)
        ON CONFLICT(url) DO UPDATE SET id=excluded.id,title=excluded.title,
          visited=excluded.visited,favicon=COALESCE(excluded.favicon,history.favicon)
        RETURNING id`,
      )
      .get(url, title, Date.now(), favicon);
    return result.id;
  }
  setFavicon(id, favicon) {
    if (id) this.db.prepare('UPDATE history SET favicon=? WHERE id=?').run(favicon, id);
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
