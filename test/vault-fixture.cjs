// Stand-in for the OS keychain on headless runners. Only used with dummy logins.
const { randomBytes } = require('node:crypto');
module.exports = function keychain(backend = 'gnome_libsecret') {
  const entries = new Map();
  return {
    isAsyncEncryptionAvailable: async () => true,
    getSelectedStorageBackend: () => backend,
    async encryptStringAsync(value) {
      const key = randomBytes(32);
      entries.set(key.toString('hex'), value);
      return key;
    },
    async decryptStringAsync(key) {
      const result = entries.get(key.toString('hex'));
      if (!result) throw Error('locked');
      return { result };
    },
  };
};
