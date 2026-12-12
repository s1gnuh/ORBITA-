/* ORBITA — Supabase client
 *
 * One client for the whole app. supabase-js is vendored as a single bundled
 * ES module (see tools/README.md), so it is served from our own origin, cached
 * by the service worker with the rest of the shell, and allowed by a CSP of
 * script-src 'self'. The version is in the file name because /assets/ is
 * cached as immutable.
 */

import { createClient } from '../assets/vendor/supabase-js-2.120.0.js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, BUCKETS } from './config.js';
import { setMessage } from './utils.js';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

/* Postgres error codes surface as jargon. Translate the handful a student or
 * admin can actually trigger, and pass anything else through. */
const MESSAGES = {
  '23505': 'That record already exists.',
  '23503': 'That item is still referenced by something else.',
  '42501': 'You do not have permission to do that.',
  'PGRST116': 'That record could not be found.',
};

export function describeError(error) {
  if (!error) return '';
  if (error.code && MESSAGES[error.code]) return MESSAGES[error.code];
  if (error.message === 'Failed to fetch') {
    return 'Cannot reach the server. Check your connection and try again.';
  }
  return error.message || 'Something went wrong. Please try again.';
}

/* Covers sit in a public bucket, so this is a plain URL with no expiry.
 * Lesson media is private and goes through createSignedUrl instead. */
export function coverUrl(path) {
  if (!path) return '';
  return supabase.storage.from(BUCKETS.covers).getPublicUrl(path).data.publicUrl;
}

/* Opens the window synchronously so the popup blocker treats it as a user
 * action, then points it at a short-lived signed URL once that arrives. Used
 * for private lesson files (PDFs) on both the student and admin side. */
export async function openSigned(bucket, path, message) {
  const win = window.open('about:blank', '_blank');
  if (win) win.opener = null;
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 600);
  if (error) {
    win?.close();
    setMessage(message, describeError(error));
    return;
  }
  if (win) win.location.href = data.signedUrl;
  else window.location.assign(data.signedUrl);
}

