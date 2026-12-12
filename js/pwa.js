/* ORBITA — service worker registration and update prompt
 *
 * A new version waits until the student agrees to reload, so an exercise in
 * progress is never swapped out from under them.
 */

import { el } from './utils.js';

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  /* Local development without HTTPS on another host cannot register; that
   * is fine, the app works without it. */
  if (!window.isSecureContext) return;

  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('/service-worker.js', { scope: '/' });

      if (registration.waiting && navigator.serviceWorker.controller) {
        offerUpdate(registration.waiting);
      }

      registration.addEventListener('updatefound', () => {
        const incoming = registration.installing;
        if (!incoming) return;
        incoming.addEventListener('statechange', () => {
          if (incoming.state === 'installed' && navigator.serviceWorker.controller) {
            offerUpdate(incoming);
          }
        });
      });
    } catch (error) {
      console.warn('Service worker registration failed', error);
    }
  });

  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  });
}

function offerUpdate(worker) {
  if (document.querySelector('.update-banner')) return;

  const reload = el('button', { className: 'btn btn--primary btn--sm', text: 'Reload', attrs: { type: 'button' } });
  const later = el('button', { className: 'btn btn--quiet btn--sm', text: 'Later', attrs: { type: 'button' } });
  const banner = el('div', {
    className: 'update-banner',
    attrs: { role: 'status' },
    children: [el('p', { className: 'update-banner__text', text: 'A new version of ORBITA is ready.' }), later, reload],
  });

  reload.addEventListener('click', () => {
    reload.disabled = true;
    worker.postMessage({ type: 'SKIP_WAITING' });
  });
  later.addEventListener('click', () => banner.remove());

  document.body.append(banner);
}
