const themes = { black: 'Чёрная', white: 'Белая' };
const walls = {
  coil: 'Кольца',
  halo: 'Сферы',
  grid: 'Квадраты',
  fade: 'Градиент',
  black: 'Чёрный фон',
  white: 'Белый фон',
};
const initialClock = { width: 30, height: 14, left: 50, top: 29, full: false };
if (!(prefs.theme in themes)) prefs.theme = prefs.theme === 'Светлое' ? 'white' : 'black';
if (!(prefs.wall in walls)) prefs.wall = 'coil';
if (!['liquid', 'matte'].includes(prefs.glass))
  prefs.glass = prefs.glass === 'Матовое' ? 'matte' : 'liquid';
prefs.clock = { ...initialClock, ...prefs.clock };
prefs.icy ??= true;
const clock = prefs.clock;
const preview = $('#preview');
const ranges = {};
function drawClock() {
  const full = clock.full;
  const width = full ? 98 : clock.width,
    height = full ? 96 : clock.height;
  const left = full ? 1 : ((100 - width) * clock.left) / 100,
    top = full ? 2 : ((100 - height) * clock.top) / 100;
  for (const elem of [$('#clock'), $('#sample')]) {
    Object.assign(elem.style, {
      width: width + '%',
      height: height + '%',
      left: left + '%',
      top: top + '%',
    });
    elem.classList.toggle('icy', prefs.icy);
  }
  for (const key in ranges) ranges[key].value = clock[key];
  $('.center').hidden = full;
  const above = top >= 43;
  $('.center').classList.toggle('above', above);
  $('#date').hidden = full || above || top + height > 41;
  $('#full').lastChild.textContent = full ? 'Вернуть поиск' : 'На весь экран';
  $('#full').setAttribute('aria-pressed', full);
}
function tick() {
  const now = new Date();
  const digits = now.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
  const time = $('#clock');
  time.setAttribute('datetime', digits);
  time.setAttribute('aria-label', digits);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const text = document.createElementNS(svg.namespaceURI, 'text');
  svg.setAttribute('class', 'digits');
  svg.setAttribute('preserveAspectRatio', 'none');
  text.textContent = digits;
  svg.append(text);
  time.replaceChildren(svg);
  const box = text.getBBox();
  const measure = document.createElement('canvas').getContext('2d');
  measure.font = '650 100px Manrope';
  const { actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = measure.measureText(digits);
  svg.setAttribute('viewBox', [box.x, -up - 1, box.width, up + down + 2].join(' '));
  $('#clockMask').textContent = digits;
  $('#clockMask').setAttribute('textLength', text.getComputedTextLength());
  $('#clockMask').setAttribute('lengthAdjust', 'spacingAndGlyphs');
  $('#clockMask').setAttribute(
    'transform',
    'scale(' +
      1 / box.width +
      ' ' +
      1 / (up + down + 2) +
      ') translate(' +
      -box.x +
      ' ' +
      (up + 1) +
      ')',
  );
  $('#sample').replaceChildren(svg.cloneNode(true));
  $('#date').textContent = now.toLocaleDateString('ru', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  setTimeout(tick, 60020 - (Date.now() % 60000));
}
function appearance() {
  document.body.dataset.theme = prefs.theme;
  api.action('theme', prefs.theme);
  document.body.classList.toggle('matte', prefs.glass === 'matte');
  $('main').dataset.wall = preview.dataset.wall = prefs.wall;
  for (const [selector, key] of [
    ['#themes', 'theme'],
    ['#surfaces', 'glass'],
    ['#walls', 'wall'],
  ]) {
    for (const button of $(selector).children) {
      button.setAttribute('aria-pressed', button.dataset.value === prefs[key]);
      button.onclick = () => {
        prefs[key] = button.dataset.value;
        appearance();
        savePrefs();
      };
    }
  }
  $('#glassTime').checked = prefs.icy;
  drawClock();
}
$('#custom').onclick = () => {
  const group = $('#customize');
  group.hidden = !group.hidden;
  $('#custom').setAttribute('aria-expanded', !group.hidden);
};
for (const [value, title] of Object.entries(walls)) {
  const choice = document.createElement('button');
  choice.className = 'wall';
  choice.dataset.wall = choice.dataset.value = value;
  choice.title = title;
  choice.setAttribute('aria-label', title);
  $('#walls').append(choice);
}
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
    clock.full = false;
    clock[key] = Number(input.value);
    drawClock();
  };
  input.onchange = savePrefs;
  ranges[key] = input;
  row.append(name, input);
  $('#ranges').append(row);
}
$('#glassTime').onchange = (e) => {
  prefs.icy = e.target.checked;
  drawClock();
  savePrefs();
};
$('#reset').onclick = () => {
  Object.assign(clock, initialClock);
  drawClock();
  savePrefs();
};
$('#full').onclick = () => {
  clock.full = !clock.full;
  drawClock();
  savePrefs();
};
function position(event) {
  const rect = preview.getBoundingClientRect();
  function axis(pos, extent) {
    return Math.round(
      100 * Math.max(0, Math.min(1, (pos - extent / 200) / Math.max(0.01, 1 - extent / 100))),
    );
  }
  clock.full = false;
  clock.left = axis((event.clientX - rect.x) / rect.width, clock.width);
  clock.top = axis((event.clientY - rect.y) / rect.height, clock.height);
  drawClock();
}
preview.onpointerdown = (e) => {
  preview.setPointerCapture(e.pointerId);
  position(e);
};
preview.onpointermove = (e) => {
  if (preview.hasPointerCapture(e.pointerId)) position(e);
};
preview.onlostpointercapture = savePrefs;
preview.title = 'Перетащите часы для изменения положения';
new ResizeObserver(([entry]) => {
  const { width, height } = entry.contentRect;
  preview.style.aspectRatio = width + '/' + height;
}).observe($('main'));
appearance();
document.fonts.load('650 100px Manrope', '00:00').then(tick);

// Displace the backdrop along the inward normal of the search capsule.
// Only the rounded rim bends light. Recompute the map when its size changes.
function lensMap(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d'),
    image = ctx.createImageData(width, height);
  const r = height / 2;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const dx = x - Math.max(r, Math.min(width - r, x)),
        dy = y - r;
      const radius = Math.hypot(dx, dy),
        depth = Math.max(0, r - radius);
      const bend = depth < 12 ? Math.cos(((depth / 12) * Math.PI) / 2) ** 2 : 0;
      const index = (y * width + x) * 4;
      image.data[index] = 128 - (126 * bend * dx) / (radius || 1);
      image.data[index + 1] = 128 - (126 * bend * dy) / (radius || 1);
      image.data[index + 3] = 255;
    }
  ctx.putImageData(image, 0, 0);
  $('#map').setAttribute('href', canvas.toDataURL());
}
let lensTimer;
new ResizeObserver(([entry]) => {
  const { inlineSize, blockSize } = entry.borderBoxSize[0];
  clearTimeout(lensTimer);
  if (inlineSize)
    lensTimer = setTimeout(() => lensMap(Math.round(inlineSize), Math.round(blockSize)), 90);
}).observe($('#search'));
