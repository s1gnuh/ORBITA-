/* ORBITA — entry point (index.html)
 *
 * A signed-in visitor goes straight to Home; everyone else sees the landing
 * page. The page stays invisible until that is decided, so a returning
 * student never glimpses it. Kept out of index.html so the
 * Content-Security-Policy can forbid inline scripts.
 */

import { getSession } from './auth.js';
import { ROUTES } from './config.js';
import { registerServiceWorker } from './pwa.js';

registerServiceWorker();

try {
  const session = await getSession();
  if (session) window.location.replace(ROUTES.home);
  else document.body.dataset.auth = 'ready';
} catch {
  document.body.dataset.auth = 'ready';
}
