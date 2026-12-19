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
  if (!buffer.byteOffset && buffer.byteLength === buffer.buffer.byteLength) return buffer.buffer;
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
}

async function bundledFiles(root, key) {
  const dir = path.join(root, '@langle', 'mt-' + key.slice(0, 2) + '-' + key.slice(2));
  const manifest = JSON.parse(await fs.readFile(path.join(dir, 'manifest.json'), 'utf8'));
  return async (name) => {
    const file = manifest.files[name];
    const parts = await Promise.all(file.parts.map((p) => fs.readFile(path.join(dir, p.path))));
    return verify(parts.length === 1 ? parts[0] : Buffer.concat(parts), file);
  };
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
  try {
    await fs.writeFile(tmp, bytes, { signal });
    await fs.rename(tmp, dest);
  } finally {
    await fs.rm(tmp, { force: true });
  }
  return result;
}

async function model(key, root, cache, fetcher, signal) {
  if (typeof key !== 'string' || !(bundled.includes(key) || Object.hasOwn(registry, key)))
    throw Error('Unknown language');
  const load = bundled.includes(key)
    ? await bundledFiles(root, key)
    : (name) => optionalFile(cache, registry[key][name], fetcher, signal);
  const vocab = registry[key]?.srcvocab ? ['srcvocab', 'trgvocab'] : ['vocab'];
  const [model, shortlist, ...vocabs] = await Promise.all(['model', 'lex', ...vocab].map(load));
  return { model, shortlist, vocabs };
}

// One sandboxed worker per window. Keep only the current route (one or two
// models). Termination releases the entire WASM heap, including its high-water mark.
class TranslationEngine {
  constructor(host, packaged, load) {
    this.host = host;
    this.packaged = packaged;
    this.load = load;
    this.serial = 0;
    host.ipc.on('bergamot-result', (event, data) => {
      if (!this.pending || event.senderFrame !== host.mainFrame || data.id !== this.pending.id)
        return;
      if (data.error) return this.stop();
      clearTimeout(this.pending.timer);
      this.pending.resolve(data.result);
      this.pending = null;
    });
    host.once('destroyed', () => this.stop());
  }

  call(name, args) {
    const id = ++this.serial;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.stop(), 60000);
      this.pending = { id, resolve, reject, timer };
      this.host.send('bergamot', { id, name, args, packaged: this.packaged });
    });
  }

  stop() {
    clearTimeout(this.idle);
    this.controller?.abort();
    this.controller = null;
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.reject(Error('Translation interrupted'));
      this.pending = null;
    }
    if (this.initialized && !this.host.isDestroyed()) this.host.send('bergamot', { name: 'stop' });
    this.initialized = this.ready = this.route = null;
  }

  releaseLater() {
    clearTimeout(this.idle);
    this.idle = setTimeout(() => this.stop(), 60000);
    this.idle.unref();
  }

  warm() {
    if (!this.initialized) {
      this.initialized = this.call('initialize', [{}]);
      this.initialized.catch(() => {}); // May finish before the first request.
      this.releaseLater();
    }
  }

  async prepare(models) {
    const route = models.map(({ from, to }) => from + to).join('/');
    if (this.route && this.route !== route) this.stop();
    this.warm();
    clearTimeout(this.idle);
    if (!this.ready) {
      this.route = route;
      const controller = (this.controller = new AbortController());
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180000)]);
      this.ready = (async () => {
        try {
          const [, ...files] = await Promise.all([
            this.initialized,
            ...models.map(({ from, to }) => this.load(from + to, signal)),
          ]);
          for (const [i, pair] of models.entries()) {
            signal.throwIfAborted();
            await this.call('loadTranslationModel', [pair, files[i]]);
          }
        } catch (error) {
          if (controller === this.controller) this.stop();
          throw error;
        }
      })();
    }
    await this.ready;
    this.releaseLater();
  }

  async run(models, batch) {
    await this.prepare(models);
    clearTimeout(this.idle);
    const texts = batch.map((text) => ({ text, html: false, qualityScores: false }));
    const results = await this.call('translate', [{ models, texts }]);
    this.releaseLater();
    return results.map((r) => r.target.text);
  }
}

function windowEngine(host) {
  const { app, net } = require('electron');
  const root = path.join(__dirname, app.isPackaged ? 'vendor' : 'node_modules');
  const cache = path.join(app.getPath('userData'), 'languages');
  const fetcher = proxyFromEnv ? fetch : (...args) => net.fetch(...args);
  const engine = new TranslationEngine(host, app.isPackaged, (key, signal) =>
    model(key, root, cache, fetcher, signal),
  );
  engine.cache = cache;
  return engine;
}

// A job belongs to a tab, not the transient settings/translation overlay.
// Queue worker calls across tabs so a language change never interrupts another batch.
function pageTranslator(site, engine, notify, privateTab) {
  let job, timer;
  let status = {};
  function publish(change) {
    status = { ...status, ...change };
    notify(status);
  }
  function reset() {
    clearTimeout(timer);
    if (job && (engine.owner === job || (privateTab && !engine.owner && engine.lastJob === job.id)))
      engine.stop();
    job = null;
    status = {};
  }
  site.on('did-navigate', () => {
    const previous = job;
    const resume = status.translated && previous?.origin === URL.parse(site.getURL())?.origin;
    reset();
    publish({});
    if (resume) {
      const frame = site.mainFrame;
      site.once('dom-ready', () => {
        if (
          !site.isDestroyed() &&
          frame === site.mainFrame &&
          previous.origin === URL.parse(site.getURL())?.origin
        )
          controller.start(previous);
      });
    }
  });
  site.once('destroyed', reset);

  async function restore(message = '') {
    const current = job;
    if (!current) return;
    reset();
    if (!site.isDestroyed()) await readPage(site, 'restore', current.id).catch(() => {});
    if (!job) publish({ from: current.from, to: current.to, message });
  }

  async function processPage(current, command) {
    try {
      const { id, models } = current;
      let page = await readPage(site, command, { id, route: current.from + current.to });
      while (current === job && page?.batch?.length) {
        const { batch, total, offset } = page;
        publish({ busy: true, percent: Math.floor((offset * 100) / total) });
        const task = (engine.queue || Promise.resolve()).then(async () => {
          if (job !== current) return;
          engine.owner = current;
          try {
            return await engine.run(models, batch);
          } finally {
            engine.lastJob = current.id;
            engine.owner = null;
            if (privateTab && job !== current) engine.stop();
          }
        });
        engine.queue = task.catch(() => {});
        const results = await task;
        if (current !== job) return;
        if (results.length !== batch.length) throw Error('Incomplete batch');
        page = await readPage(site, 'apply', { id, results });
      }
      if (current !== job) return;
      if (!page) throw Error('Document unavailable');
      if (status.busy) publish({ busy: false, translated: true, percent: 100 });
      timer = setTimeout(() => processPage(current, 'poll'), 1000);
      timer.unref();
    } catch {
      if (current === job)
        await restore('Не удалось перевести страницу. Проверьте языковые пакеты и повторите.');
    }
  }

  const controller = {
    get status() {
      return status;
    },
    restore,
    start({ from, to }) {
      if (job || from === to) return false;
      const models =
        from === 'en' || to === 'en'
          ? [{ from, to }]
          : [
              { from, to: 'en' },
              { from: 'en', to },
            ];
      if (
        !models.every(
          (m) => bundled.includes(m.from + m.to) || Object.hasOwn(registry, m.from + m.to),
        )
      )
        return false;
      job = { id: randomUUID(), from, to, models, origin: URL.parse(site.getURL())?.origin };
      publish({ from, to, busy: true, translated: false, percent: null, message: '' });
      processPage(job, 'begin');
      return true;
    },
  };
  return controller;
}

function bindTranslation(panel, site, isCurrent, engine, translator) {
  const frame = site?.mainFrame;
  panel.ipc.handle('translation', async (event, command, data) => {
    if (
      !isCurrent() ||
      event.senderFrame !== panel.mainFrame ||
      !site ||
      site.isDestroyed() ||
      site.mainFrame !== frame
    )
      return null;
    if (command === 'inspect') {
      if (!translator.status.from && !engine.owner) engine.warm();
      const info = await readPage(site, 'inspect');
      const installed = new Set(await fs.readdir(engine.cache).catch(() => []));
      const missing = {};
      for (const [key, files] of Object.entries(registry)) {
        missing[key] = Object.values(files).reduce(
          (n, f) => n + (installed.has(f.hash) ? 0 : f.size),
          0,
        );
      }
      return { ...info, missing, status: translator.status };
    }
    if (command === 'prefetch') {
      if (!translator.status.from && !engine.route && !engine.owner && bundled.includes(data))
        engine.prepare([{ from: data.slice(0, 2), to: data.slice(2) }]).catch(() => {});
      return;
    }
    if (command === 'start') return translator.start(data);
    if (command === 'restore' || command === 'cancel') {
      await translator.restore(command === 'cancel' ? 'Перевод отменён.' : '');
      return true;
    }
    return null;
  });
}
module.exports = {
  bindTranslation,
  windowEngine,
  pageTranslator,
  TranslationEngine,
  model,
  verify,
};
