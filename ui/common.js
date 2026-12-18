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

const logos = { icon: 'Оригинал', prism: 'Призма', orbit: 'Орбита', ice: 'Лёд' };
const initialClock = { width: 30, height: 14, left: 50, top: 29 };
const walls = { coil: 'Кольца', halo: 'Сферы', grid: 'Квадраты', fade: 'Градиент', black: 'Чёрный фон' };
delete prefs.theme;
if (!Object.hasOwn(walls, prefs.wall)) prefs.wall = 'coil';
if (!Object.hasOwn(logos, prefs.icon)) prefs.icon = 'icon';
if (!['liquid', 'matte'].includes(prefs.glass)) prefs.glass = 'liquid';
prefs.clock = { ...initialClock, ...prefs.clock };
delete prefs.clock.full;
if (!['classic', 'fine', 'digital'].includes(prefs.face)) prefs.face = 'classic';
prefs.icy ??= true;

function positionClock(node) {
  const { width, height, left, top } = prefs.clock;
  Object.assign(node.style, {
    width: width + '%',
    height: height + '%',
    left: ((100 - width) * left) / 100 + '%',
    top: ((100 - height) * top) / 100 + '%',
  });
  node.classList.toggle('icy', prefs.icy);
}
function engineIcon(engine) {
  return icon(engine === 'Яндекс' ? 'yandex' : 'google');
}
function engineMenu(list, select) {
  list.replaceChildren();
  for (const engine of engines) {
    const button = document.createElement('button');
    button.append(engineIcon(engine), engine);
    button.setAttribute('aria-pressed', engine === prefs.engine);
    if (engine === prefs.engine) button.append(icon('check'));
    button.onclick = () => select(engine);
    list.append(button);
  }
}
