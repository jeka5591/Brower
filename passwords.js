const { VaultPin } = require('./vault-pin');
// The key stays with the operating system. Never fall back to Chromium's
// shared Linux basic_text key or write a plaintext index of accounts.
function httpsOrigin(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' && !u.username && !u.password) return u.origin;
  } catch {}
  return null;
}
class PasswordStore {
  constructor(db, storage, platform = process.platform) {
    this.db = db;
    this.storage = storage;
    this.platform = platform;
    this.pin = new VaultPin(db, storage);
    db.exec(`CREATE TABLE IF NOT EXISTS logins(id INTEGER PRIMARY KEY AUTOINCREMENT, payload BLOB NOT NULL);
  CREATE TABLE IF NOT EXISTS options(key TEXT PRIMARY KEY,value INTEGER NOT NULL);`);
  }
  get enabled() {
    return this.db.prepare("SELECT value FROM options WHERE key='offer'").get()?.value !== 0;
  }
  set enabled(value) {
    this.db.prepare("INSERT OR REPLACE INTO options VALUES('offer',?)").run(value ? 1 : 0);
  }
  async available() {
    try {
      if (!(await this.storage.isAsyncEncryptionAvailable())) return false;
      return (
        this.platform !== 'linux' ||
        ['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'].includes(
          this.storage.getSelectedStorageBackend(),
        )
      );
    } catch {
      return false;
    }
  }
  async read(row) {
    const { result } = await this.storage.decryptStringAsync(Buffer.from(row.payload));
    return JSON.parse(result);
  }
  async list() {
    if (!(await this.available())) return { available: false, entries: [] };
    const entries = [];
    for (const row of this.db.prepare('SELECT * FROM logins ORDER BY id DESC').all()) {
      try {
        const { origin, username } = await this.read(row);
        entries.push({ id: row.id, origin, username });
      } catch {
        entries.push({ id: row.id, unreadable: true });
      }
    }
    return { available: true, entries };
  }
  async save(origin, username, password) {
    if (
      !this.enabled ||
      !origin ||
      httpsOrigin(origin) !== origin ||
      typeof username !== 'string' ||
      !username.trim() ||
      username.length > 512 ||
      typeof password !== 'string' ||
      !password ||
      password.length > 4096
    )
      throw Error('Invalid login');
    const { available, entries } = await this.list();
    if (!available) throw Error('Locked');
    const match = entries.find((x) => x.origin === origin && x.username === username);
    const payload = await this.storage.encryptStringAsync(
      JSON.stringify({ origin, username, password }),
    );
    if (!this.enabled) throw Error('Disabled');
    if (match) this.db.prepare('UPDATE logins SET payload=? WHERE id=?').run(payload, match.id);
    else this.db.prepare('INSERT INTO logins(payload) VALUES(?)').run(payload);
  }
  async reveal(id) {
    if (!(await this.available())) return null;
    const row = this.db.prepare('SELECT payload FROM logins WHERE id=?').get(id);
    return row ? (await this.read(row)).password : null;
  }
  async get(id, origin) {
    if (!origin || httpsOrigin(origin) !== origin || !(await this.available())) return null;
    const row = this.db.prepare('SELECT * FROM logins WHERE id=?').get(id);
    if (!row) return null;
    const account = await this.read(row);
    return account.origin === origin ? account : null;
  }
  remove(id) {
    this.db.prepare('DELETE FROM logins WHERE id=?').run(id);
  }
}
module.exports = { PasswordStore, httpsOrigin };
