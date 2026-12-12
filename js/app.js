/* ORBITA — page bootstrap
 *
 * Every page loads this one module and declares which page it is with
 * body[data-page]. The matching initialiser runs after auth has resolved.
 */

import { supabase, describeError } from './supabase.js';
import { ROUTES } from './config.js';
import {
  requireAuth,
  redirectIfSignedIn,
  initLoginForm,
  initRegisterForm,
  getProfile,
  isAdmin,
  signOut,
} from './auth.js';
import { renderNav, initBackButton } from './navigation.js';
import {
  qs, el, clear, emptyState, setMessage, setBusy, initials, formatDate,
} from './utils.js';

/* --- Network status -----------------------------------------------------
 * Says plainly when the device is offline, instead of letting every query
 * fail with an unexplained error.
 */
function initNetworkBanner() {
  const banner = el('div', {
    className: 'net-banner',
    text: 'You are offline. Changes cannot be saved right now.',
    attrs: { role: 'status', hidden: true },
  });
  document.body.prepend(banner);

  const sync = () => { banner.hidden = navigator.onLine; };
  window.addEventListener('online', sync);
  window.addEventListener('offline', sync);
  sync();
}

/* --- Student pages ------------------------------------------------------ */

async function initDashboard() {
  const { profile } = await requireAuth();
  renderNav();

  const greeting = qs('#greeting');
  if (greeting) {
    const name = profile.full_name?.split(' ')[0] || 'there';
    greeting.textContent = `Hello, ${name}`;
  }

  const adminEntry = qs('#admin-entry');
  if (adminEntry) adminEntry.hidden = !isAdmin(profile);

  const list = qs('#current-courses');
  if (!list) return;

  try {
    const { data, error } = await supabase
      .from('course_enrollments')
      .select('course_id, enrolled_at, courses(id, title, description)')
      .order('enrolled_at', { ascending: false });
    if (error) throw error;

    clear(list);
    if (!data.length) {
      emptyState(list, {
        title: 'Nothing in your orbit yet',
        text: 'Browse the course catalogue and enrol in the level that fits you.',
        action: { label: 'Explore courses', href: ROUTES.explore },
      });
      return;
    }

    for (const row of data) {
      if (!row.courses) continue;
      list.append(
        el('a', {
          className: 'card card--interactive',
          attrs: { href: `${ROUTES.course}?id=${row.courses.id}` },
          children: [
            el('h3', { className: 'card__title', text: row.courses.title }),
            el('p', {
              className: 'card__meta',
              text: `Enrolled ${formatDate(row.enrolled_at)}`,
            }),
          ],
        }),
      );
    }
  } catch (error) {
    clear(list);
    list.append(el('p', { className: 'alert alert--error', text: describeError(error) }));
  }
}

async function initExplore() {
  await requireAuth();
  renderNav();

  const list = qs('#course-catalogue');
  if (!list) return;

  try {
    const { data, error } = await supabase
      .from('courses')
      .select('id, title, description, estimated_minutes, levels(code, name)')
      .eq('is_published', true)
      .order('sort_order');
    if (error) throw error;

    clear(list);
    if (!data.length) {
      emptyState(list, {
        title: 'No courses published yet',
        text: 'Courses appear here as soon as an administrator publishes them.',
      });
      return;
    }

    for (const course of data) {
      list.append(
        el('a', {
          className: 'card card--interactive',
          attrs: { href: `${ROUTES.course}?id=${course.id}` },
          children: [
            course.levels
              ? el('span', {
                  className: 'level-chip',
                  text: course.levels.code,
                  attrs: { 'data-level': course.levels.code },
                })
              : null,
            el('h3', { className: 'card__title', text: course.title }),
            course.description
              ? el('p', { className: 'text-muted text-sm', text: course.description })
              : null,
          ],
        }),
      );
    }
  } catch (error) {
    clear(list);
    list.append(el('p', { className: 'alert alert--error', text: describeError(error) }));
  }
}

async function initMyLearning() {
  await requireAuth();
  renderNav();

  const list = qs('#my-courses');
  if (!list) return;

  try {
    const { data, error } = await supabase
      .from('course_enrollments')
      .select('enrolled_at, completed_at, courses(id, title, levels(code))')
      .order('enrolled_at', { ascending: false });
    if (error) throw error;

    clear(list);
    if (!data.length) {
      emptyState(list, {
        title: 'You have not enrolled yet',
        text: 'Everything you enrol in will be collected here.',
        action: { label: 'Explore courses', href: ROUTES.explore },
      });
      return;
    }

    for (const row of data) {
      if (!row.courses) continue;
      list.append(
        el('a', {
          className: 'row row--interactive',
          attrs: { href: `${ROUTES.course}?id=${row.courses.id}` },
          children: [
            el('div', {
              className: 'row__body',
              children: [
                el('p', { className: 'row__title', text: row.courses.title }),
                el('p', {
                  className: 'row__sub',
                  text: row.completed_at ? 'Completed' : 'In progress',
                }),
              ],
            }),
          ],
        }),
      );
    }
  } catch (error) {
    clear(list);
    list.append(el('p', { className: 'alert alert--error', text: describeError(error) }));
  }
}

async function initProfile() {
  const { profile } = await requireAuth();
  renderNav();

  qs('#profile-initials').textContent = initials(profile.full_name, profile.email);
  qs('#profile-name').textContent = profile.full_name || 'Add your name';
  qs('#profile-email').textContent = profile.email;

  const adminLink = qs('#profile-admin-link');
  if (adminLink) adminLink.hidden = !isAdmin(profile);

  const form = qs('#profile-form');
  const message = qs('#profile-message');
  if (form) {
    form.fullName.value = profile.full_name ?? '';
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      setMessage(message, '');
      const fullName = form.fullName.value.trim();
      if (fullName.length < 2) {
        setMessage(message, 'Enter your name.');
        return;
      }

      const submit = qs('#profile-save', form);
      setBusy(submit, true, 'Saving…');
      const { error } = await supabase
        .from('profiles')
        .update({ full_name: fullName })
        .eq('id', profile.id);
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
  }

  qs('#sign-out')?.addEventListener('click', () => signOut());
}

/* --- Administration ----------------------------------------------------- */

async function initAdmin() {
  const { profile } = await requireAuth({ role: 'admin' });
  renderNav({ variant: 'admin' });

  await Promise.all([loadAdminCounts(), loadAdminStudents(profile)]);
}

async function loadAdminCounts() {
  const targets = {
    students: qs('#count-students'),
    courses: qs('#count-courses'),
    lessons: qs('#count-lessons'),
  };

  const queries = [
    ['students', supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'student')],
    ['courses', supabase.from('courses').select('id', { count: 'exact', head: true })],
    ['lessons', supabase.from('lessons').select('id', { count: 'exact', head: true })],
  ];

  for (const [key, query] of queries) {
    const { count, error } = await query;
    if (targets[key]) targets[key].textContent = error ? '—' : String(count ?? 0);
  }
}

async function loadAdminStudents(currentProfile) {
  const list = qs('#student-list');
  const message = qs('#admin-message');
  if (!list) return;

  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, full_name, role, status, created_at')
    .order('created_at', { ascending: false });

  clear(list);

  if (error) {
    list.append(el('p', { className: 'alert alert--error', text: describeError(error) }));
    return;
  }

  if (!data.length) {
    emptyState(list, { title: 'No accounts yet', text: 'Accounts appear here after people register.' });
    return;
  }

  for (const student of data) {
    const isSelf = student.id === currentProfile.id;
    const suspended = student.status === 'suspended';

    const statusButton = el('button', {
      className: `btn btn--sm ${suspended ? 'btn--secondary' : 'btn--danger'}`,
      text: suspended ? 'Activate' : 'Suspend',
      attrs: { type: 'button', ...(isSelf ? { disabled: true } : {}) },
    });

    statusButton.addEventListener('click', async () => {
      setBusy(statusButton, true, '…');
      const { error: updateError } = await supabase
        .from('profiles')
        .update({ status: suspended ? 'active' : 'suspended' })
        .eq('id', student.id);
      setBusy(statusButton, false);

      if (updateError) {
        setMessage(message, describeError(updateError));
        return;
      }
      setMessage(message, '');
      await loadAdminStudents(currentProfile);
    });

    list.append(
      el('div', {
        className: 'row',
        children: [
          el('div', {
            className: 'row__body',
            children: [
              el('p', { className: 'row__title', text: student.full_name || student.email }),
              el('p', {
                className: 'row__sub',
                text: `${student.email} · joined ${formatDate(student.created_at)}`,
              }),
            ],
          }),
          el('span', {
            className: `badge${suspended ? ' badge--danger' : ''}`,
            text: student.role === 'admin' ? 'Admin' : suspended ? 'Suspended' : 'Student',
          }),
          statusButton,
        ],
      }),
    );
  }
}

/* --- Router ------------------------------------------------------------- */

const PAGES = {
  login: async () => { await redirectIfSignedIn(); initLoginForm(); },
  register: async () => { await redirectIfSignedIn(); initRegisterForm(); },
  home: initDashboard,
  explore: initExplore,
  'my-learning': initMyLearning,
  profile: initProfile,
  'admin-overview': initAdmin,
};

async function boot() {
  initNetworkBanner();
  initBackButton();

  const page = document.body.dataset.page;
  const init = PAGES[page];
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
