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
