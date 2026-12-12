/* ORBITA — authentication and role gating
 *
 * Supabase Auth owns sessions. This module answers two questions for every
 * page: is there a session, and what role does it have. The gate here is a
 * usability measure — the real enforcement is RLS, so a student who edits the
 * DOM still cannot read or write anything the policies forbid.
 */

import { supabase, describeError } from './supabase.js';
import { ROUTES } from './config.js';
import { qs, setMessage, setBusy } from './utils.js';

let cachedProfile = null;

export async function getSession() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session;
}

export async function getProfile({ force = false } = {}) {
  if (cachedProfile && !force) return cachedProfile;
  const session = await getSession();
  if (!session) return null;

  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, full_name, role, status, avatar_path')
    .eq('id', session.user.id)
    .single();

  if (error) throw error;
  cachedProfile = data;
  return data;
}

export function isAdmin(profile) {
  return profile?.role === 'admin';
}

/* Call at the top of every page that is not login or register.
 * Returns { session, profile }, or redirects and never resolves. */
export async function requireAuth({ role } = {}) {
  const session = await getSession();
  if (!session) {
    redirectToLogin();
    return new Promise(() => {});
  }

  const profile = await getProfile();

  if (!profile || profile.status === 'suspended') {
    await supabase.auth.signOut();
    window.location.replace(`${ROUTES.login}?reason=suspended`);
    return new Promise(() => {});
  }

  if (role && profile.role !== role) {
    window.location.replace(ROUTES.home);
    return new Promise(() => {});
  }

  document.body.dataset.auth = 'ready';
  return { session, profile };
}

/* Login and register pages: a signed-in visitor has no business here. */
export async function redirectIfSignedIn() {
  const session = await getSession();
  if (session) {
    window.location.replace(ROUTES.home);
    return new Promise(() => {});
  }
  document.body.dataset.auth = 'ready';
  return null;
}

function redirectToLogin() {
  const next = window.location.pathname + window.location.search;
  window.location.replace(`${ROUTES.login}?next=${encodeURIComponent(next)}`);
}

export async function signOut() {
  cachedProfile = null;
  await supabase.auth.signOut();
  window.location.replace(ROUTES.login);
}

/* --- Form wiring -------------------------------------------------------- */

export function initLoginForm() {
  const form = qs('#login-form');
  if (!form) return;
  const message = qs('#auth-message');
  const submit = qs('#login-submit', form);

  if (new URLSearchParams(window.location.search).get('reason') === 'suspended') {
    setMessage(message, 'This account has been suspended. Contact your administrator.');
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setMessage(message, '');

    const email = form.email.value.trim();
    const password = form.password.value;
    if (!email || !password) {
      setMessage(message, 'Enter your email and password.');
      return;
    }

    setBusy(submit, true, 'Signing in…');
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(submit, false);

    if (error) {
      setMessage(message, describeError(error));
      return;
    }

    const next = new URLSearchParams(window.location.search).get('next');
    window.location.replace(next && next.startsWith('/') ? next : ROUTES.home);
  });
}

export function initRegisterForm() {
  const form = qs('#register-form');
  if (!form) return;
  const message = qs('#auth-message');
  const submit = qs('#register-submit', form);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setMessage(message, '');

    const fullName = form.fullName.value.trim();
    const email = form.email.value.trim();
    const password = form.password.value;

    if (fullName.length < 2) {
      setMessage(message, 'Enter your name.');
      return;
    }
    if (password.length < 8) {
      setMessage(message, 'Use a password of at least 8 characters.');
      return;
    }

    setBusy(submit, true, 'Creating account…');
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName } },
    });
    setBusy(submit, false);

    if (error) {
      setMessage(message, describeError(error));
      return;
    }

    /* With email confirmation switched on, Supabase returns a user but no
     * session. Say so rather than bouncing to a page that will reject them. */
    if (!data.session) {
      form.reset();
      setMessage(
        message,
        'Account created. Check your email for the confirmation link, then sign in.',
        'success',
      );
      return;
    }

    window.location.replace(ROUTES.home);
  });
}
