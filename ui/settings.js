function settings() {
  $('#emptyQuarantine').hidden =
    panelState.privateTab || panelState.scanner === 'Microsoft Defender';
  $('#emptyQuarantine').onclick = () => api.action('clearQuarantine');
  api.onIconStatus((value) => ($('#iconStatus').textContent = value));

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
      else if (vaultOpen) closeVault();
      panel.scrollTop = 0;
      if (expand && toggle.id === 'updates') {
        toggle.scrollIntoView({ block: 'start' });
      }
    };
  }
  for (const button of document.querySelectorAll('[data-tool]')) {
    button.onclick = () => api.action('tool', button.dataset.tool);
  }
  function sizePreview() {
    preview.style.aspectRatio = innerWidth + '/' + Math.max(1, innerHeight);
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
  preview.dataset.tip = 'Перетащите часы для изменения положения';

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
let vaultEpoch = 0,
  vaultOpen = false;
function clearVault() {
  vaultEpoch++;
  vaultOpen = false;
  $('#vault').removeAttribute('aria-busy');
  $('#pinForm').reset();
  for (const id of ['pinForm', 'offerSwitch', 'savePassword', 'lockVault', 'changePin'])
    $('#' + id).hidden = true;
  $('#accounts').replaceChildren();
  $('#passwordStatus').textContent = '';
  clearTip();
}
function closeVault() {
  clearVault();
  api.passwords('lock').catch(() => {});
}
api.onVaultLock(() => {
  clearVault();
  if (kind === 'passwords' || !$('#passwordsBody').hidden) showPasswords();
});
window.addEventListener('blur', () => $('#pinForm').reset());
$('#lockVault').onclick = closeVault;
$('#changePin').onclick = () => showPasswords($('#newPin').hidden ? 'beginChange' : 'list');
$('#pinForm').onsubmit = (event) => {
  event.preventDefault();
  const command = !$('#newPin').hidden ? 'change' : $('#pinConfirm').hidden ? 'unlock' : 'setup';
  const input = {
    pin: $('#pin').value,
    newPin: $('#newPin').value,
    confirm: $('#pinConfirm').value,
  };
  $('#pinForm').reset();
  showPasswords(command, input);
};
async function showPasswords(command = 'list', id) {
  const generation = vaultEpoch;
  vaultOpen = true;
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
  if (generation !== vaultEpoch) return;
  $('#vault').removeAttribute('aria-busy');
  if (result.locked) {
    clearVault();
    vaultOpen = true;
    $('#pinForm').hidden = false;
    const changing = !!result.changing;
    const confirm = changing || !!result.setup;
    $('#pinTitle').textContent = changing
      ? 'Смена PIN-кода'
      : result.setup
        ? 'Создайте PIN-код'
        : 'Введите PIN-код';
    $('#pin').ariaLabel = $('#pin').placeholder = changing ? 'Текущий PIN-код' : 'PIN-код';
    $('#newPin').hidden = !changing;
    $('#newPin').required = changing;
    $('#pinConfirm').hidden = !confirm;
    $('#pinConfirm').required = confirm;
    $('#pinConfirm').ariaLabel = $('#pinConfirm').placeholder = changing
      ? 'Повторите новый PIN-код'
      : 'Повторите PIN-код';
    $('#pinSubmit').textContent = changing
      ? 'Сохранить новый PIN-код'
      : result.setup
        ? 'Установить PIN-код'
        : 'Открыть';
    $('#changePin').hidden = !!result.setup || kind !== 'settings';
    $('#changePin').textContent = changing ? 'Отмена' : 'Сменить PIN-код';
    status.textContent =
      result.error ||
      (changing
        ? 'Новый PIN-код должен содержать от 6 до 12 цифр.'
        : result.changed
          ? 'PIN-код изменён. Введите новый код для входа.'
          : result.setup
            ? 'От 6 до 12 цифр. Запомните код, восстановить его нельзя.'
            : 'Введите код, чтобы открыть сохранённые пароли.');
    $('#pin').focus();
    return;
  }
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
  $('#pinForm').hidden = true;
  $('#newPin').hidden = true;
  $('#changePin').textContent = 'Сменить PIN-код';
  $('#changePin').hidden = !result.available || kind !== 'settings';
  $('#offerSwitch').hidden = !result.available || kind === 'passwords';
  $('#lockVault').hidden = !result.available;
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
    if (!entry.unreadable && kind === 'settings') {
      const secret = document.createElement('code');
      secret.hidden = true;
      label.append(secret);
      let timer;
      function conceal() {
        clearTimeout(timer);
        secret.textContent = '';
        secret.hidden = true;
        eye.ariaLabel = 'Показать пароль';
      }
      const eye = iconButton('eye', 'Показать пароль', async () => {
        if (!secret.hidden) return conceal();
        const data = await api.passwords('reveal', entry.id);
        if (!row.isConnected || generation !== vaultEpoch || !data.password) return;
        secret.textContent = data.password;
        secret.hidden = false;
        eye.ariaLabel = 'Скрыть пароль';
        timer = setTimeout(conceal, 15000);
      });
      row.append(eye);
    }
    const remove = iconButton('trash-2', 'Удалить пароль', () => {
      const confirm = document.createElement('div');
      confirm.className = 'deletePrompt';
      const cancel = document.createElement('button'),
        erase = document.createElement('button');
      cancel.textContent = 'Отмена';
      erase.textContent = 'Удалить';
      cancel.onclick = () => {
        confirm.remove();
        remove.hidden = false;
        remove.focus();
      };
      erase.onclick = () => showPasswords('remove', entry.id);
      confirm.append('Вы уверены?', cancel, erase);
      remove.hidden = true;
      row.append(confirm);
      cancel.focus();
    });
    row.append(remove);
    accounts.append(row);
  }
}
