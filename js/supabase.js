/* ORBITA — Supabase client
 *
 * One client for the whole app. supabase-js is loaded as an ES module from a
 * pinned CDN build; Phase 5 vendors it into assets/ so the service worker can
 * cache it with the rest of the app shell.
 */

import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, BUCKETS } from './config.js';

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

/* Throwing keeps call sites from quietly rendering an empty list when a query
 * actually failed. */
export function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}
