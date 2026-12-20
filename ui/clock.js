// A padded 320 x 116 grid with equal-width digit cells and one shared baseline.
// The paths are stroke centre lines; the outer silhouette stays vector-sharp.
const outlines = [
  'M32 12C16 12 9 23 9 42V70C9 89 16 100 32 100S55 89 55 70V42C55 23 48 12 32 12Z',
  'M15 30L36 12V100',
  'M10 33C11 20 20 12 32 12C46 12 54 21 54 33C54 44 49 51 39 61L9 99H56',
  'M11 25C16 16 23 12 33 12C46 12 54 20 54 32C54 45 45 53 30 53C46 53 56 62 56 76C56 90 46 100 32 100C20 100 12 95 8 85',
  'M46 100V12L7 73H58',
  'M53 13H14L11 55C16 49 23 46 32 46C46 46 55 57 55 73S45 100 31 100C20 100 12 95 8 86',
  'M52 24C47 16 41 12 32 12C15 12 9 28 9 52V73C9 89 18 100 32 100S55 89 55 73S46 46 32 46C20 46 9 56 9 72',
  'M8 13H56L21 99',
  'M32 54C18 54 11 45 11 33C11 20 20 12 32 12S53 20 53 33C53 45 46 54 32 54C16 54 8 64 8 77C8 91 18 100 32 100S56 91 56 77C56 64 48 54 32 54Z',
  'M12 88C17 96 23 100 32 100C49 100 55 84 55 60V39C55 23 46 12 32 12S9 23 9 39S18 66 32 66C44 66 55 56 55 40',
];
const segments = [
  'abcdef',
  'bc',
  'abdeg',
  'abcdg',
  'bcfg',
  'acdfg',
  'acdefg',
  'abc',
  'abcdefg',
  'abcdfg',
];
const bars = {
  a: 'M19 11H45',
  b: 'M55 21V45',
  c: 'M55 67V91',
  d: 'M19 101H45',
  e: 'M9 67V91',
  f: 'M9 21V45',
  g: 'M19 56H45',
};
const vectorWidth = 320,
  vectorHeight = 116;
function clockShape(digits, face, ratio) {
  const weight = { classic: 15, fine: 7, digital: 10 }[face];
  const paths = [];
  for (const [index, digit] of Array.from(digits.replace(':', '')).entries()) {
    const x = [3, 76, 172, 245][index];
    const d =
      face === 'digital'
        ? Array.from(segments[digit], (segment) => bars[segment]).join(' ')
        : outlines[digit];
    paths.push('<path transform="translate(' + x + ')" d="' + d + '"/>');
  }
  // Compensate for independent X/Y stretching so the separator stays circular.
  const rx = Math.min(7, weight * 0.54, 9 / ratio);
  const dots = [36, 76]
    .map((y) => '<ellipse cx="156" cy="' + y + '" rx="' + rx + '" ry="' + rx * ratio + '"/>')
    .join('');
  const shape = `<g transform="translate(4 2)"><g fill="none" stroke="white" stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round">${paths.join('')}</g>${dots}</g>`;
  const image = (contents) =>
    'data:image/svg+xml,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="348" viewBox="0 0 320 116" preserveAspectRatio="none">${contents}</svg>`,
    );
  // Edge lighting stays in SVG at the output resolution. The refraction
  // texture below never determines the outline or clips the strokes.
  const blur = weight * 0.11;
  const highlights = `<filter id="rim" filterUnits="userSpaceOnUse" x="0" y="0" width="320" height="116" color-interpolation-filters="sRGB">
    <feGaussianBlur in="SourceAlpha" stdDeviation="${blur}" result="soft"/>
    <feOffset in="soft" dx="${blur * 0.48}" dy="${blur * 0.85}" result="down"/>
    <feOffset in="soft" dx="-${blur * 0.5}" dy="-${blur * 0.9}" result="up"/>
    <feComposite in="SourceAlpha" in2="down" operator="out" result="top"/>
    <feComposite in="SourceAlpha" in2="up" operator="out" result="bottom"/>
    <feComposite in="top" in2="bottom" operator="arithmetic" k2="1.22" k3=".68" result="light"/>
    <feFlood flood-color="white"/>
    <feComposite in2="light" operator="in"/>
  </filter><g filter="url(#rim)">${shape}</g>`;
  return { mask: image(shape), shine: image(highlights) };
}

// Build a continuous height field from the alpha mask. Three separable box
// passes approximate a Gaussian without quantising the gradient to 8 bits.
function smooth(source, width, height, radius) {
  const buffer = new Float32Array(source.length);
  function pass(input, output, count, length, stride, step) {
    for (let line = 0; line < count; line++) {
      const start = line * step;
      let sum = 0;
      for (let i = -radius; i < length; i++) {
        if (i + radius < length) sum += input[start + (i + radius) * stride];
        if (i > radius) sum -= input[start + (i - radius - 1) * stride];
        if (i >= 0) output[start + i * stride] = sum / (2 * radius + 1);
      }
    }
  }
  for (let i = 0; i < 3; i++) {
    pass(source, buffer, height, width, 1, width);
    pass(buffer, source, width, height, width, 1);
  }
}
function glassMaps(image, face) {
  const canvas = document.createElement('canvas');
  // A small settings preview only needs a single-resolution displacement map.
  const scale = clockNode.id === 'sample' ? 1 : 3;
  const width = (canvas.width = vectorWidth * scale),
    height = (canvas.height = vectorHeight * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const field = new Float32Array(width * height);
  for (let i = 0; i < field.length; i++) field[i] = pixels[4 * i + 3] / 255;
  const radius = Math.round(((face === 'fine' ? 5 : face === 'digital' ? 7 : 9) * scale) / 3);
  smooth(field, width, height, radius);
  const lens = ctx.createImageData(width, height);
  for (let i = 0; i < field.length; i++) {
    const dx = i % width === 0 || i % width === width - 1 ? 0 : field[i + 1] - field[i - 1];
    const dy = (field[i + width] || 0) - (field[i - width] || 0);
    lens.data[4 * i] = 128 + dx * radius * 110;
    lens.data[4 * i + 1] = 128 + dy * radius * 110;
    lens.data[4 * i + 3] = 255;
  }
  ctx.putImageData(lens, 0, 0);
  $('#timeMap').setAttribute('href', canvas.toDataURL());
}

let clockNode,
  renderKey = '',
  resizeTimer;
function scheduleClock() {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(renderTime, 90);
}
async function renderTime() {
  if (!clockNode || !clockNode.clientWidth || !clockNode.clientHeight) return;
  const now = new Date();
  const digits = now.toLocaleTimeString('ru', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const { width, height } = clockNode.getBoundingClientRect();
  const ratio = (width * vectorHeight) / (height * vectorWidth);
  const key = digits + prefs.face + prefs.icy + ratio.toFixed(3);
  if (renderKey === key) return;
  renderKey = key;
  const { mask: source, shine } = clockShape(digits, prefs.face, ratio);
  const img = new Image();
  img.src = source;
  if (prefs.icy) {
    const rim = new Image();
    rim.src = shine;
    await Promise.all([img.decode(), rim.decode()]);
  } else await img.decode();
  if (renderKey !== key) return;
  if (prefs.icy) {
    glassMaps(img, prefs.face);
    clockNode.style.setProperty('--shine-map', 'url("' + shine + '")');
  }
  clockNode.style.setProperty('--digits', 'url("' + source + '")');
  clockNode.dataset.face = prefs.face;
  clockNode.setAttribute('datetime', digits);
  clockNode.setAttribute('aria-label', digits);
  if ($('#date'))
    $('#date').textContent = now.toLocaleDateString('ru', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });
}
function startClock(node) {
  clockNode = node;
  new ResizeObserver(scheduleClock).observe(node);
  function tick() {
    renderTime();
    setTimeout(tick, 60020 - (Date.now() % 60000));
  }
  tick();
}
