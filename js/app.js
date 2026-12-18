/* ORBITA — page bootstrap
 *
 * Every page loads this one module and declares which page it is with
 * body[data-page]. The matching initialiser runs after auth has resolved; each
 * lives in the module for its area.
 */

import { describeError } from './supabase.js';
import { redirectIfSignedIn, initLoginForm, initRegisterForm, initForgotForm, initResetForm } from './auth.js';
import { initBackButton } from './navigation.js';
import { initMyLearning } from './progress.js';
import { initDashboard } from './home.js';
import { initExplore, initCourse } from './courses.js';
import { initLesson } from './lessons.js';
import { initVocabulary } from './vocabulary.js';
import { initExercise } from './exercises.js';
import { initProfile } from './profile.js';
import { initAdmin } from './admin.js';
import { registerServiceWorker } from './pwa.js';
import { initPullToRefresh } from './native.js';
import { qs, el } from './utils.js';

/* --- Network status -----------------------------------------------------
 * Says plainly when the device is offline, instead of letting every query
 * fail with an unexplained error.
 */
function initNetworkBanner() {
  const banner = el('div', {
    className: 'net-banner',
    text: 'Bạn đang ngoại tuyến. Bộ thẻ ghi nhớ đã lưu vẫn học được; các phần khác cần có mạng.',
    attrs: { role: 'status', hidden: true },
  });
  document.body.prepend(banner);

  const sync = () => { banner.hidden = navigator.onLine; };
  window.addEventListener('online', sync);
  window.addEventListener('offline', sync);
  sync();
}

/* --- Scroll state -------------------------------------------------------
 * body[data-scrolled] lets the header show its hairline and compact title
 * only once content has moved under it.
 */
function initScrollState() {
  const sync = () => document.body.toggleAttribute('data-scrolled', window.scrollY > 12);
  window.addEventListener('scroll', sync, { passive: true });
  sync();
}

/* --- Router ------------------------------------------------------------- */

const PAGES = {
  login: async () => { await redirectIfSignedIn(); initLoginForm(); },
  register: async () => { await redirectIfSignedIn(); initRegisterForm(); },
  'forgot-password': async () => { await redirectIfSignedIn(); initForgotForm(); },
  'reset-password': initResetForm,
  home: initDashboard,
  explore: initExplore,
  'my-learning': initMyLearning,
  profile: initProfile,
  course: initCourse,
  lesson: initLesson,
  vocabulary: initVocabulary,
  exercise: initExercise,
  admin: initAdmin,
};

async function boot() {
  initNetworkBanner();
  initScrollState();
  initBackButton();
  initPullToRefresh();
  registerServiceWorker();

  const init = PAGES[document.body.dataset.page];
  if (!init) {
    document.body.dataset.auth = 'ready';
    return;
  }

  try {
    await init();
  } catch (error) {
    document.body.dataset.auth = 'ready';
    const host = qs('.app-main') ?? document.body;
    host.prepend(el('p', { className: 'alert alert--error', text: describeError(error) }));
  }
}

boot();
