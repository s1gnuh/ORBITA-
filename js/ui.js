/* ORBITA — shared interface pieces
 *
 * Small, dependency-free components every page can use:
 *   toast()          brief feedback that does not move the layout
 *   confirmDialog()  a modal question; a bottom sheet on a phone
 *   enhancePasswordFields()  show / hide toggle on every password input
 *   validateField()  inline field errors wired to aria-invalid
 */

import { el, qsa } from './utils.js';

/* --- Toast ----------------------------------------------------------------
 * One polite live region; each message slides in above the bottom nav and
 * leaves on its own. Never the only place an error is reported: forms keep
 * their inline messages, toasts confirm that something happened.
 */

let toastHost = null;

export function toast(message, { tone = 'neutral', duration = 3200 } = {}) {
  if (!toastHost || !toastHost.isConnected) {
    toastHost = el('div', { className: 'toast-host', attrs: { role: 'status', 'aria-live': 'polite' } });
    document.body.append(toastHost);
  }
  const node = el('div', { className: `toast toast--${tone}`, text: message });
  toastHost.append(node);
  window.setTimeout(() => {
    node.classList.add('is-leaving');
    window.setTimeout(() => node.remove(), 260);
  }, duration);
  return node;
}

/* Adds a <dialog> to the page and opens it modally; browsers without
 * showModal get a plain open dialog. */
export function presentDialog(dialog) {
  document.body.append(dialog);
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}

/* --- Confirmation dialog -------------------------------------------------
 * Resolves true when confirmed, false when cancelled, dismissed with Escape
 * or by tapping the backdrop. The native <dialog> gives focus trapping and
 * an inert background; focus returns to whatever opened it.
 */

let dialogCount = 0;

export function confirmDialog({ title, body, confirmLabel = 'Xác nhận', cancelLabel = 'Hủy', danger = false }) {
  return new Promise((resolve) => {
    const id = `dialog-${++dialogCount}`;
    const opener = document.activeElement;
    const cancel = el('button', { className: 'btn btn--secondary', text: cancelLabel, attrs: { type: 'button', value: 'cancel' } });
    const confirm = el('button', {
      className: `btn ${danger ? 'btn--danger' : 'btn--primary'}`,
      text: confirmLabel,
      attrs: { type: 'button', value: 'confirm', 'data-confirm': '' },
    });
    const dialog = el('dialog', {
      className: 'sheet',
      attrs: { 'aria-labelledby': `${id}-title`, ...(body ? { 'aria-describedby': `${id}-body` } : {}) },
      children: [
        el('div', { className: 'sheet__handle', attrs: { 'aria-hidden': 'true' } }),
        el('h2', { className: 'sheet__title', text: title, attrs: { id: `${id}-title` } }),
        body ? el('p', { className: 'sheet__body pre-line', text: body, attrs: { id: `${id}-body` } }) : null,
        el('div', { className: 'sheet__actions', children: [cancel, confirm] }),
      ],
    });

    let settled = false;
    const finish = (answer) => {
      if (settled) return;
      settled = true;
      if (typeof dialog.close === 'function' && dialog.open) dialog.close();
      dialog.remove();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
      resolve(answer);
    };

    cancel.addEventListener('click', () => finish(false));
    confirm.addEventListener('click', () => finish(true));
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      finish(false);
    });
    /* A click on the dialog element itself, not its content, is the backdrop. */
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) finish(false);
    });

    presentDialog(dialog);
    /* A destructive question starts on the safe answer. */
    (danger ? cancel : confirm).focus();
  });
}

/* --- Password fields ------------------------------------------------------ */

const EYE = ['M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z', 'M12 14.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6Z'];
const EYE_OFF = ['M3.5 3.5l17 17', 'M10.2 6.6A9.6 9.6 0 0 1 12 6.5c6 0 9.5 5.5 9.5 5.5a16.6 16.6 0 0 1-2.9 3.4', 'M6.6 7.9A16 16 0 0 0 2.5 12s3.5 6.5 9.5 6.5a9 9 0 0 0 4.1-1', 'M10 10a2.8 2.8 0 0 0 4 4'];

function eyeIcon(paths) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

export function enhancePasswordFields(root = document) {
  for (const input of qsa('input[type="password"]:not([data-enhanced])', root)) {
    input.dataset.enhanced = '';
    const toggle = el('button', {
      className: 'input-affix',
      attrs: { type: 'button', 'aria-label': 'Hiện mật khẩu', 'aria-pressed': 'false', 'aria-controls': input.id || null },
      children: [eyeIcon(EYE)],
    });
    toggle.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      toggle.setAttribute('aria-pressed', String(show));
      toggle.setAttribute('aria-label', show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
      toggle.replaceChildren(eyeIcon(show ? EYE_OFF : EYE));
    });
    const wrap = el('div', { className: 'input-wrap' });
    input.replaceWith(wrap);
    wrap.append(input, toggle);
  }
}

/* --- Inline validation ----------------------------------------------------
 * Shows `message` under the field (or clears it) and keeps aria-invalid and
 * aria-describedby in step, so screen readers hear the same error. Returns
 * true when the field is valid.
 */

export function validateField(input, message) {
  const field = input.closest('.field');
  let error = field?.querySelector('.field__error');
  if (message) {
    if (!error && field) {
      error = el('p', { className: 'field__error', attrs: { id: `${input.id}-error` } });
      field.append(error);
    }
    if (error) error.textContent = message;
    input.setAttribute('aria-invalid', 'true');
    if (error) input.setAttribute('aria-describedby', error.id);
    return false;
  }
  error?.remove();
  input.removeAttribute('aria-invalid');
  input.removeAttribute('aria-describedby');
  return true;
}

/* Clears a field's error as soon as the student starts correcting it. */
export function clearErrorsOnInput(form) {
  form.addEventListener('input', (event) => {
    if (event.target instanceof HTMLInputElement && event.target.getAttribute('aria-invalid') === 'true') {
      validateField(event.target, null);
    }
  });
}

/* Debounce for search boxes: waits until typing pauses. */
export function debounce(fn, wait = 200) {
  let timer = 0;
  return (...args) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => fn(...args), wait);
  };
}

/* A short tap of the vibration motor for a decisive action (rating a card,
 * submitting an exercise), as native apps do. Android only: iOS browsers
 * ignore it. Skipped when the student has asked for reduced motion. */
export function haptic(duration = 10) {
  if (typeof navigator.vibrate !== 'function') return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  try { navigator.vibrate(duration); } catch { /* not allowed here */ }
}
