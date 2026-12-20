// These functions run in an isolated Chromium world with the site's network
// permissions. Only a small raster crosses back into Kivox.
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
module.exports = { siteIcon };
