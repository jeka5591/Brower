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
  const state = (globalThis.kivoxPage ??= {});
  if (command === 'inspect') {
    const selection = getSelection();
    const editable = selection?.anchorNode?.parentElement?.closest(
      'input,textarea,[contenteditable]',
    );
    return {
      lang: document.documentElement.lang,
      sample: document.documentElement.lang ? '' : document.title.slice(0, 200),
      selection:
        editable || document.activeElement?.matches('input,textarea,[contenteditable]')
          ? ''
          : String(selection || '').slice(0, 2000),
      translated: !!state.applied,
    };
  }
  function undo(entries) {
    for (const entry of entries || []) {
      if (entry.node.isConnected && entry.node.data === entry.result)
        entry.node.data = entry.original;
    }
  }
  if (command === 'restore') {
    undo(state.applied);
    state.applied = null;
    return true;
  }
  if (command === 'collect') {
    if (state.applied || state.pending || !document.body) return null;
    const groups = new Map();
    let count = 0;
    let size = 0,
      limited = false;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode,
        parent = node.parentElement;
      if (
        !/\p{L}/u.test(node.data) ||
        !parent ||
        parent.isContentEditable ||
        parent.closest(
          'script,style,noscript,svg,code,pre,textarea,select,[hidden],[translate=no],.notranslate,[role=textbox]',
        ) ||
        !parent.checkVisibility({ visibilityProperty: true })
      )
        continue;
      if (count >= 1800 || size + node.length > 60000) {
        limited = true;
        break;
      }
      const text = node.data.trim();
      if (!groups.has(text)) groups.set(text, []);
      groups.get(text).push({ node, original: node.data });
      count++;
      size += node.length;
    }
    if (!groups.size) return { texts: [], limited };
    state.pending = { id: data, groups: [...groups.values()], offset: 0, changed: [] };
    return { texts: [...groups.keys()], limited };
  }
  const pending = state.pending;
  if (!pending) return false;
  if (command === 'apply' && data.id === pending.id) {
    if (pending.offset !== data.offset || data.offset + data.results.length > pending.groups.length)
      return false;
    for (const result of data.results) {
      for (const entry of pending.groups[pending.offset++]) {
        const { node, original } = entry;
        if (
          !result ||
          !node.isConnected ||
          node.parentElement?.isContentEditable ||
          original !== node.data
        )
          continue;
        entry.result = original.replace(original.trim(), () => result);
        node.data = entry.result;
        pending.changed.push(entry);
      }
    }
    return true;
  }
  if (data !== pending.id) return false;
  if (command === 'finish' && pending.offset === pending.groups.length) {
    state.pending = null;
    if (!pending.changed.length) return false;
    state.applied = pending.changed;
    return true;
  }
  if (command === 'discard') {
    undo(pending.changed);
    state.pending = null;
  }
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
