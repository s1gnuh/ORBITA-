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
import { enhancePasswordFields, validateField, clearErrorsOnInput } from './ui.js';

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

/* --- Form wiring --------------------------------------------------------
 * Errors appear under the field they belong to (validateField) as soon as
 * the form is submitted, and clear while the student types. Server errors
 * go in the message at the top. Every submit button shows a spinner and is
 * disabled while the request runs, so nothing is sent twice.
 */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 8;

function checkEmail(input) {
  const value = input.value.trim();
  if (!value) return validateField(input, 'Enter your email address.');
  if (!EMAIL_PATTERN.test(value)) return validateField(input, 'That does not look like an email address.');
  return validateField(input, null);
}

function checkNewPassword(input) {
  if (input.value.length < MIN_PASSWORD) return validateField(input, `Use at least ${MIN_PASSWORD} characters.`);
  return validateField(input, null);
}

/* Focuses the first invalid field so keyboard and screen-reader users land
 * on the problem. */
function focusFirstInvalid(form) {
  form.querySelector('[aria-invalid="true"]')?.focus();
}

function prepare(form) {
  enhancePasswordFields(form);
  clearErrorsOnInput(form);
}

export function initLoginForm() {
  const form = qs('#login-form');
  if (!form) return;
  const message = qs('#auth-message');
  const submit = qs('#login-submit', form);
  prepare(form);

  const reason = new URLSearchParams(window.location.search).get('reason');
  if (reason === 'suspended') {
    setMessage(message, 'This account has been suspended. Contact your administrator.');
  } else if (reason === 'password-updated') {
    setMessage(message, 'Password updated. Sign in with your new password.', 'success');
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setMessage(message, '');

    const emailOk = checkEmail(form.email);
    const passwordOk = validateField(form.password, form.password.value ? null : 'Enter your password.');
    if (!emailOk || !passwordOk) {
      focusFirstInvalid(form);
      return;
    }

    setBusy(submit, true, 'Signing in…');
    const { error } = await supabase.auth.signInWithPassword({
      email: form.email.value.trim(),
      password: form.password.value,
    });

    if (error) {
      setBusy(submit, false);
      setMessage(message, error.message === 'Invalid login credentials' ? 'Email or password is incorrect.' : describeError(error));
      return;
    }

    const next = new URLSearchParams(window.location.search).get('next');
    window.location.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : ROUTES.home);
  });
}

export function initRegisterForm() {
  const form = qs('#register-form');
  if (!form) return;
  const message = qs('#auth-message');
  const submit = qs('#register-submit', form);
  prepare(form);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setMessage(message, '');

    const fullName = form.fullName.value.trim();
    const nameOk = validateField(form.fullName, fullName.length < 2 ? 'Enter your name.' : null);
    const emailOk = checkEmail(form.email);
    const passwordOk = checkNewPassword(form.password);
    if (!nameOk || !emailOk || !passwordOk) {
      focusFirstInvalid(form);
      return;
    }

    setBusy(submit, true, 'Creating account…');
    const { data, error } = await supabase.auth.signUp({
      email: form.email.value.trim(),
      password: form.password.value,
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

/* Forgot password: Supabase emails a one-time link back to the reset page.
 * The reply is the same whether or not the address has an account, so the
 * form cannot be used to discover who is registered. */
export function initForgotForm() {
  const form = qs('#forgot-form');
  if (!form) return;
  const message = qs('#auth-message');
  const submit = qs('#forgot-submit', form);
  prepare(form);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setMessage(message, '');
    if (!checkEmail(form.email)) {
      focusFirstInvalid(form);
      return;
    }

    setBusy(submit, true, 'Sending…');
    const { error } = await supabase.auth.resetPasswordForEmail(form.email.value.trim(), {
      redirectTo: new URL(ROUTES.resetPassword, window.location.origin).href,
    });
    setBusy(submit, false);

    if (error) {
      setMessage(message, describeError(error));
      return;
    }
    form.hidden = true;
    setMessage(
      message,
      'If that address has an ORBITA account, a link to choose a new password is on its way. It works once and expires within the hour.',
      'success',
    );
  });
}

/* Reset password: the link from the email signs the student in for this
 * one purpose (supabase-js reads it from the URL); they choose a new password
 * and sign in with it. */
export async function initResetForm() {
  const form = qs('#reset-form');
  if (!form) return;
  const message = qs('#auth-message');
  const submit = qs('#reset-submit', form);
  prepare(form);

  const session = await getSession();
  document.body.dataset.auth = 'ready';
  if (!session) {
    form.hidden = true;
    qs('#reset-expired').hidden = false;
    return;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setMessage(message, '');
    const passwordOk = checkNewPassword(form.password);
    const matchOk = validateField(form.confirm, form.confirm.value === form.password.value ? null : 'The two passwords do not match.');
    if (!passwordOk || !matchOk) {
      focusFirstInvalid(form);
      return;
    }

    setBusy(submit, true, 'Saving…');
    const { error } = await supabase.auth.updateUser({ password: form.password.value });
    if (error) {
      setBusy(submit, false);
      setMessage(message, describeError(error));
      return;
    }
    cachedProfile = null;
    await supabase.auth.signOut();
    window.location.replace(`${ROUTES.login}?reason=password-updated`);
  });
}
