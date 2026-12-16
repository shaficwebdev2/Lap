(() => {
  let installPrompt = null;
  const installButton = document.querySelector('#install-app');
  const installHelp = document.querySelector('#install-help');
  const status = document.querySelector('#connection-status');
  const setStatus = () => {
    if (!status) return;
    status.textContent = navigator.onLine ? 'You are online. Sign in to access your company workspace.' : 'You are offline. Only this public page is available; company data is not stored for offline use.';
    status.dataset.state = navigator.onLine ? 'online' : 'offline';
  };
  const hideInstall = () => { if (installButton) { installButton.hidden = true; installButton.style.display = 'none'; } };
  const showInstall = () => { if (installButton && !window.matchMedia('(display-mode: standalone)').matches) { installButton.hidden = false; installButton.style.display = 'inline-block'; } };
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault(); installPrompt = event; showInstall();
  });
  installButton?.addEventListener('click', async () => {
    if (!installPrompt) { installHelp?.toggleAttribute('hidden'); return; }
    const prompt = installPrompt; installPrompt = null;
    try { await prompt.prompt(); await prompt.userChoice; } catch { /* Browser may dismiss or reject the prompt. */ }
    hideInstall();
  });
  window.addEventListener('appinstalled', () => { installPrompt = null; hideInstall(); if (installHelp) installHelp.hidden = true; });
  window.addEventListener('online', setStatus);
  window.addEventListener('offline', setStatus);
  setStatus();
  if ('serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(registration => registration.update()).catch(() => {}));
  }
  if (window.matchMedia('(display-mode: standalone)').matches) hideInstall();
})();
