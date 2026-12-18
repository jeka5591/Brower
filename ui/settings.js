function settings() {
  if (api.desktopIcon) {
    $('#desktopIcon').hidden = false;
    $('#desktopIcon').onclick = async () => {
      $('#iconStatus').textContent = await api.desktopIcon();
    };
  }

  const preview = $('#preview'),
    clock = prefs.clock,
    ranges = {};
  const selectors = {
    '#themes': 'theme',
    '#walls': 'wall',
    '#logos': 'icon',
    '#surfaces': 'glass',
    '#faces': 'face',
  };
  function commit() {
    api.action('appearance', prefs);
  }
  function redraw() {
    document.body.dataset.theme = prefs.theme;
    preview.dataset.wall = prefs.wall;
    for (const [selector, key] of Object.entries(selectors)) {
      for (const button of $(selector).children)
        button.setAttribute('aria-pressed', button.dataset.value === prefs[key]);
    }
    $('#glassTime').checked = prefs.icy;
    for (const key in ranges) ranges[key].value = clock[key];
    positionClock($('#sample'));
    scheduleClock();
  }
  for (const [id, choices] of [
    ['walls', walls],
    ['logos', logos],
  ]) {
    for (const [value, title] of Object.entries(choices)) {
      const choice = document.createElement('button');
      choice.title = title;
      choice.setAttribute('aria-label', title);
      choice.dataset.value = value;
      if (id === 'walls') {
        choice.className = 'wall';
        choice.dataset.wall = value;
      } else {
        const img = new Image();
        img.src = '../assets/' + value + '.png';
        img.alt = '';
        choice.append(img);
      }
      $('#' + id).append(choice);
    }
  }
  for (const [selector, key] of Object.entries(selectors)) {
    for (const button of $(selector).children)
      button.onclick = () => {
        prefs[key] = button.dataset.value;
        redraw();
        commit();
      };
  }
  $('#custom').onclick = () => {
    const group = $('#customize');
    group.hidden = !group.hidden;
    $('#custom').setAttribute('aria-expanded', !group.hidden);
  };
  function sizePreview() {
    preview.style.aspectRatio = innerWidth + '/' + Math.max(1, innerHeight - 94);
  }
  window.addEventListener('resize', sizePreview);
  sizePreview();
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
      clock[key] = Number(input.value);
      redraw();
      commit();
    };
    input.onchange = commit;
    ranges[key] = input;
    row.append(name, input);
    $('#ranges').append(row);
  }
  $('#glassTime').onchange = (e) => {
    prefs.icy = e.target.checked;

    redraw();
    commit();
  };
  $('#reset').onclick = () => {
    Object.assign(clock, initialClock);
    redraw();
    commit();
  };
  function position(event) {
    const rect = preview.getBoundingClientRect();
    function axis(pos, extent) {
      return Math.round(
        100 * Math.max(0, Math.min(1, (pos - extent / 200) / Math.max(0.01, 1 - extent / 100))),
      );
    }

    clock.left = axis((event.clientX - rect.x) / rect.width, clock.width);
    clock.top = axis((event.clientY - rect.y) / rect.height, clock.height);
    commit();
    redraw();
  }
  preview.onpointerdown = (e) => {
    preview.setPointerCapture(e.pointerId);
    position(e);
  };
  preview.onpointermove = (e) => {
    if (preview.hasPointerCapture(e.pointerId)) position(e);
  };
  preview.onlostpointercapture = commit;
  preview.title = 'Перетащите часы для изменения положения';

  startClock($('#sample'));
  redraw();
}
