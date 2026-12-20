(() => {
  const tour = $('#tour'),
    card = $('#tourCard'),
    focus = $('#tourFocus');
  const steps = [
    [
      '#search',
      'Привет! Это Kivox',
      'Введите запрос или адрес сайта. Кнопка слева меняет поисковик.',
    ],
    [
      '.shortcut:last-child button',
      'Любимые сайты',
      'Нажмите плюс, чтобы добавить ярлык. Его название и значок можно изменить.',
    ],
    [
      '#private',
      'Инкогнито',
      'Маска открывает приватную вкладку. Посещённые сайты не попадут в историю.',
    ],
    [
      '#settings',
      'Настройте Kivox',
      'Здесь можно изменить фон и часы. В разделе «Пароли» задайте свой PIN-код.',
    ],
  ];
  let step = 0,
    timer,
    first = true,
    tab;
  function place() {
    if (!tour.open) return;
    const rect = $(steps[step][0]).getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const y =
      rect.top >= card.offsetHeight + 36 ? rect.top - card.offsetHeight - 22 : rect.bottom + 22;
    Object.assign(focus.style, {
      left: rect.left - 5 + 'px',
      top: rect.top - 5 + 'px',
      width: rect.width + 10 + 'px',
      height: rect.height + 10 + 'px',
    });
    const left = Math.max(
      12,
      Math.min(innerWidth - card.offsetWidth - 12, cx - card.offsetWidth / 2),
    );
    card.style.left = left + 'px';
    card.style.top = Math.max(12, Math.min(innerHeight - card.offsetHeight - 12, y)) + 'px';
    card.style.setProperty('--look-y', y < rect.top ? '3px' : '-3px');
    card.style.setProperty('--look-x', cx > left + 110 ? '4px' : '-2px');
  }
  function show(index, auto) {
    clearTimeout(timer);
    if (index >= steps.length) return tour.close();
    step = index;
    $('#tourTitle').textContent = steps[step][1];
    $('#tourText').textContent = steps[step][2];
    $('#tourCount').textContent = step + 1 + ' / ' + steps.length;
    const last = step === steps.length - 1;
    $('#tourNext').textContent = last ? 'Готово' : 'Дальше';
    $('#tourSkip').hidden = last;
    if (!tour.open) tour.showModal();
    place();
    if (auto && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      timer = setTimeout(() => {
        if (tour.open) show(step + 1, true);
      }, 4700);
  }
  $('#tourNext').onclick = () => show(step + 1, false);
  $('#tourSkip').onclick = () => tour.close();
  tour.onclose = () => clearTimeout(timer);
  tour.onkeydown = () => clearTimeout(timer);
  window.addEventListener('resize', place);
  api.onTour(() => show(0, false));
  api.onTabs((tabs) => {
    const active = tabs.find((t) => t.active);
    if (!active) return;
    if (tour.open && (active.url || tab !== active.id)) tour.close();
    tab = active.id;
    if (!first) return;
    first = false;
    if (active.private || active.url || stored('kivox.tourSeen', false)) return;
    localStorage.setItem('kivox.tourSeen', 'true');
    show(0, true);
  });
})();
api.action('state');
