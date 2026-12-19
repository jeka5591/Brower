function showEngines(show) {
  $('#engines').hidden = !show;
  $('#engine').setAttribute('aria-expanded', show);
}
function updateEngine() {
  for (const button of [$('#engine'), $('#urlEngine')]) {
    button.replaceChildren(engineIcon(prefs.engine), icon('chevron-down'));
    button.setAttribute('aria-label', prefs.engine + ' · Выбрать поисковую систему');
  }
  engineMenu($('#engines'), (engine) => {
    api.action('engine', engine);
    showEngines(false);
    $('#query').focus();
  });
}
updateEngine();
$('#urlEngine').onclick = () => api.action('panel', 'engines');
$('#translate').onclick = () => api.action('panel', 'translate');
$('#showOffer').onclick = () => api.action('panel', 'passwords');
$('#dismissOffer').onclick = () => api.action('dismissOffer');
$('#engine').onclick = () => showEngines($('#engines').hidden);
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('#engines,#engine')) showEngines(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') showEngines(false);
});
function visit(text, searchOnly = false) {
  api.action('visit', { text, engine: prefs.engine, searchOnly });
}
$('#urlform').onsubmit = (e) => {
  e.preventDefault();
  visit($('#url').value);
  $('#url').blur();
};
$('#search').onsubmit = (e) => {
  e.preventDefault();
  showEngines(false);
  if (!$('#query').value.trim()) {
    $('#searchAlert').hidden = false;
    $('#query').setAttribute('aria-invalid', 'true');
    $('#query').focus();
    return;
  }
  visit($('#query').value, true);
  $('#query').value = '';
  showEngines(false);
};
for (const name of ['new', 'back', 'forward', 'reload', 'home'])
  $('#' + name).onclick = () => api.action(name);
$('#retry').onclick = () => api.action('reload');
api.onAddress(() => {
  $('#url').focus();
  $('#url').select();
});
let activeTab;
const rows = new Map();
api.onTabs((tabs) => {
  const active = tabs.find((t) => t.active);
  if (!active) return;
  if (document.activeElement !== $('#url') || activeTab !== active.id) $('#url').value = active.url;
  const translating = active.translation?.busy;
  const translate = $('#translate');
  translate.classList.toggle('translating', !!translating);
  translate.classList.toggle('translated', !!active.translation?.translated);
  translate.ariaLabel = translating
    ? 'Перевод страницы · ' + (active.translation.percent ?? 0) + '%'
    : active.translation?.translated
      ? 'Показать оригинал страницы'
      : 'Перевести страницу';
  translate.title = active.translation?.message || translate.ariaLabel;
  const star = $('#star');
  $('#httpWarning').hidden = !active.url?.startsWith('http:') || !!active.error;
  star.disabled = !active.url || !!active.error;
  star.setAttribute('aria-pressed', active.bookmarked);
  star.ariaLabel = active.bookmarked ? 'Удалить из закладок' : 'Добавить в закладки';
  $('#offer').hidden = !active.offer || active.private;
  const mask = $('#private');
  mask.ariaLabel = active.private
    ? 'Закрыть приватную вкладку и выйти из инкогнито'
    : 'Новая вкладка инкогнито';
  mask.setAttribute('aria-pressed', active.private);
  $('#new').ariaLabel = active.privateWindow ? 'Новая приватная вкладка' : 'Новая вкладка';
  $('#privateNotice').hidden = !active.private;
  $('#private').classList.toggle('selected', active.private);
  if (activeTab !== active.id) {
    $('#query').value = '';
    resetAlert();
    showEngines(false);
  }
  $('#back').disabled = !active.back;
  $('#forward').disabled = !active.forward;
  $('#failure').hidden = !active.error;
  $('#failure p').textContent = active.error || '';
  const ids = new Set(tabs.map((tab) => tab.id));
  for (const [id, row] of rows) {
    if (!ids.has(id)) {
      row.remove();
      rows.delete(id);
    }
  }
  for (const tab of tabs) {
    let row = rows.get(tab.id);
    if (!row) {
      row = document.createElement('div');
      row.className = 'tab';
      const title = document.createElement('button');
      title.onclick = () => api.action('select', tab.id);
      row.append(
        title,
        iconButton('x', 'Закрыть вкладку', () => api.action('close', tab.id)),
      );
      rows.set(tab.id, row);
      $('#tabs').append(row);
    }
    row.classList.toggle('active', tab.active);
    const label = row.firstChild;
    if (
      label.ariaLabel !== tab.title ||
      label.dataset.site !== (tab.favicon || tab.url || '') ||
      !label.hasChildNodes()
    ) {
      label.ariaLabel = tab.title;
      label.dataset.site = tab.favicon || tab.url || '';
      const title = document.createElement('span');
      title.textContent = tab.title;
      label.replaceChildren(title);
      if (tab.url) label.prepend(siteLogo(tab.favicon));
      if (tab.private) label.prepend(icon('venetian-mask'));
    }
    if (tab.active && activeTab !== tab.id)
      row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  activeTab = active.id;
});
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (
      event.clientX < r.left ||
      event.clientY < r.top ||
      event.clientX > r.right ||
      event.clientY > r.bottom
    )
      dialog.close();
  });
}
$('#shield').onclick = () => $('#downloads').click();
let lastDownload = 0;
api.onDownloads((list) => {
  const shield = $('#shield');
  const scan = ['suspect', 'isolated', 'scanning', 'failed', 'unavailable', 'clean'].find((value) =>
    list.some((item) => item.scan === value),
  );
  shield.dataset.scan = scan || '';
  shield.title = shield.ariaLabel =
    'Kivox Shield · ' + (scan ? scanLabels[scan] : 'Проверка загрузок');
  if (list[0]?.id > lastDownload) {
    lastDownload = list[0].id;
    $('#downloads').classList.add('unread');
  }
});

function resetAlert() {
  $('#searchAlert').hidden = true;
  $('#query').removeAttribute('aria-invalid');
}
$('#query').oninput = resetAlert;
$('#query').onblur = resetAlert;
$('#star').onclick = () => api.action('bookmark');
for (const id of ['minimize', 'expand', 'exit', 'private'])
  $('#' + id).onclick = () => api.action(id);
for (const id of ['settings', 'downloads', 'history', 'bookmarks']) {
  $('#' + id).onclick = () => {
    if (id === 'downloads') $('#downloads').classList.remove('unread');
    api.action('panel', id);
  };
}
api.onWindow((expanded) => {
  const button = $('#expand');
  button.replaceChildren(icon(expanded ? 'copy' : 'square'));
  button.ariaLabel = expanded ? 'Восстановить' : 'Развернуть';
});
const notice = $('#updateNotice');
notice.onclick = () => api.action('panel', 'updates');
api.onUpdate((state) => {
  notice.hidden = !state.version;
  if (notice.hidden) return;
  const label = state.ready
    ? 'Перезапустить для обновления'
    : state.failed
      ? 'Доступна новая версия'
      : 'Новая версия ' + state.version;
  notice.ariaLabel = label;
  notice.querySelector('span').textContent = state.busy
    ? label + ' · ' + state.percent + '%'
    : label;
  notice.classList.toggle('ready', !!state.ready);
});
api.action('state');
