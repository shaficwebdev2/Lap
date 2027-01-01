(() => {
  'use strict';
  const setStatus = (element, message, kind = 'info') => {
    if (!element) return;
    element.textContent = String(message ?? '');
    element.dataset.status = ['info', 'success', 'warning', 'error'].includes(kind) ? kind : 'info';
    element.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    element.setAttribute('aria-live', kind === 'error' ? 'assertive' : 'polite');
  };
  const setBusy = (button, busy, busyLabel = 'Working…') => {
    if (!button) return;
    if (busy) {
      if (!button.dataset.idleLabel) button.dataset.idleLabel = button.textContent;
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      button.textContent = busyLabel;
    } else {
      button.disabled = false;
      button.removeAttribute('aria-busy');
      if (button.dataset.idleLabel) button.textContent = button.dataset.idleLabel;
      delete button.dataset.idleLabel;
    }
  };
  const focusFirstInvalid = form => {
    const invalid = form?.querySelector(':invalid');
    if (!invalid) return false;
    invalid.focus();
    invalid.reportValidity?.();
    return true;
  };
  window.LapAdminUI = Object.freeze({setStatus, setBusy, focusFirstInvalid});
})();
