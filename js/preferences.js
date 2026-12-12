/* ORBITA — device preferences
 *
 * Settings that belong to this device rather than the account, kept in
 * localStorage: the colour theme (light, dark or follow the system) and how
 * many new flashcards to introduce a day. js/head.js reads the theme key
 * before the first paint; the Profile page changes both.
 */

import { SRS } from './srs.js';

const THEME_KEY = 'orbita-theme';
const CANVAS = { light: '#f8f8f5', dark: '#151714' };
export const THEMES = ['system', 'light', 'dark'];

export function getThemePreference() {
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    return THEMES.includes(stored) ? stored : 'system';
  } catch {
    return 'system';
  }
}

export function setThemePreference(pref) {
  try {
    if (pref === 'system') window.localStorage.removeItem(THEME_KEY);
    else window.localStorage.setItem(THEME_KEY, pref);
  } catch {
    /* Private mode without storage: the choice lasts for this page only. */
  }
  const dark = pref === 'dark' || (pref === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  const theme = dark ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', theme);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', CANVAS[theme]);
}

/* --- New flashcards per day ----------------------------------------------- */

const NEW_CARDS_KEY = 'orbita-new-cards';
export const NEW_CARD_OPTIONS = [10, 20, 30, 50];

export function getDailyNewCards() {
  try {
    const stored = Number(window.localStorage.getItem(NEW_CARDS_KEY));
    return NEW_CARD_OPTIONS.includes(stored) ? stored : SRS.newPerDay;
  } catch {
    return SRS.newPerDay;
  }
}

export function setDailyNewCards(count) {
  try {
    if (count === SRS.newPerDay) window.localStorage.removeItem(NEW_CARDS_KEY);
    else window.localStorage.setItem(NEW_CARDS_KEY, String(count));
  } catch {
    /* Without storage the default applies. */
  }
}
