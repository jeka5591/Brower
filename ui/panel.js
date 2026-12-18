const panel = $('#panel');
const kind = new URLSearchParams(location.search).get('panel');
const titles = {
  engines: 'Поисковая система',
  translate: 'Переводчик',
  passwords: 'Пароли',
  settings: 'Настройки',
  history: 'История',
  bookmarks: 'Закладки',
  downloads: 'Загрузки',
};
const section = {
  engines: '#topEngines',
  translate: '#translator',
  passwords: '#vault',
  settings: '#settingsPage',
  history: '#library',
  bookmarks: '#library',
  downloads: '#transfers',
};
document.body.dataset.panel = kind;
if (kind === 'passwords') {
  panel.append($('#vault'));
  $('#offerSwitch').hidden = true;
}
if (kind === 'engines') {
  panel.classList.add('glass');
}
$('#heading').textContent = titles[kind];
$(section[kind]).hidden = false;
$('#dismiss').onclick = () => panel.close();
panel.onclose = () => api.action('dismiss');
panel.onclick = (event) => {
  if (event.target !== panel) return;
  const rect = panel.getBoundingClientRect();
  if (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  )
    panel.close();
};
panel.showModal();

let initialized = false,
  panelState;
api.onPanel((state) => {
  panelState = state;
  document.body.classList.toggle('matte', state.appearance?.glass === 'matte');
  if (kind !== 'settings') {
    if (initialized) return;
    initialized = true;
    Object.assign(prefs, state.appearance);
    if (kind === 'engines') {
      engineMenu($('#topEngines'), (engine) => api.action('engine', engine));
      $('#topEngines button[aria-pressed=true]').focus({ focusVisible: false });
    }
    if (kind === 'translate') translator(state.page);
    if (kind === 'passwords') showPasswords();
    return;
  }
  updateTools(state);
  if (!initialized) {
    initialized = true;
    Object.assign(prefs, state.appearance);
    settings();
  }
  $('#version').textContent = 'Kivox ' + state.version;
  $('#updateStatus').textContent = state.update.message;
  const button = $('#update');
  button.disabled = !!state.update.busy;
  button.textContent = state.update.ready ? 'Перезапустить' : 'Проверить';
  button.onclick = () => api.action(state.update.ready ? 'restart' : 'checkUpdates');
});
if (kind === 'history' || kind === 'bookmarks') showLibrary();

function showLibrary() {
  const list = $('#items'),
    field = $('#filter');
  let length = 0,
    request = 0;
  function row(entry) {
    const container = document.createElement('div');
    container.className = 'row entry';
    const button = document.createElement('button');
    const title = document.createElement('strong');
    const link = document.createElement('small');
    title.textContent = entry.title || entry.url;
    link.textContent = entry.url;
    button.title = entry.url;
    const body = document.createElement('span');
    body.className = 'summary';
    body.append(title, link);
    button.append(body);
    if (kind === 'history') {
      const date = document.createElement('time');
      date.textContent = new Date(entry.visited).toLocaleString('ru', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
      button.append(date);
    }
    button.onclick = () => api.action('openSaved', entry.url);
    container.append(
      button,
      iconButton('trash-2', 'Удалить', () => load('remove', entry.id)),
    );
    return container;
  }
  async function load(action = 'list', id, append = false) {
    const seq = ++request;
    const result = await api.library(action, {
      id,
      search: field.value.trim(),
      offset: append ? length : 0,
    });
    if (seq !== request) return;
    if (!append) {
      length = 0;
      list.replaceChildren();
    }
    length += result.length;
    list.append(...result.map(row));
    $('#more').hidden = result.length < 100;
    $('#confirm').hidden = true;
    $('#clear').hidden = kind !== 'history' || !length || !!field.value.trim();
    if (!length) {
      const empty = document.createElement('p');
      empty.textContent = field.value
        ? 'Совпадений нет'
        : kind === 'history'
          ? 'История пуста'
          : 'Нажмите звезду в адресной строке, чтобы добавить закладку.';
      list.append(empty);
    }
  }
  $('#more').onclick = () => load('list', null, true);
  $('#clear').onclick = () => {
    $('#clear').hidden = true;
    $('#confirm').hidden = false;
  };
  $('#cancelClear').onclick = () => {
    $('#confirm').hidden = true;
    $('#clear').hidden = false;
  };
  $('#erase').onclick = () => load('clear');
  field.oninput = () => load();
  field.focus();
  load();
}
