/* ORBITA — profile page */

import { supabase, describeError } from './supabase.js';
import { requireAuth, getProfile, isAdmin, signOut } from './auth.js';
import { renderNav } from './navigation.js';
import { qs, setMessage, setBusy, initials } from './utils.js';

export async function initProfile() {
  const { profile } = await requireAuth();
  renderNav();

  qs('#profile-initials').textContent = initials(profile.full_name, profile.email);
  qs('#profile-name').textContent = profile.full_name || 'Add your name';
  qs('#profile-email').textContent = profile.email;
  qs('#profile-admin-link').hidden = !isAdmin(profile);

  const form = qs('#profile-form');
  const message = qs('#profile-message');
  form.elements.fullName.value = profile.full_name ?? '';
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setMessage(message, '');
    const fullName = form.elements.fullName.value.trim();
    if (fullName.length < 2) {
      setMessage(message, 'Enter your name.');
      return;
    }

    const submit = qs('#profile-save', form);
    setBusy(submit, true, 'Saving…');
    const { error } = await supabase.from('profiles').update({ full_name: fullName }).eq('id', profile.id);
    setBusy(submit, false);

    if (error) {
      setMessage(message, describeError(error));
      return;
    }
    await getProfile({ force: true });
    qs('#profile-name').textContent = fullName;
    qs('#profile-initials').textContent = initials(fullName, profile.email);
    setMessage(message, 'Saved.', 'success');
  });

  qs('#sign-out').addEventListener('click', () => signOut());
}
