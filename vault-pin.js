const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const derive = require('node:util').promisify(scrypt);
const valid = (pin) => typeof pin === 'string' && /^[0-9]{6,12}$/.test(pin);
const keyFor = (pin, salt) =>
  derive(pin, salt, 32, { N: 32768, r: 8, p: 2, maxmem: 64 * 1024 ** 2 });

// One verifier per profile. No plaintext PIN or reusable hash in the database.
class VaultPin {
  constructor(db, storage) {
    this.db = db;
    this.storage = storage;
    db.exec(`CREATE TABLE IF NOT EXISTS vault_pin (
      id INTEGER PRIMARY KEY CHECK(id=1), verifier BLOB NOT NULL,
      failures INTEGER NOT NULL DEFAULT 0, retry INTEGER NOT NULL DEFAULT 0
    )`);
  }

  get configured() {
    return !!this.db.prepare('SELECT 1 FROM vault_pin WHERE id=1').get();
  }

  async verify(row, pin) {
    const sealed = (await this.storage.decryptStringAsync(Buffer.from(row.verifier))).result;
    const record = Buffer.from(sealed, 'base64');
    if (record.length !== 48) throw Error('Invalid PIN record');
    const key = await keyFor(pin, record.subarray(0, 16));
    if (timingSafeEqual(record.subarray(16), key)) return null;
    const count = row.failures + 1;
    const wait = count < 5 ? 0 : Math.min(900, 30 * 2 ** (count - 5));
    this.db
      .prepare('UPDATE vault_pin SET failures=?, retry=? WHERE id=1')
      .run(count, Date.now() + wait * 1000);
    return wait ? 'Повторите через ' + wait + ' с.' : 'Неверный PIN-код.';
  }

  async authorize(command, input, active) {
    if (this.busy) return 'Проверка уже идёт. Повторите через секунду.';
    const pin = input?.pin;
    if (!valid(pin)) return 'Введите от 6 до 12 цифр.';
    const row = this.db.prepare('SELECT * FROM vault_pin WHERE id=1').get();
    if (row && row.retry > Date.now())
      return 'Повторите через ' + Math.ceil((row.retry - Date.now()) / 1000) + ' с.';
    if (row && !['unlock', 'change'].includes(command)) return 'PIN-код уже задан.';
    if (!row && command !== 'setup') return 'Сначала создайте PIN-код.';
    const next = command === 'change' ? input.newPin : pin;
    if (!valid(next)) return 'Новый PIN-код должен содержать от 6 до 12 цифр.';
    if (command !== 'unlock' && next !== input.confirm) return 'PIN-коды не совпадают.';
    if (command === 'change' && next === pin) return 'Новый PIN-код должен отличаться от текущего.';
    this.busy = true;
    try {
      if (row) {
        const error = await this.verify(row, pin);
        if (error) return error;
        if (command === 'unlock') {
          this.db.prepare('UPDATE vault_pin SET failures=0, retry=0 WHERE id=1').run();
          return null;
        }
      }
      const salt = randomBytes(16);
      const key = await keyFor(next, salt);
      const payload = await this.storage.encryptStringAsync(
        Buffer.concat([salt, key]).toString('base64'),
      );
      if (!active()) return 'Откройте раздел заново.';
      // Replace only the verifier we just checked, in one atomic write.
      if (row) {
        const result = this.db
          .prepare('UPDATE vault_pin SET verifier=?, failures=0, retry=0 WHERE id=1 AND verifier=?')
          .run(payload, row.verifier);
        if (!result.changes) return 'PIN-код изменился. Откройте раздел заново.';
      } else {
        this.db.prepare('INSERT INTO vault_pin(id,verifier) VALUES(1,?)').run(payload);
      }
      return null;
    } finally {
      this.busy = false;
    }
  }
}
module.exports = { VaultPin };
