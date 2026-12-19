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

async function translator(page) {
  const field = $('#translationText'),
    start = $('#startTranslation'),
    hint = $('#translationHint');
  const source = $('#fromLang'),
    target = $('#targetLang'),
    swap = $('#swapLang');
  const output = $('#translated'),
    restore = $('#restorePage'),
    urlLabel = $('#sourceURL');
  for (const option of target.options) source.append(option.cloneNode(true));
  let info;
  try {
    info = await api.translation('inspect');
  } catch {}
  if (!info) {
    hint.textContent = 'Страница изменилась. Откройте переводчик ещё раз.';
    return;
  }
  if (info.selection) field.value = info.selection;
  const auto = () =>
    field.value.trim() ? detectLanguage(field.value) : detectLanguage(info.sample || '', info.lang);
  if (auto() === 'ru') target.value = 'en';
  urlLabel.textContent = page;
  let models, missing;
  function update() {
    const text = field.value.trim();
    const from = source.value === 'auto' ? auto() : source.value,
      to = target.value;
    source.options[0].textContent = 'Авто · ' + from.toUpperCase();
    urlLabel.hidden = !page || !!text;
    output.parentElement.hidden = !output.textContent;
    restore.hidden = !info.translated;
    start.hidden = !!info.translated && !text;
    start.disabled = from === to || (!text && !page);
    const action = text || !page ? 'Перевести текст' : 'Перевести страницу';
    models =
      from === 'en' || to === 'en'
        ? [{ from, to }]
        : [
            { from, to: 'en' },
            { from: 'en', to },
          ];
    missing = models.reduce((sum, m) => sum + (info.missing[m.from + m.to] || 0), 0);
    hint.textContent = start.hidden
      ? 'Перевод применён к странице.'
      : from === to
        ? 'Выберите другой язык перевода.'
        : missing
          ? 'Для первого перевода нужен пакет Mozilla (' +
            Math.ceil(missing / 1048576) +
            ' МБ). Текст останется на устройстве.'
          : 'Локальный перевод · Текст остаётся на устройстве.';
    start.textContent = missing && !start.disabled ? 'Скачать и перевести' : action;
  }
  function reset() {
    output.textContent = '';
    update();
  }
  let chosen = false;
  field.oninput = source.onchange = () => {
    if (!chosen)
      target.value = (source.value === 'auto' ? auto() : source.value) === 'ru' ? 'en' : 'ru';
    reset();
  };
  target.onchange = () => {
    chosen = true;
    reset();
  };
  swap.onclick = () => {
    chosen = true;
    const from = source.value === 'auto' ? auto() : source.value;
    source.value = target.value;
    target.value = from;
    if (output.textContent) field.value = output.textContent;
    reset();
  };
  $('#copyText').onclick = async () => {
    try {
      await navigator.clipboard.writeText(output.textContent);
      hint.textContent = 'Перевод скопирован.';
    } catch {
      hint.textContent = 'Выделите перевод и скопируйте вручную.';
    }
  };
  restore.onclick = async () => {
    if (await api.translation('restore').catch(() => false)) panel.close();
    else hint.textContent = 'Откройте переводчик заново.';
  };
  const progress = $('#translationProgress'),
    bar = progress.querySelector('progress'),
    cancel = $('#cancelTranslation');
  let cancelled, cancellation;
  cancel.onclick = () => {
    cancelled = true;
    cancel.disabled = true;
    cancellation = api.translation('cancel');
  };
  start.onclick = async () => {
    const text = field.value.trim();
    const controls = [start, source, target, field, swap, restore];
    for (const node of controls) node.disabled = true;
    let status;
    cancelled = cancel.disabled = false;
    cancellation = null;
    output.textContent = '';
    output.parentElement.hidden = start.hidden = true;
    progress.hidden = false;
    bar.removeAttribute('value');
    hint.textContent = missing ? 'Загрузка языкового пакета…' : 'Подготовка перевода…';
    try {
      const data = text ? { texts: [text] } : await api.translation('collect');
      if (!data?.texts.length) {
        status = 'На странице нет доступного текста.';
        return;
      }
      if (cancelled) return;
      if (!(await api.translation('prepare', models))) throw Error();
      for (const m of models) info.missing[m.from + m.to] = 0;
      const total = data.texts.length;
      let offset = 0;
      while (offset < total) {
        if (cancelled) return;
        bar.value = Math.floor((100 * offset) / total);
        hint.textContent = 'Переводим · ' + bar.value + '%';
        // Show the first results quickly, then amortize IPC across larger batches.
        const batch = [];
        let size = 0;
        while (batch.length < (offset ? 24 : 4) && offset + batch.length < total) {
          const fragment = data.texts[offset + batch.length];
          if (batch.length && size + fragment.length > (offset ? 2400 : 500)) break;
          batch.push(fragment);
          size += fragment.length;
        }
        const results = await api.translation('run', { models, batch });
        if (cancelled) return;
        if (results?.length !== batch.length) throw Error();
        if (text) output.textContent = results[0];
        else if (!(await api.translation('apply', { offset, results }))) throw Error();
        offset += batch.length;
      }
      if (cancelled) return;
      cancel.disabled = true;
      bar.value = 100;
      if (!text) {
        if (!(await api.translation('finish'))) throw Error();
        info.translated = true;
        if (data.limited) status = 'Переведена часть большой страницы.';
        else panel.close();
      }
    } catch {
      if (!cancelled) await api.translation('cancel').catch(() => {});
      status = missing
        ? 'Не удалось загрузить пакет или выполнить перевод. Проверьте подключение и повторите.'
        : 'Не удалось выполнить локальный перевод. Попробуйте ещё раз.';
    } finally {
      if (cancelled) await cancellation.catch(() => {});
      progress.hidden = true;
      for (const node of controls) node.disabled = false;
      update();
      if (cancelled) hint.textContent = 'Перевод отменён.';
      else if (status) hint.textContent = status;
    }
  };
  update();
  if (!start.hidden && models.length === 1)
    api.translation('prefetch', models[0].from + models[0].to);
  field.focus();
}
