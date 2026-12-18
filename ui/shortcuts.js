const links = stored('kivox.links', [
  { name: 'YouTube', url: 'https://www.youtube.com/', brand: 'youtube' },
  { name: 'Википедия', url: 'https://ru.wikipedia.org/', brand: 'wiki' },
  { name: 'GitHub', url: 'https://github.com/', brand: 'github' },
]);
const editor = $('#editor'),
  shortcut = $('#shortcut');
let editing = -1,
  logo = '',
  fileVersion = 0;
function symbol(link) {
  if (link.logo) {
    const image = document.createElement('img');
    image.src = link.logo;
    image.alt = '';
    return image;
  }
  if (link.brand === 'youtube' || link.brand === 'github') return icon(link.brand);
  if (link.brand === 'wiki') {
    const w = document.createElement('b');
    w.textContent = 'W';
    return w;
  }
  return link.name ? link.name[0].toUpperCase() : icon('globe');
}
function drawLinks() {
  const list = $('#shortcuts');
  list.replaceChildren();
  function tile(button, title) {
    const box = document.createElement('div'),
      label = document.createElement('span');
    box.className = 'shortcut';
    button.classList.add('glass');
    label.textContent = title;
    box.append(button, label);
    list.append(box);
    return box;
  }
  links.forEach((link, index) => {
    const button = document.createElement('button');
    button.dataset.tip = link.url;
    button.setAttribute('aria-label', link.name);
    button.append(symbol(link));
    button.onclick = () => visit(link.url);
    const edit = iconButton('ellipsis', 'Изменить ярлык ' + link.name, () => editLink(index));
    edit.className = 'edit';
    tile(button, link.name).append(edit);
  });
  tile(
    iconButton('plus', 'Добавить ярлык', () => editLink(-1)),
    'Добавить',
  );
}
function displayLogo() {
  $('#logoPreview').replaceChildren(
    symbol({ logo, name: $('#name').value.trim(), brand: links[editing]?.brand }),
  );
  $('#clearLogo').hidden = !logo;
}
function editLink(index) {
  editing = index;
  fileVersion++;
  editor.reset();
  const link = links[index];
  $('#editor h2').textContent = link ? 'Изменить ярлык' : 'Новый ярлык';
  $('#warning').textContent = '';
  $('#save').disabled = false;
  $('#site').value = link?.url || '';
  $('#name').value = link?.name || '';
  $('#remove').hidden = !link;
  logo = link?.logo || '';
  displayLogo();
  shortcut.showModal();
  $('#site').focus();
}
$('#name').oninput = displayLogo;
$('#quit').onclick = () => shortcut.close();
$('#upload').onclick = () => $('#logo').click();
function applyLogo() {
  displayLogo();
  if (editing < 0) {
    if (logo && $('#site').value.trim()) saveLink(false);
    return;
  }
  const next = links.slice();
  next[editing] = { ...links[editing], logo };
  if (storeLinks(next, false)) $('#warning').textContent = 'Логотип сохранён';
}
$('#clearLogo').onclick = () => {
  fileVersion++;
  logo = '';
  $('#logo').value = '';
  $('#save').disabled = false;
  applyLogo();
};
$('#logo').onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const token = ++fileVersion;
  $('#save').disabled = true;
  $('#warning').textContent = '';
  try {
    if (file.size > 8 * 1024 * 1024) throw Error();
    const bitmap = await createImageBitmap(file, { resizeQuality: 'high' });
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 96;
    const scale = 96 / Math.max(bitmap.width, bitmap.height),
      w = bitmap.width * scale,
      h = bitmap.height * scale;
    canvas.getContext('2d').drawImage(bitmap, (96 - w) / 2, (96 - h) / 2, w, h);
    bitmap.close();
    if (token !== fileVersion) return;
    logo = canvas.toDataURL('image/webp', 0.94);
    applyLogo();
  } catch {
    if (token === fileVersion) $('#warning').textContent = 'Выберите изображение размером до 8 МБ.';
  } finally {
    if (token === fileVersion) $('#save').disabled = false;
  }
};
function storeLinks(next, close = true) {
  try {
    localStorage.setItem('kivox.links', JSON.stringify(next));
  } catch {
    $('#warning').textContent = 'Недостаточно места для ярлыка.';
    return;
  }
  links.splice(0, links.length, ...next);
  drawLinks();
  if (close) shortcut.close();
  return true;
}
$('#remove').onclick = () => {
  fileVersion++;
  storeLinks(links.filter((_, index) => index !== editing));
};
window.addEventListener('storage', (event) => {
  if (event.key !== 'kivox.links') return;
  if (shortcut.open) {
    fileVersion++;
    shortcut.close();
  }
  links.splice(0, links.length, ...stored('kivox.links', []));
  drawLinks();
});
editor.onsubmit = (e) => {
  e.preventDefault();
  saveLink(true);
};
function saveLink(close) {
  const raw = $('#site').value.trim();
  let url;
  try {
    if (!raw || /^(?!https?:)[a-z][a-z\d+.-]*:(?!\d)/i.test(raw)) throw Error();
    url = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw Error();
  } catch {
    $('#warning').textContent = 'Введите адрес сайта с HTTP или HTTPS.';
    return;
  }
  const next = links.slice();
  const brand = links[editing]?.url === url.href ? links[editing].brand : undefined;
  next[editing < 0 ? links.length : editing] = {
    name: $('#name').value.trim() || url.hostname,
    url: url.href,
    logo,
    brand,
  };
  if (storeLinks(next, close) && !close) {
    editing = next.length - 1;
    $('#remove').hidden = false;
    $('#editor h2').textContent = 'Изменить ярлык';
    $('#warning').textContent = 'Ярлык сохранён';
  }
}
drawLinks();
