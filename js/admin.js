/* ORBITA — administration
 *
 * One page, several views, switched by the URL hash so refresh and the back
 * button behave. Every write here is checked again by RLS: this interface is
 * convenience, the policies are the enforcement.
 *
 *   #overview          counts and recent learning activity
 *   #courses           every course, drafts included
 *   #course/new        create a course
 *   #course/<id>       course details, cover, modules and their lessons
 *   #lesson/<id>       lesson content and its uploaded files
 *   #levels            the seven CEFR levels
 *   #students          accounts, suspension
 */

import { supabase, describeError, coverUrl } from './supabase.js';
import { BUCKETS, STORAGE_PATH, UPLOAD_LIMITS, CEFR_LEVELS } from './config.js';
import { requireAuth } from './auth.js';
import { renderNav, setActiveNav } from './navigation.js';
import {
  qs, el, clear, emptyState, setMessage, setBusy, formatDate, formatDuration,
  formatBytes, validateFile, skeletonList,
} from './utils.js';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

const VIEWS = [
  { pattern: /^#overview$/, nav: 'admin-overview', render: viewOverview },
  { pattern: /^#courses$/, nav: 'admin-courses', render: viewCourses },
  { pattern: new RegExp(`^#course/(new|${UUID})$`), nav: 'admin-courses', render: viewCourse },
  { pattern: new RegExp(`^#lesson/(${UUID})$`), nav: 'admin-courses', render: viewLesson },
  { pattern: /^#levels$/, nav: 'admin-levels', render: viewLevels },
  { pattern: /^#students$/, nav: 'admin-students', render: viewStudents },
];

let me = null;
let renderId = 0;

export async function initAdmin() {
  ({ profile: me } = await requireAuth({ role: 'admin' }));
  renderNav({ variant: 'admin' });
  window.addEventListener('hashchange', () => route());
  await route();
}

/* --- Routing ------------------------------------------------------------
 * A navigation clears the view and scrolls to the top. A refresh after an
 * edit keeps the scroll position, so reordering lesson 9 does not throw the
 * admin back to the top of the page.
 */

async function route({ refresh = false } = {}) {
  const hash = window.location.hash || '#overview';
  let view = null;
  let match = null;
  for (const candidate of VIEWS) {
    match = hash.match(candidate.pattern);
    if (match) {
      view = candidate;
      break;
    }
  }

  if (!view) {
    window.location.replace('#overview');
    return;
  }

  setActiveNav(view.nav);
  const id = ++renderId;
  const host = qs('#admin-view');
  const ctx = { host, stale: () => id !== renderId };

  if (!refresh) {
    clear(host);
    host.append(el('div', { className: 'stack', children: skeletonList(2) }));
    window.scrollTo(0, 0);
  }

  try {
    await view.render(ctx, ...match.slice(1));
  } catch (error) {
    if (ctx.stale()) return;
    clear(host);
    host.append(el('p', { className: 'alert alert--error', text: describeError(error) }));
  }
}

const refresh = () => route({ refresh: true });

/* Replaces the view only if no newer navigation has started meanwhile. */
function paint(ctx, ...nodes) {
  if (ctx.stale()) return;
  clear(ctx.host);
  ctx.host.append(...nodes.filter(Boolean));
}

function setTitle(text) {
  qs('#admin-title').textContent = text;
  document.title = `${text} · ORBITA Admin`;
}

/* --- Small builders ----------------------------------------------------- */

let fieldCount = 0;

function formMessage() {
  return el('p', { className: 'alert', attrs: { hidden: true, role: 'status' } });
}

function intro(eyebrow, heading, lead) {
  return el('div', {
    className: 'page-intro',
    children: [
      el('span', { className: 'page-intro__eyebrow', text: eyebrow }),
      el('h1', { className: 'page-intro__title', text: heading }),
      lead ? el('p', { className: 'page-intro__lead', text: lead }) : null,
    ],
  });
}

function sectionHead(text, action) {
  return el('div', {
    className: 'section__head',
    children: [el('h2', { className: 'section__title', text }), action ?? null],
  });
}

function backLink(href, label) {
  return el('a', { className: 'back-link', attrs: { href }, text: `← ${label}` });
}

function field(label, control, hint) {
  if (!control.id) control.id = `field-${++fieldCount}`;
  return el('div', {
    className: 'field',
    children: [
      el('label', { className: 'field__label', text: label, attrs: { for: control.id } }),
      control,
      hint ? el('p', { className: 'field__hint', text: hint }) : null,
    ],
  });
}

function textInput(name, value, attrs = {}) {
  const input = el('input', { className: 'input', attrs: { name, type: 'text', ...attrs } });
  input.value = value ?? '';
  return input;
}

function textArea(name, value, rows = 4) {
  const area = el('textarea', { className: 'textarea', attrs: { name, rows } });
  area.value = value ?? '';
  return area;
}

function selectInput(name, options, value) {
  const select = el('select', { className: 'select', attrs: { name } });
  for (const option of options) {
    select.append(el('option', { text: option.label, attrs: { value: option.value } }));
  }
  select.value = value ?? '';
  return select;
}

function checkbox(label, checked) {
  const input = el('input', { attrs: { type: 'checkbox' } });
  input.checked = Boolean(checked);
  const node = el('label', { className: 'checkbox', children: [input, el('span', { text: label })] });
  return { node, input };
}

function button(text, variant = 'secondary', attrs = {}) {
  return el('button', { className: `btn btn--${variant}`, text, attrs: { type: 'button', ...attrs } });
}

function iconButton(symbol, label, disabled) {
  return el('button', {
    className: 'icon-btn',
    text: symbol,
    attrs: { type: 'button', 'aria-label': label, title: label, disabled },
  });
}

function levelChip(code) {
  return el('span', { className: 'level-chip', text: code, attrs: { 'data-level': code } });
}

function stat(value, label, sub) {
  return el('div', {
    className: 'stat',
    children: [
      el('p', { className: 'stat__value', text: value }),
      el('p', { className: 'stat__label', text: label }),
      sub ? el('p', { className: 'stat__sub', text: sub }) : null,
    ],
  });
}

/* A one-field form for adding a module or a lesson by title. */
function inlineCreate(placeholder, label, onCreate) {
  const message = formMessage();
  const input = textInput('title', '', { placeholder, maxlength: 160, 'aria-label': placeholder });
  const submit = button(label, 'secondary', { type: 'submit' });
  const form = el('form', {
    className: 'stack stack--tight',
    attrs: { novalidate: true },
    children: [message, el('div', { className: 'inline-form', children: [input, submit] })],
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const title = input.value.trim();
    if (!title) {
      setMessage(message, 'Enter a title first.');
      return;
    }
    setBusy(submit, true, 'Adding…');
    try {
      await onCreate(title);
    } catch (error) {
      setBusy(submit, false);
      setMessage(message, describeError(error));
    }
  });
  return form;
}

function dangerZone(label, explanation, action) {
  const message = formMessage();
  const trigger = button(label, 'danger');
  trigger.addEventListener('click', async () => {
    if (!window.confirm(`${label}?\n\n${explanation}`)) return;
    setBusy(trigger, true, 'Deleting…');
    try {
      await action();
    } catch (error) {
      setBusy(trigger, false);
      setMessage(message, describeError(error));
    }
  });
  return el('section', {
    className: 'danger-zone stack',
    children: [
      el('h2', { className: 'section__title', text: 'Danger zone' }),
      el('p', { className: 'text-muted text-sm', text: explanation }),
      message,
      el('div', { className: 'form-actions', children: [trigger] }),
    ],
  });
}

/* --- Ordering -----------------------------------------------------------
 * Rows are created with sort_order = list length, but two admins or an old
 * default can still leave ties. Rewriting the whole list as 0..n-1 on every
 * move keeps the order total without a separate repair step.
 */

function moved(items, index, delta) {
  const next = [...items];
  const [item] = next.splice(index, 1);
  next.splice(index + delta, 0, item);
  return next;
}

async function persistOrder(table, items) {
  const writes = items
    .map((item, index) => ({ item, index }))
    .filter(({ item, index }) => item.sort_order !== index)
    .map(({ item, index }) => supabase.from(table).update({ sort_order: index }).eq('id', item.id));
  const results = await Promise.all(writes);
  const failed = results.find((result) => result.error);
  if (failed) throw failed.error;
}

async function reorder(table, items, index, delta, message) {
  const target = index + delta;
  if (target < 0 || target >= items.length) return;
  try {
    await persistOrder(table, moved(items, index, delta));
    await refresh();
  } catch (error) {
    setMessage(message, describeError(error));
  }
}

/* --- Storage ------------------------------------------------------------
 * Deleting a row cascades through the database but not through Storage, so
 * file paths are collected first and removed after the row is gone. Row
 * first: a failed file removal leaves an invisible orphan, whereas the reverse
 * order could leave a lesson pointing at a file that no longer exists.
 */

/* Browsers report some audio under legacy names that the bucket would refuse. */
const MIME_ALIASES = {
  'audio/mp3': 'audio/mpeg',
  'audio/x-m4a': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
};

function normalizedMime(file) {
  return MIME_ALIASES[file.type] ?? file.type;
}

function kindFromMime(mime) {
  if (UPLOAD_LIMITS.image.mime.includes(mime)) return 'image';
  if (UPLOAD_LIMITS.pdf.mime.includes(mime)) return 'pdf';
  if (UPLOAD_LIMITS.audio.mime.includes(mime)) return 'audio';
  return null;
}

/* Storage keys must be predictable ASCII. The original name is kept in the
 * file_name column for display. */
function storageName(name) {
  const dot = name.lastIndexOf('.');
  const base = (dot > 0 ? name.slice(0, dot) : name)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'file';
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) : '';
  return `${crypto.randomUUID()}-${base}${ext ? `.${ext}` : ''}`;
}

async function removeFiles(bucket, paths) {
  const list = paths.filter(Boolean);
  if (!list.length) return;
  const { error } = await supabase.storage.from(bucket).remove(list);
  if (error) console.warn('ORBITA: storage cleanup failed', error);
}

async function idsWhere(table, column, values) {
  if (!values.length) return [];
  const { data, error } = await supabase.from(table).select('id').in(column, values);
  if (error) throw error;
  return data.map((row) => row.id);
}

async function attachmentPaths(lessonIds) {
  if (!lessonIds.length) return [];
  const { data, error } = await supabase
    .from('lesson_attachments')
    .select('storage_path')
    .in('lesson_id', lessonIds);
  if (error) throw error;
  return data.map((row) => row.storage_path);
}

/* Opens the window synchronously so the popup blocker treats it as a user
 * action, then points it at the signed URL once that arrives. */
async function openSigned(path, message) {
  const win = window.open('about:blank', '_blank');
  if (win) win.opener = null;
  const { data, error } = await supabase.storage.from(BUCKETS.media).createSignedUrl(path, 600);
  if (error) {
    win?.close();
    setMessage(message, describeError(error));
    return;
  }
  if (win) win.location.href = data.signedUrl;
  else window.location.assign(data.signedUrl);
}

/* --- Overview ----------------------------------------------------------- */

async function viewOverview(ctx) {
  setTitle('Overview');

  const count = (table, filter = (query) => query) =>
    filter(supabase.from(table).select('id', { count: 'exact', head: true }));

  const [students, courses, published, lessons, activity] = await Promise.all([
    count('profiles', (query) => query.eq('role', 'student')),
    count('courses'),
    count('courses', (query) => query.eq('is_published', true)),
    count('lessons'),
    supabase
      .from('lesson_progress')
      .select('status, last_viewed_at, profiles(full_name, email), lessons(title)')
      .order('last_viewed_at', { ascending: false })
      .limit(8),
  ]);

  for (const result of [students, courses, published, lessons, activity]) {
    if (result.error) throw result.error;
  }

  const feed = el('div', { className: 'stack stack--tight' });
  if (!activity.data.length) {
    emptyState(feed, {
      title: 'No learning activity yet',
      text: 'Lessons students open and complete will appear here.',
    });
  } else {
    for (const row of activity.data) {
      const who = row.profiles?.full_name || row.profiles?.email || 'A student';
      feed.append(
        el('div', {
          className: 'row',
          children: [
            el('div', {
              className: 'row__body',
              children: [
                el('p', { className: 'row__title', text: row.lessons?.title ?? 'Lesson' }),
                el('p', { className: 'row__sub', text: `${who} · ${formatDate(row.last_viewed_at)}` }),
              ],
            }),
            el('span', {
              className: `badge${row.status === 'completed' ? ' badge--success' : ''}`,
              text: row.status === 'completed' ? 'Completed' : 'Viewed',
            }),
          ],
        }),
      );
    }
  }

  paint(
    ctx,
    intro('Overview', 'Content and accounts'),
    el('div', {
      className: 'stat-row section',
      children: [
        stat(String(students.count ?? 0), 'Students'),
        stat(String(courses.count ?? 0), 'Courses', `${published.count ?? 0} published`),
        stat(String(lessons.count ?? 0), 'Lessons'),
      ],
    }),
    el('section', { className: 'section', children: [sectionHead('Recent activity'), feed] }),
  );
}

/* --- Courses list ------------------------------------------------------- */

async function viewCourses(ctx) {
  setTitle('Courses');

  const { data, error } = await supabase
    .from('courses')
    .select('id, title, is_published, estimated_minutes, levels(code, sort_order), course_modules(count)');
  if (error) throw error;

  data.sort(
    (a, b) =>
      (a.levels?.sort_order ?? 99) - (b.levels?.sort_order ?? 99) || a.title.localeCompare(b.title),
  );

  const list = el('div', { className: 'stack' });
  if (!data.length) {
    emptyState(list, {
      title: 'No courses yet',
      text: 'Create the first course, then add modules and lessons to it.',
      action: { label: 'New course', href: '#course/new' },
    });
  } else {
    for (const course of data) {
      const modules = course.course_modules?.[0]?.count ?? 0;
      const meta = [`${modules} module${modules === 1 ? '' : 's'}`, formatDuration(course.estimated_minutes)]
        .filter(Boolean)
        .join(' · ');
      list.append(
        el('a', {
          className: 'row row--interactive',
          attrs: { href: `#course/${course.id}` },
          children: [
            course.levels ? levelChip(course.levels.code) : null,
            el('div', {
              className: 'row__body',
              children: [
                el('p', { className: 'row__title', text: course.title }),
                el('p', { className: 'row__sub', text: meta }),
              ],
            }),
            el('span', {
              className: `badge${course.is_published ? ' badge--success' : ''}`,
              text: course.is_published ? 'Published' : 'Draft',
            }),
          ],
        }),
      );
    }
  }

  paint(
    ctx,
    el('div', {
      className: 'toolbar',
      children: [
        intro('Content', 'Courses', 'Drafts are visible only here. Publish a course to list it in the student catalogue.'),
        el('a', { className: 'btn btn--primary', text: 'New course', attrs: { href: '#course/new' } }),
      ],
    }),
    list,
  );
}

/* --- Course editor ------------------------------------------------------ */

async function viewCourse(ctx, id) {
  const isNew = id === 'new';

  const [levelsResult, courseResult] = await Promise.all([
    supabase.from('levels').select('id, code, name').order('sort_order'),
    isNew
      ? Promise.resolve({ data: null, error: null })
      : supabase
          .from('courses')
          .select('id, title, description, objectives, cover_path, estimated_minutes, is_published, level_id')
          .eq('id', id)
          .single(),
  ]);
  if (levelsResult.error) throw levelsResult.error;
  if (courseResult.error) throw courseResult.error;

  const course = courseResult.data;
  setTitle(isNew ? 'New course' : course.title);

  if (!levelsResult.data.length) {
    paint(
      ctx,
      backLink('#courses', 'All courses'),
      el('p', {
        className: 'alert alert--error',
        text: 'No CEFR levels exist yet. Run sql/seed.sql in the Supabase SQL editor first.',
      }),
    );
    return;
  }

  if (isNew) {
    paint(ctx, backLink('#courses', 'All courses'), courseForm(null, levelsResult.data));
    return;
  }

  const modules = await loadModules(course.id);

  paint(
    ctx,
    backLink('#courses', 'All courses'),
    courseForm(course, levelsResult.data),
    coverSection(course),
    modulesSection(course, modules),
    dangerZone(
      'Delete course',
      'This deletes the course with every module, lesson and uploaded file in it. Enrolled students lose access. It cannot be undone.',
      () => deleteCourse(course, modules),
    ),
  );
}

function courseForm(course, levels) {
  const message = formMessage();
  const title = textInput('title', course?.title, { maxlength: 160, required: true });
  const level = selectInput(
    'level',
    [{ value: '', label: 'Choose a level' }, ...levels.map((l) => ({ value: l.id, label: `${l.code} — ${l.name}` }))],
    course?.level_id,
  );
  const description = textArea('description', course?.description, 4);
  const objectives = textArea('objectives', course?.objectives, 4);
  const minutes = textInput('minutes', course?.estimated_minutes, {
    type: 'number', min: 1, step: 1, inputmode: 'numeric',
  });
  const published = checkbox('Published — listed in the student catalogue', course?.is_published);
  const save = button(course ? 'Save course' : 'Create course', 'primary', { type: 'submit' });

  const form = el('form', {
    className: 'card stack section',
    attrs: { novalidate: true },
    children: [
      el('h2', { className: 'section__title', text: course ? 'Details' : 'New course' }),
      message,
      field('Title', title),
      field('CEFR level', level),
      field('Description', description),
      field('Learning objectives', objectives, 'One objective per line.'),
      field('Estimated duration (minutes)', minutes),
      published.node,
      el('div', { className: 'form-actions', children: [save] }),
    ],
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setMessage(message, '');

    const duration = minutes.value.trim() ? Number(minutes.value) : null;
    const payload = {
      title: title.value.trim(),
      level_id: level.value || null,
      description: description.value.trim() || null,
      objectives: objectives.value.trim() || null,
      estimated_minutes: duration,
      is_published: published.input.checked,
    };

    if (!payload.title) return setMessage(message, 'Give the course a title.');
    if (!payload.level_id) return setMessage(message, 'Choose a CEFR level.');
    if (duration !== null && !(Number.isInteger(duration) && duration > 0)) {
      return setMessage(message, 'Duration must be a whole number of minutes.');
    }

    setBusy(save, true, 'Saving…');
    const query = course
      ? supabase.from('courses').update(payload).eq('id', course.id).select('id').single()
      : supabase.from('courses').insert({ ...payload, created_by: me.id }).select('id').single();
    const { data, error } = await query;
    setBusy(save, false);

    if (error) return setMessage(message, describeError(error));

    if (!course) {
      window.location.hash = `#course/${data.id}`;
      return undefined;
    }
    setTitle(payload.title);
    return setMessage(message, 'Saved.', 'success');
  });

  return form;
}

function coverSection(course) {
  const message = formMessage();
  let current = course.cover_path;

  const preview = el('img', { className: 'cover-preview', attrs: { alt: '', hidden: !current } });
  if (current) preview.src = coverUrl(current);
  const empty = el('p', { className: 'cover-empty', text: 'No cover image yet.', attrs: { hidden: Boolean(current) } });
  const file = el('input', {
    className: 'file-input',
    attrs: { type: 'file', accept: UPLOAD_LIMITS.cover.mime.join(','), 'aria-label': 'Cover image file' },
  });
  const upload = button(current ? 'Replace cover' : 'Upload cover');
  const remove = button('Remove cover', 'quiet', { hidden: !current });

  const show = (path) => {
    current = path;
    preview.hidden = !path;
    empty.hidden = Boolean(path);
    remove.hidden = !path;
    upload.textContent = path ? 'Replace cover' : 'Upload cover';
    if (path) preview.src = coverUrl(path);
    else preview.removeAttribute('src');
  };

  upload.addEventListener('click', async () => {
    setMessage(message, '');
    const chosen = file.files[0];
    const problem = validateFile(chosen, UPLOAD_LIMITS.cover);
    if (problem) return setMessage(message, problem);

    setBusy(upload, true, 'Uploading…');
    const path = STORAGE_PATH.cover(course.id, storageName(chosen.name));
    const { error: uploadError } = await supabase.storage
      .from(BUCKETS.covers)
      .upload(path, chosen, { contentType: chosen.type, upsert: false });
    if (uploadError) {
      setBusy(upload, false);
      return setMessage(message, describeError(uploadError));
    }

    const { error } = await supabase.from('courses').update({ cover_path: path }).eq('id', course.id);
    setBusy(upload, false);
    if (error) {
      await removeFiles(BUCKETS.covers, [path]);
      return setMessage(message, describeError(error));
    }

    await removeFiles(BUCKETS.covers, [current]);
    show(path);
    file.value = '';
    return setMessage(message, 'Cover updated.', 'success');
  });

  remove.addEventListener('click', async () => {
    if (!window.confirm('Remove the cover image?')) return;
    setBusy(remove, true, 'Removing…');
    const { error } = await supabase.from('courses').update({ cover_path: null }).eq('id', course.id);
    setBusy(remove, false);
    if (error) {
      setMessage(message, describeError(error));
      return;
    }
    await removeFiles(BUCKETS.covers, [current]);
    show(null);
    setMessage(message, 'Cover removed.', 'success');
  });

  return el('section', {
    className: 'card stack section',
    children: [
      el('h2', { className: 'section__title', text: 'Cover image' }),
      message,
      preview,
      empty,
      field('Image file', file, 'PNG, JPEG or WebP, up to 5 MB. Shown at 16:9.'),
      el('div', { className: 'form-actions', children: [upload, remove] }),
    ],
  });
}

async function loadModules(courseId) {
  const { data, error } = await supabase
    .from('course_modules')
    .select('id, title, description, sort_order, lessons(id, title, is_published, sort_order)')
    .eq('course_id', courseId)
    .order('sort_order')
    .order('created_at');
  if (error) throw error;
  for (const module of data) {
    module.lessons.sort((a, b) => a.sort_order - b.sort_order);
  }
  return data;
}

function modulesSection(course, modules) {
  const message = formMessage();
  const list = el('div', { className: 'stack' });

  if (!modules.length) {
    list.append(
      el('p', {
        className: 'text-muted text-sm',
        text: 'No modules yet. A course is organised into modules, and each module holds lessons.',
      }),
    );
  }
  modules.forEach((module, index) => list.append(moduleCard(module, index, modules, message)));

  const add = inlineCreate('New module title', 'Add module', async (title) => {
    const { error } = await supabase
      .from('course_modules')
      .insert({ course_id: course.id, title, sort_order: modules.length });
    if (error) throw error;
    await refresh();
  });

  return el('section', {
    className: 'section stack',
    children: [sectionHead('Modules and lessons'), message, list, add],
  });
}

function moduleCard(module, index, modules, message) {
  const up = iconButton('↑', 'Move module up', index === 0);
  const down = iconButton('↓', 'Move module down', index === modules.length - 1);
  up.addEventListener('click', () => reorder('course_modules', modules, index, -1, message));
  down.addEventListener('click', () => reorder('course_modules', modules, index, 1, message));

  const editToggle = button('Edit', 'quiet', { 'aria-expanded': 'false' });
  editToggle.classList.add('btn--sm');
  const remove = button('Delete', 'quiet');
  remove.classList.add('btn--sm', 'btn--quiet-danger');

  const editor = moduleEditor(module);
  editor.hidden = true;
  editToggle.addEventListener('click', () => {
    editor.hidden = !editor.hidden;
    editToggle.setAttribute('aria-expanded', String(!editor.hidden));
  });

  remove.addEventListener('click', async () => {
    const lessonCount = module.lessons.length;
    const prompt = lessonCount
      ? `Delete “${module.title}” and its ${lessonCount} lesson${lessonCount === 1 ? '' : 's'}? Files uploaded to those lessons are deleted too. This cannot be undone.`
      : `Delete “${module.title}”?`;
    if (!window.confirm(prompt)) return;

    setBusy(remove, true, '…');
    try {
      const paths = await attachmentPaths(module.lessons.map((lesson) => lesson.id));
      const { error } = await supabase.from('course_modules').delete().eq('id', module.id);
      if (error) throw error;
      await removeFiles(BUCKETS.media, paths);
      await refresh();
    } catch (error) {
      setBusy(remove, false);
      setMessage(message, describeError(error));
    }
  });

  const lessons = el('ol', { className: 'lesson-list', attrs: { role: 'list' } });
  module.lessons.forEach((lesson, lessonIndex) => {
    lessons.append(lessonRow(lesson, lessonIndex, module.lessons, message));
  });

  const addLesson = inlineCreate('New lesson title', 'Add lesson', async (title) => {
    /* New lessons start as drafts so a half-written lesson never reaches a
     * student in an already published course. */
    const { data, error } = await supabase
      .from('lessons')
      .insert({ module_id: module.id, title, sort_order: module.lessons.length, is_published: false })
      .select('id')
      .single();
    if (error) throw error;
    window.location.hash = `#lesson/${data.id}`;
  });

  return el('article', {
    className: 'card module',
    children: [
      el('div', {
        className: 'module__head',
        children: [
          el('div', {
            className: 'module__heading',
            children: [
              el('p', { className: 'module__eyebrow', text: `Module ${index + 1}` }),
              el('h3', { className: 'module__title', text: module.title }),
            ],
          }),
          up,
          down,
        ],
      }),
      module.description ? el('p', { className: 'text-muted text-sm', text: module.description }) : null,
      el('div', { className: 'form-actions', children: [editToggle, remove] }),
      editor,
      module.lessons.length
        ? lessons
        : el('p', { className: 'text-subtle text-sm', text: 'No lessons in this module yet.' }),
      addLesson,
    ],
  });
}

function moduleEditor(module) {
  const message = formMessage();
  const title = textInput('title', module.title, { maxlength: 160 });
  const description = textArea('description', module.description, 2);
  const save = button('Save module', 'primary', { type: 'submit' });
  save.classList.add('btn--sm');

  const form = el('form', {
    className: 'module__editor stack',
    attrs: { novalidate: true },
    children: [
      message,
      field('Module title', title),
      field('Description', description),
      el('div', { className: 'form-actions', children: [save] }),
    ],
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!title.value.trim()) {
      setMessage(message, 'A module needs a title.');
      return;
    }
    setBusy(save, true, 'Saving…');
    const { error } = await supabase
      .from('course_modules')
      .update({ title: title.value.trim(), description: description.value.trim() || null })
      .eq('id', module.id);
    setBusy(save, false);
    if (error) {
      setMessage(message, describeError(error));
      return;
    }
    await refresh();
  });
  return form;
}

function lessonRow(lesson, index, lessons, message) {
  const up = iconButton('↑', 'Move lesson up', index === 0);
  const down = iconButton('↓', 'Move lesson down', index === lessons.length - 1);
  up.addEventListener('click', () => reorder('lessons', lessons, index, -1, message));
  down.addEventListener('click', () => reorder('lessons', lessons, index, 1, message));

  return el('li', {
    className: 'row',
    children: [
      el('a', {
        className: 'row__body',
        attrs: { href: `#lesson/${lesson.id}` },
        children: [
          el('p', { className: 'row__title', text: lesson.title }),
          el('p', { className: 'row__sub', text: `Lesson ${index + 1}` }),
        ],
      }),
      lesson.is_published ? null : el('span', { className: 'badge badge--warning', text: 'Draft' }),
      up,
      down,
    ],
  });
}

async function deleteCourse(course, modules) {
  const lessonIds = modules.flatMap((module) => module.lessons.map((lesson) => lesson.id));
  const paths = await attachmentPaths(lessonIds);
  const { error } = await supabase.from('courses').delete().eq('id', course.id);
  if (error) throw error;
  await removeFiles(BUCKETS.media, paths);
  await removeFiles(BUCKETS.covers, [course.cover_path]);
  window.location.hash = '#courses';
}

/* --- Lesson editor ------------------------------------------------------ */

async function viewLesson(ctx, id) {
  const [lessonResult, attachmentsResult] = await Promise.all([
    supabase
      .from('lessons')
      .select('id, title, description, content, is_published, module_id, course_modules(id, title, course_id, courses(id, title))')
      .eq('id', id)
      .single(),
    supabase
      .from('lesson_attachments')
      .select('id, kind, storage_path, file_name, mime_type, size_bytes, title, transcript, sort_order')
      .eq('lesson_id', id)
      .order('sort_order')
      .order('created_at'),
  ]);
  if (lessonResult.error) throw lessonResult.error;
  if (attachmentsResult.error) throw attachmentsResult.error;

  const lesson = lessonResult.data;
  const module = lesson.course_modules;
  const course = module?.courses;
  setTitle(lesson.title);

  paint(
    ctx,
    backLink(`#course/${course.id}`, course.title),
    el('p', { className: 'text-muted text-sm section-gap', text: `Module: ${module.title}` }),
    lessonForm(lesson),
    attachmentsSection(lesson, attachmentsResult.data),
    dangerZone(
      'Delete lesson',
      'This deletes the lesson and every file uploaded to it. It cannot be undone.',
      async () => {
        const { error } = await supabase.from('lessons').delete().eq('id', lesson.id);
        if (error) throw error;
        await removeFiles(BUCKETS.media, attachmentsResult.data.map((a) => a.storage_path));
        window.location.hash = `#course/${course.id}`;
      },
    ),
  );
}

function lessonForm(lesson) {
  const message = formMessage();
  const title = textInput('title', lesson.title, { maxlength: 160 });
  const description = textArea('description', lesson.description, 2);
  const content = textArea('content', lesson.content, 14);
  content.classList.add('textarea--prose');
  const published = checkbox('Published — visible to enrolled students', lesson.is_published);
  const save = button('Save lesson', 'primary', { type: 'submit' });

  const form = el('form', {
    className: 'card stack section',
    attrs: { novalidate: true },
    children: [
      el('h2', { className: 'section__title', text: 'Lesson' }),
      message,
      field('Title', title),
      field('Short description', description),
      field('Lesson content', content, 'Plain text. Leave a blank line between paragraphs.'),
      published.node,
      el('div', { className: 'form-actions', children: [save] }),
    ],
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setMessage(message, '');
    if (!title.value.trim()) {
      setMessage(message, 'A lesson needs a title.');
      return;
    }
    setBusy(save, true, 'Saving…');
    const { error } = await supabase
      .from('lessons')
      .update({
        title: title.value.trim(),
        description: description.value.trim() || null,
        content: content.value.trim() || null,
        is_published: published.input.checked,
      })
      .eq('id', lesson.id);
    setBusy(save, false);
    if (error) {
      setMessage(message, describeError(error));
      return;
    }
    setTitle(title.value.trim());
    setMessage(message, 'Saved.', 'success');
  });
  return form;
}

const KIND_LABEL = { image: 'Image', pdf: 'PDF', audio: 'Audio' };

function attachmentsSection(lesson, attachments) {
  const message = formMessage();
  const list = el('div', { className: 'stack stack--tight' });

  if (!attachments.length) {
    list.append(el('p', { className: 'text-muted text-sm', text: 'No files uploaded to this lesson yet.' }));
  }
  for (const attachment of attachments) {
    list.append(attachmentRow(attachment, message));
  }

  const file = el('input', {
    className: 'file-input',
    attrs: {
      type: 'file',
      'aria-label': 'Lesson file',
      accept: [...UPLOAD_LIMITS.image.mime, ...UPLOAD_LIMITS.pdf.mime, ...UPLOAD_LIMITS.audio.mime,
        '.mp3', '.m4a', '.wav'].join(','),
    },
  });
  const title = textInput('title', '', { maxlength: 160, placeholder: 'Optional — defaults to the file name' });
  const upload = button('Upload file', 'primary');

  upload.addEventListener('click', async () => {
    setMessage(message, '');
    const chosen = file.files[0];
    if (!chosen) return setMessage(message, 'Choose a file first.');

    const mime = normalizedMime(chosen);
    const kind = kindFromMime(mime);
    if (!kind) {
      return setMessage(message, 'Upload an image (PNG, JPEG, WebP), a PDF, or audio (MP3, M4A, OGG, WAV, WebM).');
    }
    const problem = validateFile({ type: mime, size: chosen.size }, UPLOAD_LIMITS[kind]);
    if (problem) return setMessage(message, problem);

    /* supabase-js sends a File as multipart, where the part carries the
     * file's own type, so a renamed copy is needed to apply the alias. */
    const body = mime === chosen.type ? chosen : new File([chosen], chosen.name, { type: mime });
    const path = STORAGE_PATH.lesson(lesson.id, storageName(chosen.name));

    setBusy(upload, true, 'Uploading…');
    const { error: uploadError } = await supabase.storage
      .from(BUCKETS.media)
      .upload(path, body, { contentType: mime, upsert: false });
    if (uploadError) {
      setBusy(upload, false);
      return setMessage(message, describeError(uploadError));
    }

    const { error } = await supabase.from('lesson_attachments').insert({
      lesson_id: lesson.id,
      kind,
      storage_path: path,
      file_name: chosen.name,
      mime_type: mime,
      size_bytes: chosen.size,
      title: title.value.trim() || null,
      sort_order: attachments.length,
    });
    if (error) {
      setBusy(upload, false);
      await removeFiles(BUCKETS.media, [path]);
      return setMessage(message, describeError(error));
    }
    await refresh();
    return undefined;
  });

  return el('section', {
    className: 'card stack section',
    children: [
      el('h2', { className: 'section__title', text: 'Files' }),
      el('p', {
        className: 'text-muted text-sm',
        text: 'Images up to 5 MB, PDFs up to 20 MB, audio up to 50 MB. Only enrolled students can open them.',
      }),
      message,
      list,
      el('div', {
        className: 'upload-box stack',
        children: [
          field('File', file),
          field('Title', title),
          el('div', { className: 'form-actions', children: [upload] }),
        ],
      }),
    ],
  });
}

function attachmentRow(attachment, message) {
  const open = button('Open', 'quiet');
  open.classList.add('btn--sm');
  open.addEventListener('click', () => openSigned(attachment.storage_path, message));

  const editToggle = button('Edit', 'quiet', { 'aria-expanded': 'false' });
  editToggle.classList.add('btn--sm');

  const remove = button('Delete', 'quiet');
  remove.classList.add('btn--sm', 'btn--quiet-danger');

  const editor = attachmentEditor(attachment);
  editor.hidden = true;
  editToggle.addEventListener('click', () => {
    editor.hidden = !editor.hidden;
    editToggle.setAttribute('aria-expanded', String(!editor.hidden));
  });

  remove.addEventListener('click', async () => {
    if (!window.confirm(`Delete “${attachment.title || attachment.file_name}”?`)) return;
    setBusy(remove, true, '…');
    const { error } = await supabase.from('lesson_attachments').delete().eq('id', attachment.id);
    if (error) {
      setBusy(remove, false);
      setMessage(message, describeError(error));
      return;
    }
    await removeFiles(BUCKETS.media, [attachment.storage_path]);
    await refresh();
  });

  const detail = [attachment.title ? attachment.file_name : null, formatBytes(attachment.size_bytes)]
    .filter(Boolean)
    .join(' · ');

  return el('div', {
    className: 'attachment',
    children: [
      el('div', {
        className: 'attachment__main',
        children: [
          el('span', { className: 'badge', text: KIND_LABEL[attachment.kind] ?? attachment.kind }),
          el('div', {
            className: 'row__body',
            children: [
              el('p', { className: 'row__title', text: attachment.title || attachment.file_name }),
              detail ? el('p', { className: 'row__sub', text: detail }) : null,
            ],
          }),
        ],
      }),
      el('div', { className: 'form-actions', children: [open, editToggle, remove] }),
      editor,
    ],
  });
}

function attachmentEditor(attachment) {
  const message = formMessage();
  const title = textInput('title', attachment.title, { maxlength: 160 });
  const transcript = attachment.kind === 'audio' ? textArea('transcript', attachment.transcript, 6) : null;
  const save = button('Save', 'primary', { type: 'submit' });
  save.classList.add('btn--sm');

  const form = el('form', {
    className: 'stack',
    attrs: { novalidate: true },
    children: [
      message,
      field('Title', title),
      transcript ? field('Transcript', transcript, 'Shown under the audio player for students.') : null,
      el('div', { className: 'form-actions', children: [save] }),
    ],
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setBusy(save, true, 'Saving…');
    const update = { title: title.value.trim() || null };
    if (transcript) update.transcript = transcript.value.trim() || null;
    const { error } = await supabase.from('lesson_attachments').update(update).eq('id', attachment.id);
    setBusy(save, false);
    if (error) {
      setMessage(message, describeError(error));
      return;
    }
    await refresh();
  });
  return form;
}

/* --- Levels ------------------------------------------------------------- */

async function viewLevels(ctx) {
  setTitle('Levels');

  const { data, error } = await supabase
    .from('levels')
    .select('id, code, name, description, sort_order, courses(count)')
    .order('sort_order');
  if (error) throw error;

  const missing = CEFR_LEVELS.filter((code) => !data.some((level) => level.code === code));

  paint(
    ctx,
    intro(
      'Content',
      'CEFR levels',
      'The seven levels are fixed by the CEFR framework. Rename them or adjust their descriptions here.',
    ),
    el('div', { className: 'stack', children: data.map(levelCard) }),
    missing.length ? addLevelForm(missing) : null,
  );
}

function levelCard(level) {
  const message = formMessage();
  const name = textInput('name', level.name, { maxlength: 80 });
  const description = textArea('description', level.description, 3);
  const save = button('Save', 'primary', { type: 'submit' });
  save.classList.add('btn--sm');
  const courses = level.courses?.[0]?.count ?? 0;

  const form = el('form', {
    className: 'card stack',
    attrs: { novalidate: true },
    children: [
      el('div', {
        className: 'module__head',
        children: [
          levelChip(level.code),
          el('span', { className: 'text-muted text-sm', text: `${courses} course${courses === 1 ? '' : 's'}` }),
        ],
      }),
      message,
      field('Name', name),
      field('Description', description),
      el('div', { className: 'form-actions', children: [save] }),
    ],
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!name.value.trim()) {
      setMessage(message, 'A level needs a name.');
      return;
    }
    setBusy(save, true, 'Saving…');
    const { error } = await supabase
      .from('levels')
      .update({ name: name.value.trim(), description: description.value.trim() || null })
      .eq('id', level.id);
    setBusy(save, false);
    setMessage(message, error ? describeError(error) : `${level.code} saved.`, error ? 'error' : 'success');
  });
  return form;
}

/* Only reachable if a level was deleted directly in the database: the CHECK
 * constraint allows nothing but the seven CEFR codes. */
function addLevelForm(missing) {
  const message = formMessage();
  const code = selectInput('code', missing.map((c) => ({ value: c, label: c })), missing[0]);
  const name = textInput('name', '', { maxlength: 80 });
  const create = button('Add level', 'primary', { type: 'submit' });

  const form = el('form', {
    className: 'card stack section',
    attrs: { novalidate: true },
    children: [
      el('h2', { className: 'section__title', text: 'Missing levels' }),
      message,
      field('Level', code),
      field('Name', name),
      el('div', { className: 'form-actions', children: [create] }),
    ],
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!name.value.trim()) {
      setMessage(message, 'A level needs a name.');
      return;
    }
    setBusy(create, true, 'Adding…');
    const { error } = await supabase.from('levels').insert({
      code: code.value,
      name: name.value.trim(),
      sort_order: CEFR_LEVELS.indexOf(code.value) + 1,
    });
    setBusy(create, false);
    if (error) {
      setMessage(message, describeError(error));
      return;
    }
    await refresh();
  });
  return form;
}

/* --- Students ----------------------------------------------------------- */

async function viewStudents(ctx) {
  setTitle('Students');

  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, full_name, role, status, created_at')
    .order('created_at', { ascending: false });
  if (error) throw error;

  const message = formMessage();
  const list = el('div', { className: 'stack stack--tight' });

  if (!data.length) {
    emptyState(list, { title: 'No accounts yet', text: 'Accounts appear here after people register.' });
  }

  for (const account of data) {
    const isSelf = account.id === me.id;
    const suspended = account.status === 'suspended';
    const toggle = button(suspended ? 'Activate' : 'Suspend', suspended ? 'secondary' : 'danger', {
      disabled: isSelf,
      title: isSelf ? 'You cannot suspend your own account' : null,
    });
    toggle.classList.add('btn--sm');

    toggle.addEventListener('click', async () => {
      if (!suspended && !window.confirm(`Suspend ${account.full_name || account.email}? They will be signed out on their next visit.`)) {
        return;
      }
      setBusy(toggle, true, '…');
      const { error: updateError } = await supabase
        .from('profiles')
        .update({ status: suspended ? 'active' : 'suspended' })
        .eq('id', account.id);
      if (updateError) {
        setBusy(toggle, false);
        setMessage(message, describeError(updateError));
        return;
      }
      await refresh();
    });

    let badgeClass = 'badge';
    let badgeText = 'Student';
    if (account.role === 'admin') {
      badgeText = 'Admin';
    } else if (suspended) {
      badgeClass = 'badge badge--danger';
      badgeText = 'Suspended';
    }

    list.append(
      el('div', {
        className: 'row',
        children: [
          el('div', {
            className: 'row__body',
            children: [
              el('p', { className: 'row__title', text: account.full_name || account.email }),
              el('p', { className: 'row__sub', text: `${account.email} · joined ${formatDate(account.created_at)}` }),
            ],
          }),
          el('span', { className: badgeClass, text: badgeText }),
          toggle,
        ],
      }),
    );
  }

  paint(
    ctx,
    intro('Accounts', 'Students', 'Enrolments, progress and results per student arrive with Phase 4.'),
    message,
    list,
  );
}
