// Run Bergamot in a short-lived sandboxed worker, never on the UI thread.
function engine(packaged) {
  const root = packaged ? 'vendor' : 'node_modules';
  const worker = new Worker(
    '../' + root + '/@browsermt/bergamot-translator/worker/translator-worker.js',
  );
  let id = 0;
  function call(name, args, transfer = []) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Timeout')), 60000);
      worker.onerror = () => {
        clearTimeout(timer);
        reject(Error('Engine unavailable'));
      };
      worker.onmessage = ({ data }) => {
        clearTimeout(timer);
        if (data.error) reject(Error(data.error.message));
        else resolve(data.result);
      };
      worker.postMessage({ id: ++id, name, args }, transfer);
    });
  }
  return {
    init: () => call('initialize', [{}]),
    load: (model, files) =>
      call('loadTranslationModel', [model, files], [files.model, files.shortlist, ...files.vocabs]),
    run: (models, batch) =>
      call('translate', [
        { models, texts: batch.map((text) => ({ text, html: false, qualityScores: false })) },
      ]),
    stop: () => worker.terminate(),
  };
}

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
    if (!chosen) target.value = (source.value === 'auto' ? auto() : source.value) === 'ru' ? 'en' : 'ru';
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
  start.onclick = async () => {
    const text = field.value.trim();
    const controls = [start, source, target, field, swap, restore];
    for (const node of controls) node.disabled = true;
    let translator, status;
    output.textContent = '';
    output.parentElement.hidden = true;
    try {
      const data = text ? { texts: [text] } : await api.translation('collect');
      if (!data?.texts.length) {
        status = 'На странице нет доступного текста.';
        return;
      }
      hint.textContent = 'Запускаем локальный переводчик…';
      translator = engine(info.packaged);
      await translator.init();
      for (const m of models) {
        const key = m.from + m.to;
        hint.textContent = info.missing[key]
          ? 'Загрузка языкового пакета ' + m.from.toUpperCase() + ' → ' + m.to.toUpperCase() + '…'
          : 'Загрузка модели…';
        const files = await api.translation('model', key);
        info.missing[key] = 0;
        await translator.load(m, files);
      }
      const results = [];
      while (results.length < data.texts.length) {
        hint.textContent = 'Переводим · ' + Math.floor((100 * results.length) / data.texts.length) + '%';
        const batch = data.texts.slice(results.length, results.length + 10);
        const translated = await translator.run(models, batch);
        if (translated.length !== batch.length) throw Error('Incomplete translation');
        results.push(...translated.map((r) => r.target.text));
      }
      if (text) output.textContent = results[0];
      else if (await api.translation('apply', results)) {
        info.translated = true;
        if (data.limited) status = 'Переведена часть большой страницы.';
        else panel.close();
      } else status = 'Страница изменилась. Откройте переводчик заново.';
    } catch {
      status = missing
        ? 'Не удалось загрузить пакет или выполнить перевод. Проверьте подключение и повторите.'
        : 'Не удалось выполнить локальный перевод. Попробуйте ещё раз.';
    } finally {
      translator?.stop();
      for (const node of controls) node.disabled = false;
      update();
      if (status) hint.textContent = status;
    }
  };
  update();
  field.focus();
}
