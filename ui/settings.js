function settings() {
  if (api.desktopIcon) {
    $('#desktopIcon').hidden = false;
    $('#desktopIcon').onclick = async () => {
      $('#iconStatus').textContent = await api.desktopIcon();
    };
  }

  const preview = $('#preview'),
    clock = prefs.clock,
    ranges = {};
  const selectors = {
    '#walls': 'wall',
    '#logos': 'icon',
    '#surfaces': 'glass',
    '#faces': 'face',
  };
  function commit() {
    api.action('appearance', prefs);
  }
  function redraw() {
    preview.dataset.wall = prefs.wall;
    for (const [selector, key] of Object.entries(selectors)) {
      for (const button of $(selector).children)
        button.setAttribute('aria-pressed', button.dataset.value === prefs[key]);
    }
    $('#glassTime').checked = prefs.icy;
    for (const key in ranges) ranges[key].value = clock[key];
    positionClock($('#sample'));
    scheduleClock();
  }
  for (const [id, choices] of [
    ['walls', walls],
    ['logos', logos],
  ]) {
    for (const [value, title] of Object.entries(choices)) {
      const choice = document.createElement('button');
      choice.title = title;
      choice.setAttribute('aria-label', title);
      choice.dataset.value = value;
      if (id === 'walls') {
        choice.className = 'wall';
        choice.dataset.wall = value;
      } else {
        const img = new Image();
        img.src = '../assets/' + value + '.png';
        img.alt = '';
        choice.append(img);
      }
      $('#' + id).append(choice);
    }
  }
  for (const [selector, key] of Object.entries(selectors)) {
    for (const button of $(selector).children)
      button.onclick = () => {
        prefs[key] = button.dataset.value;
        redraw();
        commit();
      };
  }
  for (const toggle of document.querySelectorAll('.sectionToggle')) {
    toggle.onclick = () => {
      const expand = toggle.getAttribute('aria-expanded') !== 'true';
      for (const item of document.querySelectorAll('.sectionToggle')) {
        const open = expand && item === toggle;
        item.setAttribute('aria-expanded', open);
        document.getElementById(item.getAttribute('aria-controls')).hidden = !open;
      }
      if (expand && toggle.id === 'passwords') showPasswords();
      panel.scrollTop = 0;
    };
  }
  for (const button of document.querySelectorAll('[data-tool]')) {
    button.onclick = () => api.action('tool', button.dataset.tool);
  }
  function sizePreview() {
    preview.style.aspectRatio = innerWidth + '/' + Math.max(1, innerHeight - 94);
  }
  window.addEventListener('resize', sizePreview);
  sizePreview();
  for (const [key, name, min] of [
    ['width', 'Ширина', 12],
    ['height', 'Высота', 5],
    ['left', 'По горизонтали', 0],
    ['top', 'По вертикали', 0],
  ]) {
    const row = document.createElement('label');
    row.className = 'row';
    const input = document.createElement('input');
    input.type = 'range';
    input.min = min;
    input.max = 100;
    input.oninput = () => {
      clock[key] = Number(input.value);
      redraw();
      commit();
    };
    input.onchange = commit;
    ranges[key] = input;
    row.append(name, input);
    $('#ranges').append(row);
  }
  $('#glassTime').onchange = (e) => {
    prefs.icy = e.target.checked;

    redraw();
    commit();
  };
  $('#reset').onclick = () => {
    Object.assign(clock, initialClock);
    redraw();
    commit();
  };
  function position(event) {
    const rect = preview.getBoundingClientRect();
    function axis(pos, extent) {
      return Math.round(
        100 * Math.max(0, Math.min(1, (pos - extent / 200) / Math.max(0.01, 1 - extent / 100))),
      );
    }

    clock.left = axis((event.clientX - rect.x) / rect.width, clock.width);
    clock.top = axis((event.clientY - rect.y) / rect.height, clock.height);
    commit();
    redraw();
  }
  preview.onpointerdown = (e) => {
    preview.setPointerCapture(e.pointerId);
    position(e);
  };
  preview.onpointermove = (e) => {
    if (preview.hasPointerCapture(e.pointerId)) position(e);
  };
  preview.onlostpointercapture = commit;
  preview.title = 'Перетащите часы для изменения положения';

  startClock($('#sample'));
  redraw();
}
function updateTools(state) {
  $('#needPage').hidden = !!state.page;
  for (const button of document.querySelectorAll('[data-tool]')) {
    const name = button.dataset.tool;
    if (name === 'new' && state.privateWindow)
      button.querySelector('span').textContent = 'Создать приватную вкладку';
    if (name === 'zoomReset') button.textContent = state.zoom + '%';
    if (['save', 'print', 'zoomIn', 'zoomReset', 'zoomOut'].includes(name)) {
      button.disabled =
        !state.page ||
        (name === 'zoomIn' && state.zoom >= 500) ||
        (name === 'zoomOut' && state.zoom <= 25);
    }
  }
}
async function showPasswords(command = 'list', id) {
  const status = $('#passwordStatus'),
    accounts = $('#accounts'),
    save = $('#savePassword');
  const toggle = $('#enablePasswords');
  if (panelState.privateTab) {
    $('#offerSwitch').hidden = true;
    status.textContent = 'Пароли недоступны в режиме инкогнито.';
    return;
  }
  if ($('#vault').getAttribute('aria-busy') === 'true') return;
  $('#vault').setAttribute('aria-busy', 'true');
  let result;
  try {
    result = await api.passwords(command, id);
  } catch {
    result = { error: 'Не удалось открыть хранилище.' };
  }
  $('#vault').removeAttribute('aria-busy');
  if (result.error) {
    status.textContent = result.error;
    return;
  }
  if (result.filled) {
    panel.close();
    return;
  }
  if (command === 'save' && kind === 'passwords') {
    panel.close();
    return;
  }
  accounts.replaceChildren();
  toggle.checked = result.enabled;
  toggle.disabled = false;
  toggle.onchange = () => showPasswords('toggle', toggle.checked);
  save.hidden = !result.available || !result.offer || !result.enabled;
  save.onclick = () => showPasswords('save');
  if (!result.available) {
    status.textContent =
      'Системное хранилище недоступно. Разблокируйте связку ключей для сохранения паролей.';
    return;
  }
  status.textContent = !save.hidden
    ? 'Сохранить данные входа для ' +
      result.origin +
      ' на этом устройстве? При совпадении логина пароль обновится.'
    : result.entries.length
      ? 'Чтобы заполнить форму, откройте страницу входа на сохранённом сайте и нажмите «Заполнить».'
      : 'Сохранённых паролей пока нет.';
  for (const entry of result.entries) {
    const row = document.createElement('div'),
      label = document.createElement('span'),
      name = document.createElement('strong'),
      site = document.createElement('small');
    row.className = 'row entry';
    label.className = 'summary';
    name.textContent = entry.unreadable ? 'Не удалось расшифровать запись' : entry.username;
    site.textContent = entry.origin || '';
    label.append(name, site);
    row.append(label);
    if (entry.origin && entry.origin === result.origin) {
      const fill = document.createElement('button');
      fill.className = 'action';
      fill.textContent = 'Заполнить';
      fill.onclick = () => showPasswords('fill', entry.id);
      row.append(fill);
    }
    const remove = iconButton('trash-2', 'Удалить пароль', () => {
      if (window.confirm('Удалить сохранённый пароль?')) showPasswords('remove', entry.id);
    });
    row.append(remove);
    accounts.append(row);
  }
}
function translator(page) {
  const field = $('#translationText'),
    start = $('#startTranslation'),
    urlLabel = $('#sourceURL');
  let url = '';
  try {
    const source = new URL(page);
    if (!source.username && !source.password && ['http:', 'https:'].includes(source.protocol)) {
      source.hash = '';
      url = source.href;
    }
  } catch {}
  function update() {
    const text = field.value.trim();
    urlLabel.hidden = !url || !!text;
    urlLabel.textContent = url;
    start.textContent = text || !url ? 'Перевести текст' : 'Перевести страницу';
    start.disabled = !text && !url;
    $('#translationHint').textContent =
      (text || !url ? 'Текст' : 'Адрес страницы') +
      ' будет отправлен в Google Переводчик после нажатия кнопки. Перевод откроется в новой вкладке.';
  }
  start.onclick = () =>
    api.action('translate', { lang: $('#targetLang').value, text: field.value, page });
  api.onTranslationChanged(() => {
    $('#translationHint').textContent = 'Страница изменилась. Откройте переводчик заново.';
    start.disabled = true;
  });
  field.oninput = update;
  update();
  field.focus();
}
