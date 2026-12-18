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
    const editable = selection?.anchorNode?.parentElement?.closest('input,textarea,[contenteditable]');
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
  if (command === 'restore') {
    for (const entry of state.applied || []) {
      if (entry.node.isConnected && entry.node.data === entry.result) entry.node.data = entry.original;
    }
    state.applied = null;
    return true;
  }
  if (command === 'collect') {
    const nodes = [];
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
      if (nodes.length >= 1800 || size + node.length > 60000) {
        limited = true;
        break;
      }
      nodes.push({ node, original: node.data });
      size += node.length;
    }
    state.pending = { id: data, nodes };
    return { texts: nodes.map((n) => n.original.trim()), limited, lang: document.documentElement.lang };
  }
  if (
    command === 'apply' &&
    data.id === state.pending?.id &&
    data.results.length === state.pending.nodes.length
  ) {
    const changed = [];
    state.pending.nodes.forEach((entry, i) => {
      const { node, original } = entry;
      if (
        !node.isConnected ||
        node.parentElement?.isContentEditable ||
        original !== node.data ||
        !data.results[i]
      )
        return;
      entry.result = original.replace(original.trim(), () => data.results[i]);
      node.data = entry.result;
      changed.push(entry);
    });
    state.applied = changed;
    state.pending = null;
    return changed.length;
  }
  if (command === 'discard' && data === state.pending?.id) state.pending = null;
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
