/* ORBITA — entry point (index.html)
 *
 * A signed-in visitor goes straight to Home; everyone else sees the landing
 * page. The page stays invisible until that is decided, so a returning
 * student never glimpses it. Kept out of index.html so the
 * Content-Security-Policy can forbid inline scripts.
 *
 * A visitor with no saved session (supabase-js keeps it in localStorage under
 * sb-<project>-auth-token) is shown the landing page at once, without loading
 * the 60 KB client just to learn they are signed out.
 */

import { ROUTES } from './config.js';
import { registerServiceWorker } from './pwa.js';

registerServiceWorker();

function hasSavedSession() {
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key?.startsWith('sb-') && key.endsWith('-auth-token')) return true;
    }
    return false;
  } catch {
    return true; /* storage unreadable: let supabase-js decide */
  }
}

try {
  if (!hasSavedSession()) {
    document.body.dataset.auth = 'ready';
  } else {
    const { getSession } = await import('./auth.js');
    const session = await getSession();
    if (session) window.location.replace(ROUTES.home);
    else document.body.dataset.auth = 'ready';
  }
} catch {
  document.body.dataset.auth = 'ready';
}
