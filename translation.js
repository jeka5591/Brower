const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const registry = require('./languages.json');
const { readPage } = require('./site-content');
// Use the runtime's HTTP proxy settings for model downloads when provided.
let proxyFromEnv = false;
if (process.env.HTTPS_PROXY || process.env.https_proxy) {
  try {
    require('node:http').setGlobalProxyFromEnv();
    proxyFromEnv = true;
  } catch {
    /* Keep the system proxy if the configured URL is invalid. */
  }
}
const bundled = ['enru', 'ruen'];

function verify(buffer, file) {
  if (
    buffer.length !== file.size ||
    createHash('sha256').update(buffer).digest('hex') !== (file.hash || file.sha256)
  )
    throw Error('Invalid language pack');
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
}

async function bundledFile(root, key, name) {
  const dir = path.join(root, '@langle', 'mt-' + key.slice(0, 2) + '-' + key.slice(2));
  const manifest = JSON.parse(await fs.readFile(path.join(dir, 'manifest.json'), 'utf8'));
  const file = manifest.files[name];
  const parts = await Promise.all(file.parts.map((p) => fs.readFile(path.join(dir, p.path))));
  return verify(Buffer.concat(parts), file);
}

async function optionalFile(dir, file, fetcher, signal) {
  const dest = path.join(dir, file.hash);
  try {
    return verify(await fs.readFile(dest), file);
  } catch {}
  const response = await fetcher(
    'https://firefox-settings-attachments.cdn.mozilla.net/main-workspace/translations-models/' +
      file.path,
    { signal, credentials: 'omit', redirect: 'error' },
  );
  if (!response.ok) throw Error('Language pack unavailable');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > file.size) throw Error('Oversized language pack');
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  const result = verify(bytes, file);
  await fs.mkdir(dir, { recursive: true });
  const tmp = dest + '.' + randomUUID();
  await fs.writeFile(tmp, bytes);
  await fs.rename(tmp, dest);
  return result;
}

async function model(key, root, cache, fetcher, signal) {
  if (typeof key !== 'string' || !(bundled.includes(key) || Object.hasOwn(registry, key)))
    throw Error('Unknown language');
  const load = (name) =>
    bundled.includes(key)
      ? bundledFile(root, key, name)
      : optionalFile(cache, registry[key][name], fetcher, signal);
  const vocab = registry[key]?.srcvocab ? ['srcvocab', 'trgvocab'] : ['vocab'];
  const [model, shortlist, ...vocabs] = await Promise.all(['model', 'lex', ...vocab].map(load));
  return { model, shortlist, vocabs };
}

function bindTranslation(panel, site, isCurrent) {
  const { app, net } = require('electron');
  const packaged = app.isPackaged;
  const root = path.join(__dirname, packaged ? 'vendor' : 'node_modules');
  const cache = path.join(app.getPath('userData'), 'languages');
  const page = site?.getURL(),
    frame = site?.mainFrame;
  const active = () =>
    isCurrent() && site && !site.isDestroyed() && site.mainFrame === frame && site.getURL() === page;
  const id = randomUUID();
  const controller = new AbortController();
  panel.once('destroyed', () => {
    controller.abort();
    if (site && !site.isDestroyed() && site.mainFrame === frame)
      readPage(site, 'discard', id).catch(() => {});
  });
  panel.ipc.handle('translation', async (event, command, data) => {
    if (!isCurrent() || event.senderFrame !== panel.mainFrame) return null;
    if (command === 'inspect') {
      const info = active() ? await readPage(site, 'inspect') : {};
      const installed = new Set(await fs.readdir(cache).catch(() => []));
      const missing = {};
      for (const [key, files] of Object.entries(registry)) {
        missing[key] = Object.values(files).reduce(
          (n, f) => n + (installed.has(f.hash) ? 0 : f.size),
          0,
        );
      }
      return { ...info, packaged, missing };
    }
    if (command === 'model') {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180000)]);
      return model(data, root, cache, proxyFromEnv ? fetch : (...args) => net.fetch(...args), signal);
    }
    if (!active()) return null;
    if (command === 'collect') return readPage(site, 'collect', id);
    if (command === 'apply' && Array.isArray(data))
      return readPage(site, 'apply', { id, results: data });
    if (command === 'restore') return readPage(site, 'restore');
    return null;
  });
}
module.exports = { bindTranslation, model, verify };
