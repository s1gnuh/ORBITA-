/* ORBITA — what makes the web app behave like an installed one
 *
 * Install: the browser's install offer (Android, Chrome and Edge) is kept so
 * Profile can show an "Install ORBITA" button when the student chooses to,
 * instead of a banner nobody asked for. iPhone and iPad have no such offer;
 * there Profile explains Share > Add to Home Screen.
 *
 * Pull to refresh: opened from the home screen there is no browser reload
 * button, so the four tab screens reload when pulled down from the top, as
 * native apps do. Lessons, flashcards and exercises do not: a pull there
 * must never throw away work in progress.
 */

import { el } from './utils.js';

let deferredPrompt = null;
const listeners = new Set();

const notify = (kind) => { for (const fn of listeners) fn(kind); };

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredPrompt = event;
  notify('available');
});

window.addEventListener('appinstalled', () => {
  deferredPrompt = null;
  notify('installed');
});

export function isStandalone() {
  return Boolean(window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true);
}

export function isIOS() {
  const ua = navigator.userAgent || '';
  /* iPadOS reports itself as a Mac; the touch screen gives it away. */
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

/* 'prompt' when the browser can install ORBITA itself, 'ios' when the
 * student has to use Add to Home Screen, null when there is nothing to offer
 * (already installed, or a browser that cannot install). */
export function installOption() {
  if (isStandalone()) return null;
  if (deferredPrompt) return 'prompt';
  if (isIOS()) return 'ios';
  return null;
}

export function onInstallChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/* Shows the browser's own install dialog. Resolves 'accepted', 'dismissed'
 * or 'unavailable'. The offer can be used once. */
export async function promptInstall() {
  const event = deferredPrompt;
  if (!event) return 'unavailable';
  deferredPrompt = null;
  event.prompt();
  const { outcome } = await event.userChoice;
  notify(outcome);
  return outcome;
}

/* --- Pull to refresh ----------------------------------------------------- */

const PULL_TRIGGER = 72;  /* px of indicator travel that reloads */
const PULL_MAX = 104;
const RESISTANCE = 0.5;   /* the indicator moves half as far as the finger */

export function initPullToRefresh() {
  if (!isStandalone()) return;
  if (!document.querySelector('.bottom-nav')) return;
  if (!window.matchMedia?.('(pointer: coarse)').matches) return;

  const indicator = el('div', { className: 'ptr', attrs: { 'aria-hidden': 'true' } });
  document.body.append(indicator);

  let startX = 0;
  let startY = 0;
  let tracking = false;
  let decided = false;
  let pull = 0;

  const paint = () => {
    indicator.style.setProperty('--ptr-pull', `${pull}px`);
    indicator.style.setProperty('--ptr-turn', `${(pull / PULL_TRIGGER) * 300}deg`);
    indicator.classList.toggle('is-ready', pull >= PULL_TRIGGER);
  };

  const settle = () => {
    tracking = false;
    pull = 0;
    indicator.classList.add('is-settling');
    indicator.classList.remove('is-pulling');
    paint();
  };

  window.addEventListener('touchstart', (event) => {
    tracking = window.scrollY <= 0
      && event.touches.length === 1
      && !document.querySelector('dialog[open]')
      && !indicator.classList.contains('is-refreshing');
    if (!tracking) return;
    decided = false;
    startX = event.touches[0].clientX;
    startY = event.touches[0].clientY;
    pull = 0;
    indicator.classList.remove('is-settling');
  }, { passive: true });

  window.addEventListener('touchmove', (event) => {
    if (!tracking) return;
    const dx = event.touches[0].clientX - startX;
    const dy = event.touches[0].clientY - startY;

    /* The first movement decides: sideways (a chip row) or upwards is not
     * a pull. */
    if (!decided) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      decided = true;
      if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) { tracking = false; return; }
      indicator.classList.add('is-pulling');
    }

    if (window.scrollY > 0) { settle(); return; }
    pull = Math.max(0, Math.min(dy * RESISTANCE, PULL_MAX));
    paint();
  }, { passive: true });

  const end = () => {
    if (!tracking) return;
    if (pull >= PULL_TRIGGER) {
      tracking = false;
      indicator.classList.add('is-refreshing', 'is-settling');
      pull = PULL_TRIGGER;
      paint();
      window.location.reload();
      return;
    }
    settle();
  };

  window.addEventListener('touchend', end, { passive: true });
  window.addEventListener('touchcancel', settle, { passive: true });
}
