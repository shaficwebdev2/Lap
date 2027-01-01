(() => {
  'use strict';
  const allowed = new Set(['overview', 'onboarding', 'companies', 'prospects', 'demos', 'processing', 'integrations', 'outputs', 'reports', 'access', 'audit', 'settings']);
  let onNavigate = null;
  let lastRoute = null;
  const current = () => {
    const route = decodeURIComponent(location.hash.replace(/^#\/?/, '').split(/[?&]/, 1)[0]).trim();
    return allowed.has(route) ? route : 'overview';
  };
  const navigate = (route, {replace = false} = {}) => {
    const next = allowed.has(String(route)) ? String(route) : 'overview';
    const hash = `#${next}`;
    if (location.hash === hash) return next;
    if (replace) history.replaceState(null, '', hash);
    else location.hash = hash;
    lastRoute = next;
    return next;
  };
  const attach = callback => {
    onNavigate = callback;
    const sync = () => {
      const route = current();
      if (route === lastRoute) return;
      lastRoute = route;
      onNavigate?.(route);
    };
    window.addEventListener('hashchange', sync);
    const route = current();
    lastRoute = route;
    if (!location.hash) history.replaceState(null, '', `#${route}`);
    onNavigate?.(route);
    return () => window.removeEventListener('hashchange', sync);
  };
  window.LapAdminRouter = Object.freeze({attach, navigate, current, routes: Object.freeze([...allowed])});
})();
