(() => {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/review-sw.js', { scope: '/review' })
      .then(registration => registration.update())
      .catch(() => {});
  }, { once: true });
})();
