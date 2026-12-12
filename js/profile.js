/* ORBITA — profile page: details, device preferences, sign out */

import { supabase, describeError } from './supabase.js';
import { requireAuth, getProfile, isAdmin, signOut } from './auth.js';
import { renderNav } from './navigation.js';
import { qs, qsa, el, setMessage, setBusy, initials } from './utils.js';
import { toast, validateField, clearErrorsOnInput, confirmDialog } from './ui.js';
import { installOption, onInstallChange, promptInstall } from './native.js';
import { loadStats, orbitFor, orbitAvatar, setDailyGoal, GOAL_OPTIONS } from './gamify.js';
import {
  getThemePreference, setThemePreference, getDailyNewCards, setDailyNewCards, NEW_CARD_OPTIONS,
} from './preferences.js';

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
  form.elements.email.value = profile.email ?? '';
  clearErrorsOnInput(form);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setMessage(message, '');
    const input = form.elements.fullName;
    const fullName = input.value.trim();
    if (!validateField(input, fullName.length < 2 ? 'Enter your name.' : null)) {
      input.focus();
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
    toast('Changes saved', { tone: 'success' });
  });

  /* Theme applies the moment it is chosen; there is nothing to save. */
  const current = getThemePreference();
  for (const radio of qsa('input[name="theme"]')) {
    radio.checked = radio.value === current;
    radio.addEventListener('change', () => {
      if (radio.checked) setThemePreference(radio.value);
    });
  }

  const newCards = qs('#new-cards');
  const chosen = getDailyNewCards();
  for (const count of NEW_CARD_OPTIONS) {
    newCards.append(el('option', { text: `${count} cards`, attrs: { value: count, selected: count === chosen } }));
  }
  newCards.addEventListener('change', () => {
    setDailyNewCards(Number(newCards.value));
    toast(`Up to ${newCards.value} new cards a day`, { tone: 'success' });
  });

  initInstall();
  initProgress(profile);

  qs('#sign-out').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Sign out of ORBITA?',
      body: 'Your progress is saved to your account. Sign in again any time.',
      confirmLabel: 'Sign out',
    });
    if (ok) signOut();
  });
}

/* "Get the app" appears only when there is something to do: a browser that
 * can install ORBITA gets a button, an iPhone or iPad gets the two steps, and
 * an installed copy shows nothing. */
function initInstall() {
  const section = qs('#install');
  const button = qs('#install-button');
  const steps = qs('#install-steps');

  const sync = () => {
    const option = installOption();
    section.hidden = !option;
    button.hidden = option !== 'prompt';
    steps.hidden = option !== 'ios';
  };

  button.addEventListener('click', async () => {
    const outcome = await promptInstall();
    if (outcome === 'accepted') toast('ORBITA is being added to your home screen', { tone: 'success' });
    sync();
  });

  onInstallChange(sync);
  sync();
}

/* Orbit level around the avatar and the daily goal, when XP is available
 * (migration 003). The goal is saved to the account, so it follows the
 * student to every device. */
async function initProgress(profile) {
  const stats = await loadStats(profile.id);
  if (!stats) return;

  const orbit = orbitFor(stats.total_xp);
  const avatar = qs('#profile-avatar');
  avatar.replaceChildren(orbitAvatar(initials(profile.full_name, profile.email), orbit));
  const xp = qs('#profile-xp');
  xp.textContent = `${stats.total_xp} XP · ${stats.streak}-day streak`;
  xp.hidden = false;

  const host = qs('#goal-options');
  let current = Number(stats.daily_goal) || 20;
  for (const option of GOAL_OPTIONS) {
    const radio = el('input', { attrs: { type: 'radio', name: 'goal', value: option.xp, checked: option.xp === current } });
    radio.addEventListener('change', async () => {
      if (!radio.checked) return;
      const previous = current;
      current = option.xp;
      try {
        await setDailyGoal(profile.id, option.xp);
        toast(`Daily goal: ${option.xp} XP`, { tone: 'success' });
      } catch {
        current = previous;
        for (const other of qsa('input[name="goal"]')) other.checked = Number(other.value) === previous;
        toast('Your goal could not be saved. Try again.', { tone: 'error' });
      }
    });
    host.append(el('label', {
      className: 'segmented__option',
      children: [radio, el('span', { className: 'segmented__stack', children: [el('span', { text: option.label }), el('small', { text: `${option.xp} XP` })] })],
    }));
  }
  qs('#goal-field').hidden = false;
}
