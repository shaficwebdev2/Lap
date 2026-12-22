(() => {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/admin-sw.js', { scope: '/admin' })
      .then(registration => registration.update())
      .catch(() => {});
  }, { once: true });
})();
