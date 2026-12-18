// The glyph mask, lens and edge lighting are shared by the clock and its preview.
// Generate them only when the time or typeface changes, never during a drag.
const clockWidth = 960,
  clockHeight = 280;
function clockCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = clockWidth;
  canvas.height = clockHeight;
  return canvas.getContext('2d', { willReadFrequently: true });
}

function segmentedTime(ctx, digits) {
  const patterns = [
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
    a: [10, 0, 42, 9],
    b: [53, 6, 9, 42],
    c: [53, 52, 9, 42],
    d: [10, 91, 42, 9],
    e: [0, 52, 9, 42],
    f: [0, 6, 9, 42],
    g: [10, 45.5, 42, 9],
  };
  ctx.scale(clockWidth / 310, clockHeight / 104);
  ctx.translate(4, 2);
  ctx.beginPath();
  for (const digit of digits) {
    if (digit === ':') {
      ctx.roundRect(2, 27, 10, 10, 3);
      ctx.roundRect(2, 63, 10, 10, 3);
      ctx.translate(24, 0);
    } else {
      for (const segment of patterns[Number(digit)]) ctx.roundRect(...bars[segment], 3.5);
      ctx.translate(72, 0);
    }
  }
  ctx.fill();
}
function glyphMask(face, digits) {
  const ctx = clockCanvas();
  if (face === 'digital') segmentedTime(ctx, digits);
  else {
    ctx.font = face === 'fine' ? 'normal 260px Georgia, "Times New Roman", serif' : '740 260px Manrope';
    ctx.letterSpacing = face === 'fine' ? '2px' : '-12px';
    const bounds = ctx.measureText(digits);
    const width = bounds.actualBoundingBoxLeft + bounds.actualBoundingBoxRight;
    const height = bounds.actualBoundingBoxAscent + bounds.actualBoundingBoxDescent;
    ctx.translate(4, 4);
    ctx.scale((clockWidth - 8) / width, (clockHeight - 8) / height);
    ctx.fillText(digits, bounds.actualBoundingBoxLeft, bounds.actualBoundingBoxAscent);
  }
  return ctx.canvas;
}

function clockLenses(mask) {
  const ctx = clockCanvas();
  const w = clockWidth,
    h = clockHeight;
  const lens = ctx.createImageData(w, h),
    shine = ctx.createImageData(w, h);
  // Smoothed alpha is a height field. Its slopes bend the wallpaper towards
  // the centre of each stroke and catch the highlights along the glass rim.
  ctx.filter = 'blur(8px)';
  ctx.drawImage(mask, 0, 0);
  const alpha = ctx.getImageData(0, 0, w, h).data;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = 4 * (y * w + x);
      const a = k + 3;
      const dx = ((alpha[a + 4] || 0) - (alpha[a - 4] || 0)) / 24;
      const dy = ((alpha[a + 4 * w] || 0) - (alpha[a - 4 * w] || 0)) / 24;
      lens.data[k] = 128 + dx * 120;
      lens.data[k + 1] = 128 + dy * 120;
      lens.data[k + 3] = 255;
      const light = dx * 0.55 + dy * 0.83;
      const rim = Math.hypot(dx, dy);
      const white = light > 0 || rim > 0.86;
      shine.data[k] = shine.data[k + 1] = shine.data[k + 2] = white ? 255 : 12;
      shine.data[k + 3] = Math.min(235, Math.abs(light) * 115 + Math.max(0, rim - 0.6) * 230);
    }
  ctx.putImageData(lens, 0, 0);
  $('#timeMap').setAttribute('href', ctx.canvas.toDataURL());
  ctx.putImageData(shine, 0, 0);
  return ctx.canvas.toDataURL();
}
let renderedTime = '';
function renderTime() {
  const now = new Date();
  const digits = now.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
  const key = digits + prefs.face + prefs.icy;
  if (renderedTime !== key) {
    const mask = glyphMask(prefs.face, digits);
    const maskURL = mask.toDataURL();
    const shine = prefs.icy ? clockLenses(mask) : null;
    for (const node of [$('#clock'), $('#sample')]) {
      node.style.setProperty('--digits', 'url("' + maskURL + '")');
      if (shine) node.style.setProperty('--shine-map', 'url("' + shine + '")');
      node.dataset.face = prefs.face;
      if (renderedTime && !matchMedia('(prefers-reduced-motion: reduce)').matches)
        node.animate(
          [
            { opacity: 0.42, translate: '0 5px' },
            { opacity: 1, translate: '0 0' },
          ],
          { duration: 280, easing: 'ease-out' },
        );
    }
    renderedTime = key;
  }
  $('#clock').setAttribute('datetime', digits);
  $('#clock').setAttribute('aria-label', digits);
  $('#date').textContent = now.toLocaleDateString('ru', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}
function tick() {
  renderTime();
  setTimeout(tick, 60020 - (Date.now() % 60000));
}
