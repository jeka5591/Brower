function webURL(value) {
  try {
    const url = new URL(value);
    if (['http:', 'https:'].includes(url.protocol)) return url.href;
  } catch {}
  return null;
}

function destination(value, engine = 'Яндекс', searchOnly = false) {
  const text = value.trim();
  if (!text) return null;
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
