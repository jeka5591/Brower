// Isolated world only. The site has no bridge. Typing can only change a
// boolean indicator in the browser chrome. Saving requires an explicit request
// from the trusted browser panel while this exact document is still active.
const { ipcRenderer } = require('electron');
if (process.isMainFrame && location.protocol === 'https:' && window.isSecureContext) {
  let candidate = null;
  function usable(input) {
    return (
      input instanceof HTMLInputElement &&
      !input.disabled &&
      !input.readOnly &&
      input.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    );
  }
  function fields(password) {
    if (
      !usable(password) ||
      password.type !== 'password' ||
      password.autocomplete.includes('new-password')
    )
      return;
    const form = password.form;
    if (form) {
      try {
        if (new URL(form.action, location.href).origin !== location.origin) return;
      } catch {
        return;
      }
    }
    const inputs = Array.from(form ? form.elements : document.querySelectorAll('input')).filter(usable);
    if (inputs.filter((el) => el.type === 'password').length !== 1) return;
    const login = inputs
      .slice(0, inputs.indexOf(password))
      .findLast(
        (el) => ['text', 'email', 'tel'].includes(el.type) && !el.autocomplete.includes('one-time-code'),
      );
    if (login) return { login, password };
  }
  function current() {
    const pair = fields(candidate?.password);
    return pair && pair.login === candidate.login ? pair : null;
  }
  document.addEventListener(
    'input',
    (event) => {
      if (!event.isTrusted || !(event.target instanceof HTMLInputElement)) return;
      const input = event.target;
      const password =
        input.type === 'password'
          ? input
          : (input.form ?? document).querySelector('input[type=password]');
      const pair = fields(password);
      if (!pair || ![pair.password, pair.login].includes(input)) return;
      const wasOffered = !!candidate;
      candidate = pair.login.value.trim() && pair.password.value ? pair : null;
      if (!!candidate !== wasOffered) ipcRenderer.send('loginOffer', !!candidate);
    },
    true,
  );
  ipcRenderer.on('saveRequested', (_, origin) => {
    if (origin !== location.origin) return;
    const pair = current();
    if (!pair) {
      ipcRenderer.send('loginResponse', null);
      return;
    }
    ipcRenderer.send('loginResponse', { username: pair.login.value, password: pair.password.value });
    candidate = null;
  });
  ipcRenderer.on('fillRequested', (_, { origin, username, password }) => {
    if (location.origin !== origin) return;
    const pair = Array.from(document.querySelectorAll('input[type=password]')).map(fields).find(Boolean);
    if (pair) {
      pair.login.value = username;
      pair.password.value = password;
      for (const field of [pair.login, pair.password]) {
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new Event('change', { bubbles: true }));
      }
      candidate = null;
    }
    ipcRenderer.send('fillResult', !!pair);
  });
}
