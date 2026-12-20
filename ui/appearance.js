function appearance() {
  const wasWall = $('main').dataset.wall;
  document.body.classList.toggle('matte', prefs.glass === 'matte');
  $('main').dataset.wall = prefs.wall;
  const iconURL = '../assets/' + prefs.icon + '.png';
  if ($('#brandIcon').getAttribute('src') !== iconURL) {
    $('#brandIcon').src = iconURL;
    $('link[rel=icon]').href = iconURL;
  }
  positionClock($('#clock'));
  const top = ((100 - prefs.clock.height) * prefs.clock.top) / 100;
  const badge = $('#privateNotice');
  const { width, left } = prefs.clock;
  const center = ((100 - width) * left) / 100 + width / 2;
  badge.style.left = 'clamp(165px, ' + center + '%, 100% - 165px)';
  badge.style.top = 'max(6px, ' + top + '% - 29px)';
  $('#date').hidden = top < 48 && top + prefs.clock.height > 41;
  if (wasWall && wasWall !== prefs.wall && !matchMedia('(prefers-reduced-motion: reduce)').matches)
    $('main').animate([{ opacity: 0.68 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
}
api.onAppearance((data) => {
  const engine = prefs.engine;
  Object.assign(prefs, data);
  if (engine !== prefs.engine) updateEngine();
  savePrefs();
  appearance();
  scheduleLens();
  scheduleClock();
});
api.action('appearance', prefs);
appearance();
startClock($('#clock'));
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
let lastLens = '';
function scheduleLens() {
  const { offsetWidth: inlineSize, offsetHeight: blockSize } = $('#search');
  const key = inlineSize + 'x' + blockSize;
  clearTimeout(lensTimer);
  if (inlineSize && prefs.glass === 'liquid' && key !== lastLens)
    lensTimer = setTimeout(() => {
      lensMap(inlineSize, blockSize);
      lastLens = key;
    }, 90);
}
new ResizeObserver(scheduleLens).observe($('#search'));
