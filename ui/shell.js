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
  const star = $('#star');
  star.disabled = !active.url || !!active.error;
  star.setAttribute('aria-pressed', active.bookmarked);
  star.title = active.bookmarked ? 'Удалить из закладок' : 'Добавить в закладки';
  star.setAttribute('aria-label', star.title);
  $('#offer').hidden = !active.offer || active.private;
  const mask = $('#private');
  mask.title = active.private
    ? 'Закрыть приватную вкладку и выйти из инкогнито'
    : 'Новая вкладка инкогнито';
  mask.setAttribute('aria-label', mask.title);
  mask.setAttribute('aria-pressed', active.private);
  $('#new').title = active.privateWindow ? 'Новая приватная вкладка' : 'Новая вкладка';
  $('#new').setAttribute('aria-label', $('#new').title);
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
    if (label.title !== tab.title || !label.hasChildNodes()) {
      label.title = tab.title;
      const title = document.createElement('span');
      title.textContent = tab.title;
      label.replaceChildren(title);
      if (tab.private) label.prepend(icon('venetian-mask'));
    }
    if (tab.active && activeTab !== tab.id) row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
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
let lastDownload = 0;
api.onDownloads((list) => {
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
for (const id of ['minimize', 'expand', 'exit', 'private']) $('#' + id).onclick = () => api.action(id);
for (const id of ['settings', 'downloads', 'history', 'bookmarks']) {
  $('#' + id).onclick = () => {
    if (id === 'downloads') $('#downloads').classList.remove('unread');
    api.action('panel', id);
  };
}
api.onWindow((expanded) => {
  const button = $('#expand');
  button.replaceChildren(icon(expanded ? 'copy' : 'square'));
  button.title = expanded ? 'Восстановить' : 'Развернуть';
  button.setAttribute('aria-label', button.title);
});
api.action('state');
