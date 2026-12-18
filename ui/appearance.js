function appearance() {
  const wasWall = $('main').dataset.wall,
    wasTheme = document.body.dataset.theme;
  document.body.dataset.theme = prefs.theme;
  document.body.classList.toggle('matte', prefs.glass === 'matte');
  $('main').dataset.wall = prefs.wall;
  const iconURL = '../assets/' + prefs.icon + '.png';
  if ($('#brandIcon').getAttribute('src') !== iconURL) {
    $('#brandIcon').src = iconURL;
    $('link[rel=icon]').href = iconURL;
  }
  positionClock($('#clock'));
  const top = ((100 - prefs.clock.height) * prefs.clock.top) / 100;
  $('#date').hidden = top < 48 && top + prefs.clock.height > 41;
  if (
    wasWall &&
    (wasWall !== prefs.wall || wasTheme !== prefs.theme) &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches
  )
    $('main').animate([{ opacity: 0.68 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
}
api.onAppearance((data) => {
  Object.assign(prefs, data);
  savePrefs();
  appearance();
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
new ResizeObserver(([entry]) => {
  const { inlineSize, blockSize } = entry.borderBoxSize[0];
  clearTimeout(lensTimer);
  if (inlineSize)
    lensTimer = setTimeout(() => lensMap(Math.round(inlineSize), Math.round(blockSize)), 90);
}).observe($('#search'));
