function detectLanguage(text, lang) {
  const declared = lang?.toLowerCase().split('-')[0];
  if (declared && [...$('#targetLang').options].some((o) => o.value === declared)) return declared;
  if (/[ぁ-ヿ]/u.test(text)) return 'ja';
  if (/[가-힣]/u.test(text)) return 'ko';
  if (/\p{Script=Han}/u.test(text)) return 'zh';
  if (/[іїєґ]/iu.test(text)) return 'uk';
  if (/[а-яё]/iu.test(text)) return 'ru';
  if (/[ğış]/iu.test(text)) return 'tr';
  if (/[ãõ]/iu.test(text)) return 'pt';
  if (/[ßäöü]/iu.test(text)) return 'de';
  if (/[¿¡ñ]/iu.test(text)) return 'es';
  if (/[àçèêœ]/iu.test(text)) return 'fr';
  const words = text.toLowerCase().match(/\p{L}+/gu) || [];
  const hints = {
    de: 'hallo ich guten und ist wie die das der',
    fr: 'bonjour merci dans une les pour vous des',
    es: 'hola gracias los que una para las',
    it: 'ciao grazie gli della che per sono',
    pt: 'olá obrigado uma para você',
    tr: 'merhaba için bir',
  };
  for (const [code, list] of Object.entries(hints)) {
    if (list.split(' ').some((word) => words.includes(word))) return code;
  }
  return 'en';
}

let renderTranslation;
async function translator(page) {
  const start = $('#startTranslation'),
    hint = $('#translationHint');
  const source = $('#fromLang'),
    target = $('#targetLang'),
    swap = $('#swapLang');
  const restore = $('#restorePage'),
    progress = $('#translationProgress');
  const cancel = $('#cancelTranslation'),
    bar = progress.querySelector('progress');
  $('#sourceURL').textContent = page;
  for (const option of target.options) source.append(option.cloneNode(true));
  const info = page && (await api.translation('inspect').catch(() => null));
  if (!info) {
    hint.textContent = 'Откройте страницу сайта, чтобы перевести её.';
    for (const node of [source, target, swap]) node.disabled = true;
    start.hidden = true;
    return;
  }
  const detected = detectLanguage(info.sample, info.lang);
  source.options[0].textContent = 'Авто · ' + detected.toUpperCase();
  source.value = info.status.from || 'auto';
  target.value = info.status.to || (detected === 'ru' ? 'en' : 'ru');
  const from = () => (source.value === 'auto' ? detected : source.value);
  let submitted = false;
  function update(status = {}) {
    const { busy, translated, percent } = status;
    const locked = !!busy || !!translated;
    for (const node of [source, target, swap]) node.disabled = locked;
    start.hidden = locked;
    start.disabled = from() === target.value;
    restore.hidden = !translated || !!busy;
    progress.hidden = !busy;
    cancel.disabled = false;
    if (busy) {
      if (percent == null) bar.removeAttribute('value');
      else bar.value = percent;
      hint.textContent =
        percent == null
          ? 'Подготовка страницы…'
          : 'Переводим · ' + percent + '% · Панель можно закрыть';
      return;
    }
    if (translated) {
      hint.textContent = 'Страница переведена. Новый текст переводится автоматически.';
      if (submitted) leave();
      return;
    }
    submitted = false;
    const missing = (info.missing[from() + 'en'] || 0) + (info.missing['en' + target.value] || 0);
    hint.textContent =
      status.message ||
      (start.disabled
        ? 'Выберите другой язык перевода.'
        : missing
          ? 'Языковой пакет Mozilla · ' +
            Math.ceil(missing / 1048576) +
            ' МБ. Текст останется на устройстве.'
          : 'Локальный перевод · Текст остаётся на устройстве.');
    start.textContent = missing && !start.disabled ? 'Скачать и перевести' : 'Перевести страницу';
  }
  source.onchange = target.onchange = () => update();
  swap.onclick = () => {
    const original = from();
    source.value = target.value;
    target.value = original;
    update();
  };
  restore.onclick = async () => {
    if (await api.translation('restore')) leave();
  };
  cancel.onclick = () => {
    cancel.disabled = true;
    submitted = false;
    api.translation('cancel');
  };
  start.onclick = async () => {
    submitted = true;
    start.disabled = true;
    if (!(await api.translation('start', { from: from(), to: target.value })))
      update({ message: 'Откройте переводчик заново.' });
  };
  if (!info.status.from && (from() === 'en' || target.value === 'en'))
    api.translation('prefetch', from() + target.value);
  renderTranslation = update;
  update(panelState.translation || info.status);
}
