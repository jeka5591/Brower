function webURL(value) {
  try {
    const url = new URL(value);
    if (url.username || url.password) return null;
    if (['http:', 'https:'].includes(url.protocol)) return url.href;
  } catch {}
  return null;
}

function destination(value, engine = 'Яндекс', searchOnly = false) {
  const text = value.trim();
  if (!text) return null;
  // Do not turn a rejected credential-bearing address into a search query.
  if (/^https?:/i.test(text)) {
    const parsed = URL.parse(text);
    if (!parsed || parsed.username || parsed.password) return null;
  }
  if (!searchOnly) {
    const url = webURL(text) || (/^[^\s/:]+(?:\.[^\s/:]+|localhost)(?:[:/]|$)/u.test(text) ||
      /^localhost(?:[:/]|$)/.test(text) ? webURL('https://' + text) : null);
    if (url) return url;
  }
  const google = engine === 'Google';
  const result = new URL(google ? 'https://www.google.com/search' : 'https://yandex.ru/search/');
  result.searchParams.set(google ? 'q' : 'text', text);
  return result.href;
}
module.exports = { destination, webURL };

function riskyDownload(name, mime) {
  const clean = name.normalize('NFKC').replace(/[.\s]+$/u, '');
  return /[\u202a-\u202e\u2066-\u2069]/u.test(name) ||
    /\.(exe|com|bat|cmd|scr|pif|msi|msp|msix|appx|ps1|reg|hta|lnk|url|vbs|vbe|wsf|js|jse|jar|apk|app|dmg|pkg|command|sh|run|desktop|appimage|deb|rpm|iso|dll|sys|cpl|docm|xlsm|pptm)(:|$)/i.test(clean) ||
    /^application\/(x-msdownload|x-dosexec|x-msdos-program|x-executable|x-sh|x-shellscript|java-archive)(;|$)/i.test(mime);
}
module.exports.riskyDownload = riskyDownload;
