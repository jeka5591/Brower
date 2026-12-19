const states = {
  completed: 'Готово',
  interrupted: 'Прервано',
  cancelled: 'Отменено',
  progressing: 'Загрузка',
};
const scanLabels = {
  scanning: 'Проверяем файл…',
  unavailable: 'Без проверки',
  failed: 'Не удалось проверить файл',
  suspect: 'Возможная угроза. Не открывайте файл.',
  isolated: 'Угроза в карантине',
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
  name.dataset.tip = name.textContent = info.name;
  const status = document.createElement('small');
  const label = info.paused ? 'На паузе' : scanLabels[info.scan] || states[info.state];
  status.textContent = label + ' · ' + bytes(info.received);
  if (!info.done && info.total) status.textContent += ' из ' + bytes(info.total);
  if (info.scan) {
    status.dataset.scan = info.scan;
    if (info.scan === 'clean') status.dataset.tip = 'Сканер не обнаружил угроз';
    if (info.scan === 'unavailable') status.dataset.tip = 'Сканер недоступен. Файл не проверен.';
  }
  summary.append(name, status);
  line.append(icon('file'), summary);
  row.append(line);
  function control(command, glyph, title) {
    line.append(iconButton(glyph, title, () => api.action('download', { id: info.id, command })));
  }
  if (info.done) {
    if (info.state === 'completed' && !['scanning', 'isolated', 'suspect'].includes(info.scan))
      control('reveal', 'folder-open', 'Показать в папке');
    if (info.scan !== 'scanning') control('remove', 'x', 'Убрать из списка');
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

api.onDownloads((items) => {
  const list = $('#transfers');
  list.replaceChildren(...items.map(transfer));
  if (!items.length) {
    const empty = document.createElement('p');
    empty.textContent = 'В этом сеансе загрузок пока нет';
    list.append(empty);
  }
});
