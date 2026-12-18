function stored(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
const prefs = stored('kivox.appearance', {});
const engines = ['Яндекс', 'Google'];
if (!engines.includes(prefs.engine)) prefs.engine = engines[0];
function savePrefs() {
  localStorage.setItem('kivox.appearance', JSON.stringify(prefs));
}
function showEngines(show) {
  $('#engines').hidden = !show;
  $('#engine').setAttribute('aria-expanded', show);
}
function engineIcon(engine) {
  return icon(engine === 'Яндекс' ? 'yandex' : 'google');
}
function updateEngine() {
  $('#engine').replaceChildren(engineIcon(prefs.engine), icon('chevron-down'));
  $('#engine').setAttribute('aria-label', prefs.engine + ' · Выбрать поисковую систему');
  $('#engines').replaceChildren();
  for (const engine of engines) {
    const button = document.createElement('button');
    button.append(engineIcon(engine), engine);
    if (engine === prefs.engine) button.append(icon('check'));
    button.onclick = () => {
      prefs.engine = engine;
      savePrefs();
      updateEngine();
      showEngines(false);
      $('#query').focus();
    };
    $('#engines').append(button);
  }
}
updateEngine();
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
    if (label.textContent !== tab.title) label.textContent = label.title = tab.title;
    if (tab.active && activeTab !== tab.id) row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  activeTab = active.id;
});
const panel = $('#panel');
if (api.desktopIcon) {
  $('#desktopIcon').hidden = false;
  $('#desktopIcon').onclick = async () => {
    $('#iconStatus').textContent = await api.desktopIcon();
  };
}
$('#settings').onclick = () => {
  api.action('overlay', true);
  panel.showModal();
  panel.scrollTop = 0;
};
$('#dismiss').onclick = () => panel.close();
panel.onclose = () => api.action('overlay', false);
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
$('#downloads').onclick = () => {
  $('#downloads').classList.remove('unread');
  api.action('downloads');
};
api.action('state');
