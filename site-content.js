// These functions run in an isolated Chromium world with the site's network
// permissions. Only a small raster and plain text cross back into Kivox.
async function favicon(urls) {
  for (const url of urls) {
    try {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.referrerPolicy = 'no-referrer';
      image.width = image.height = 32;
      image.src = url;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 32;
      canvas.getContext('2d').drawImage(image, 0, 0, 32, 32);
      return canvas.toDataURL();
    } catch {}
  }
}

function pageText(command, data) {
  // This world belongs to the document. No page text or translation cache is persisted.
  const state = (globalThis.kivoxPage ??= { applied: new Map(), dirty: new Set() });
  if (command === 'inspect') {
    return { lang: document.documentElement.lang, sample: document.title.slice(0, 200) };
  }
  if (command === 'restore') {
    if (data !== state.id) return false;
    state.observer?.disconnect();
    state.listeners?.abort();
    for (const [node, { original, result }] of state.applied) {
      if (node.isConnected && node.data === result) node.data = original;
    }
    state.applied.clear();
    state.dirty.clear();
    state.queue = state.waiting = state.id = null;
    return true;
  }
  const excluded =
    'script,style,noscript,code,pre,textarea,select,input,[translate=no],.notranslate,[role=textbox]';
  function eligible(node) {
    const parent = node.parentElement || node.parentNode?.host;
    return node.isConnected && parent && !parent.isContentEditable && !parent.closest(excluded);
  }
  function apply(entry) {
    const { node, original } = entry;
    if (node.data !== original || !eligible(node)) return;
    const result = entry.parts.map((part) => state.cache.get(part) || part).join('');
    state.applied.set(node, { original, result });
    if (result !== original) node.data = result;
  }
  function collect(node) {
    if (!document.body?.contains(node) && node.getRootNode() === document) return;
    const original = node.data;
    if (state.applied.get(node)?.result === original || !eligible(node) || !/\p{L}/u.test(original))
      return;
    // Keep whitespace exactly, and split long paragraphs without breaking surrogate pairs.
    const parts = [];
    let rest = original;
    while (rest.length) {
      let end = Math.min(900, rest.length);
      if (end < rest.length) {
        const space = rest.lastIndexOf(' ', end);
        if (space > 450) end = space;
        if (/[\uD800-\uDBFF]/.test(rest[end - 1])) end--;
      }
      const chunk = rest.slice(0, end);
      rest = rest.slice(end);
      const text = chunk.trim();
      if (!text) parts.push(chunk);
      else {
        const start = chunk.indexOf(text);
        parts.push(chunk.slice(0, start), text, chunk.slice(start + text.length));
      }
    }
    const entry = { node, original, parts, pending: 0 };
    for (const part of new Set(parts)) {
      if (!/\p{L}/u.test(part) || state.cache.has(part)) continue;
      if (!state.waiting.has(part)) state.waiting.set(part, []);
      state.waiting.get(part).push(entry);
      entry.pending++;
    }
    if (!entry.pending) apply(entry);
  }
  function scan(root) {
    if (!root?.isConnected) return;
    if (root.nodeType === Node.TEXT_NODE) return collect(root);
    const walker = root.ownerDocument.createTreeWalker(
      root,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    );
    let node = root;
    do {
      if (node.nodeType === Node.TEXT_NODE) collect(node);
      else if (node.shadowRoot) {
        state.observer.observe(node.shadowRoot, state.options);
        scan(node.shadowRoot);
      } else if (node.localName === 'iframe') {
        if (!state.frames.has(node)) {
          state.frames.add(node);
          const frame = node;
          frame.addEventListener('load', () => state.dirty.add(frame), {
            signal: state.listeners.signal,
          });
        }
        if (node.contentDocument?.body) {
          state.observer.observe(node.contentDocument.body, state.options);
          scan(node.contentDocument.body);
        }
      }
    } while ((node = walker.nextNode()));
  }
  if (command === 'begin') {
    if (!document.body || state.id) return null;
    state.id = data.id;
    state.frames = new WeakSet();
    state.listeners = new AbortController();
    if (state.route !== data.route) state.cache = new Map();
    state.route = data.route;
    state.options = { childList: true, subtree: true, characterData: true };
    state.observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'characterData') {
          if (state.applied.get(record.target)?.result !== record.target.data)
            state.dirty.add(record.target);
        } else {
          for (const node of record.addedNodes) state.dirty.add(node);
          if (record.removedNodes.length) state.prune = true;
        }
      }
    });
    state.observer.observe(document.documentElement, state.options);
    state.dirty.add(document.body);
  } else if (!state.id || data.id !== state.id) return null;
  if (command === 'begin' || command === 'poll') {
    if (state.prune) {
      for (const node of state.applied.keys()) if (!node.isConnected) state.applied.delete(node);
      state.prune = false;
    }
    if (command === 'poll' && !state.dirty.size) return { idle: true };
    state.waiting = new Map();
    for (const root of state.dirty) scan(root);
    state.dirty.clear();
    state.queue = [...state.waiting.keys()];
    state.offset = 0;
  } else if (command === 'apply') {
    for (const result of data.results) {
      const part = state.queue[state.offset++];
      state.cache.set(part, result || part);
      for (const entry of state.waiting.get(part)) if (--entry.pending === 0) apply(entry);
      state.waiting.delete(part);
    }
  }
  // Send only one small batch across IPC, even on very large documents.
  const batch = [];
  let size = 0;
  for (
    let i = state.offset;
    i < state.queue.length && batch.length < (state.offset ? 24 : 4);
    i++
  ) {
    const part = state.queue[i];
    if (size && size + part.length > (state.offset ? 2400 : 500)) break;
    batch.push(part);
    size += part.length;
  }
  const total = state.queue.length;
  if (!batch.length) state.queue = null;
  return { batch, offset: state.offset, total };
}

function isolated(site, fn, ...args) {
  // JSON serialization keeps page data out of executable syntax.
  const code = '(' + fn.toString() + ')(...' + JSON.stringify(args) + ')';
  return site.executeJavaScriptInIsolatedWorld(151, [{ code }]);
}

async function siteIcon(site, candidates) {
  const urls = candidates
    .filter(
      (s) =>
        typeof s === 'string' &&
        s.length < 131072 &&
        (/^https?:\/\//i.test(s) || /^data:image\//i.test(s)),
    )
    .slice(0, 3);
  urls.push(new URL('/favicon.ico', site.getURL()).href);
  const png = await isolated(site, favicon, [...new Set(urls)]);
  return png?.startsWith('data:image/png;base64,') && png.length < 10000 ? png : null;
}
module.exports = {
  siteIcon,
  readPage: (site, command, data) => isolated(site, pageText, command, data),
};
