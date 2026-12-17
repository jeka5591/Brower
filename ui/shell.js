const $ = (selector) => document.querySelector(selector);
const api = window.kivox;
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg'),
    use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '#icon-' + name);
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}
function iconButton(name, title, callback) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.icon = name;
  button.title = title;
  button.setAttribute('aria-label', title);
  button.append(icon(name));
  button.onclick = callback;
  return button;
}
for (const button of document.querySelectorAll('[data-icon]')) {
  button.append(icon(button.dataset.icon));
  if (button.title) button.setAttribute('aria-label', button.title);
}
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
function openPanel(downloads) {
  $('#options').hidden = downloads;
  $('#transfers').hidden = !downloads;
  $('#heading').textContent = downloads ? 'Загрузки' : 'Настройки';
  if (downloads) $('#downloads').classList.remove('unread');
  api.action('overlay', true);
  panel.showModal();
  panel.scrollTop = 0;
}
$('#settings').onclick = () => openPanel(false);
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
const states = {
  completed: 'Готово',
  interrupted: 'Прервано',
  cancelled: 'Отменено',
  progressing: 'Загрузка',
};
function bytes(count) {
  const unit = count >= 1048576 ? 2 : count >= 1024 ? 1 : 0;
  return (
    (count / 1024 ** unit).toLocaleString('ru', { maximumFractionDigits: 1 }) +
    ' ' +
    ['Б', 'КБ', 'МБ'][unit]
  );
}
function transfer(info) {
  const row = document.createElement('div');
  row.className = 'transfer';
  const line = document.createElement('div');
  line.className = 'row';
  const summary = document.createElement('div');
  summary.className = 'summary';
  const name = document.createElement('strong');
  name.title = name.textContent = info.name;
  const status = document.createElement('small');
  status.textContent = (info.paused ? 'На паузе' : states[info.state]) + ' · ' + bytes(info.received);
  if (!info.done && info.total) status.textContent += ' из ' + bytes(info.total);
  summary.append(name, status);
  line.append(icon('file'), summary);
  row.append(line);
  function control(command, glyph, title) {
    line.append(iconButton(glyph, title, () => api.action('download', { id: info.id, command })));
  }
  if (info.done) {
    if (info.state === 'completed') control('reveal', 'folder-open', 'Показать в папке');
    control('remove', 'x', 'Убрать из списка');
  } else {
    if (info.paused || info.state === 'interrupted') {
      if (info.resumable) control('resume', 'play', 'Продолжить');
    } else control('pause', 'pause', 'Приостановить');
    control('cancel', 'x', 'Отменить');
    const progress = document.createElement('progress');
    if (info.total > 0) {
      progress.max = info.total;
      progress.value = info.received;
    }
    row.append(progress);
  }
  return row;
}
let latestDownloads = [];
function renderDownloads() {
  const list = $('#transfers');
  if (!panel.open || list.hidden) return;
  list.replaceChildren(...latestDownloads.map(transfer));
  if (!latestDownloads.length) {
    const empty = document.createElement('p');
    empty.textContent = 'В этом сеансе загрузок пока нет';
    list.append(empty);
  }
}
api.onDownloads((list) => {
  latestDownloads = list;
  if (list[0]?.id > lastDownload) {
    lastDownload = list[0].id;
    if (!panel.open || $('#transfers').hidden) $('#downloads').classList.add('unread');
  }
  renderDownloads();
});
$('#downloads').onclick = () => {
  openPanel(true);
  renderDownloads();
};
api.action('state');
