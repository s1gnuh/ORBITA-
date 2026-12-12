/* ORBITA — entry point (index.html)
 *
 * Sends a visitor to Home when signed in, otherwise to sign in. Kept out of
 * index.html so the Content-Security-Policy can forbid inline scripts.
 */

import { getSession } from './auth.js';
import { ROUTES } from './config.js';
import { registerServiceWorker } from './pwa.js';

registerServiceWorker();

try {
  const session = await getSession();
  window.location.replace(session ? ROUTES.home : ROUTES.login);
} catch {
  window.location.replace(ROUTES.login);
}
