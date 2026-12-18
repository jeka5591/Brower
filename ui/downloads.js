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

const panel = $('#panel');
document.body.dataset.theme =
  new URLSearchParams(location.search).get('theme') === 'light' ? 'white' : 'black';
panel.showModal();
$('#dismiss').onclick = () => panel.close();
panel.onclose = () => api.action('dismissDownloads');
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
api.onDownloads((items) => {
  const list = $('#transfers');
  list.replaceChildren(...items.map(transfer));
  if (!items.length) {
    const empty = document.createElement('p');
    empty.textContent = 'В этом сеансе загрузок пока нет';
    list.append(empty);
  }
});
