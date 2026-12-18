const path = require('node:path');
const { webURL } = require('./navigation');

function translationURL({ lang, text, page }, current) {
  if (!['ru', 'en', 'de', 'fr', 'es', 'it', 'zh-CN', 'ja', 'tr', 'uk', 'pt', 'ko'].includes(lang))
    return null;
  const target = new URL('https://translate.google.com/');
  target.searchParams.set('sl', 'auto');
  target.searchParams.set('tl', lang);
  if (text?.trim()) {
    if (text.length > 2000) return null;
    target.searchParams.set('text', text.trim());
    target.searchParams.set('op', 'translate');
  } else {
    if (!webURL(page) || page !== current) return null;
    const source = new URL(page);
    if (source.username || source.password) return null;
    source.hash = '';
    target.pathname = '/translate';
    target.searchParams.set('u', source.href);
  }
  return target.href;
}
const levels = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500];
function pageTools(window, getSite) {
  const { dialog, app } = require('electron');
  const zoom = () => Math.round(100 * (getSite()?.getZoomFactor() ?? 1));
  function changeZoom(direction) {
    const percent = zoom();
    const next =
      direction === 0
        ? 100
        : direction > 0
          ? levels.find((x) => x > percent)
          : levels.findLast((x) => x < percent);
    if (next) getSite()?.setZoomFactor(next / 100);
  }
  function report(message) {
    if (!window.isDestroyed()) dialog.showMessageBox(window, { type: 'error', title: 'Kivox', message });
  }
  function print() {
    const site = getSite();
    if (!site) return;
    try {
      site.print({ silent: false, printBackground: true }, (ok, reason) => {
        if (!ok && !/cancel/i.test(reason)) report('Не удалось напечатать страницу.');
      });
    } catch {
      report('Печать недоступна на этом устройстве.');
    }
  }
  async function save() {
    const site = getSite();
    if (!site) return;
    const url = site.getURL();
    const title =
      site
        .getTitle()
        .replace(/[^\p{L}\p{N}\s._-]/gu, '_')
        .trim()
        .slice(0, 90) || 'Kivox';
    try {
      const { filePath, canceled } = await dialog.showSaveDialog(window, {
        title: 'Сохранить страницу как…',
        defaultPath: path.join(app.getPath('downloads'), title + '.mhtml'),
        filters: [{ name: 'Веб-страница в одном файле', extensions: ['mhtml'] }],
      });
      if (canceled || !filePath) return;
      if (site.isDestroyed() || site.getURL() !== url)
        return report('Страница изменилась. Откройте её и попробуйте ещё раз.');
      await site.savePage(filePath, 'MHTML');
    } catch {
      report('Не удалось сохранить страницу. Проверьте доступ к выбранной папке.');
    }
  }
  return { zoom, changeZoom, print, save };
}
module.exports = { pageTools, translationURL };
