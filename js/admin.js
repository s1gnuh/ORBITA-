/* ORBITA — administration
 *
 * One page, several views, switched by the URL hash so refresh and the back
 * button behave. Every write here is checked again by RLS: this interface is
 * convenience, the policies are the enforcement.
 *
 *   #overview          counts and recent learning activity
 *   #courses           every chapter (a course), drafts included
 *   #course/new        create a chapter
 *   #course/<id>       chapter details, cover, topics (modules) and lessons
 *   #lesson/<id>       lesson content, files, vocabulary, grammar, speaking
 *                      and writing tasks, exercises
 *
 * Course = chapter and module = topic in everything an admin reads; the
 * tables keep their names (migration 004).
 *   #exercise/<id>     exercise settings, questions, results (admin-exercises.js)
 *   #levels            the seven CEFR levels
 *   #students          accounts
 *   #student/<id>      one student's enrolments, progress and results
 */

import { supabase, describeError, coverUrl, openSigned } from './supabase.js';
import { BUCKETS, STORAGE_PATH, UPLOAD_LIMITS, CEFR_LEVELS, SKILLS, skillInfo } from './config.js';
import { curriculumReady } from './path.js';
import { requireAuth } from './auth.js';
import { renderNav, setActiveNav } from './navigation.js';
import {
  qs, el, clear, emptyState, setMessage, formatDate, formatDuration,
  formatBytes, validateFile, skeletonList, percent,
} from './utils.js';
import {
  registerRefresh, paint, setTitle, collapsible, formMessage, intro, sectionHead, backLink,
  field, textInput, textArea, selectInput, checkbox, button, smallButton, deleteButton,
  levelChip, stat, actions, inlineCreate, dangerZone, onSubmit, onAction, invalid,
  orderButtons, normalizedMime, kindFromMime, uploadBody, storageName, removeFiles,
  lessonFilePaths, confirmDelete, filterBox,
} from './admin-kit.js';
import {
  loadLessonVocabulary, vocabularySection, loadLessonGrammar, grammarSection,
  loadLessonTasks, tasksSection,
} from './admin-content.js';
import { loadLessonExercises, exercisesSection, viewExercise } from './admin-exercises.js';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

const VIEWS = [
  { pattern: /^#overview$/, nav: 'admin-overview', render: viewOverview },
  { pattern: /^#courses$/, nav: 'admin-courses', render: viewCourses },
  { pattern: new RegExp(`^#course/(new|${UUID})$`), nav: 'admin-courses', render: viewCourse },
  { pattern: new RegExp(`^#lesson/(${UUID})$`), nav: 'admin-courses', render: viewLesson },
  { pattern: new RegExp(`^#exercise/(${UUID})$`), nav: 'admin-courses', render: viewExercise },
  { pattern: /^#levels$/, nav: 'admin-levels', render: viewLevels },
  { pattern: /^#students$/, nav: 'admin-students', render: viewStudents },
  { pattern: new RegExp(`^#student/(${UUID})$`), nav: 'admin-students', render: viewStudent },
];

let me = null;
let renderId = 0;

export async function initAdmin() {
  ({ profile: me } = await requireAuth({ role: 'admin' }));
  renderNav({ variant: 'admin' });
  registerRefresh(() => route({ refresh: true }));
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

  /* A new view rises in; a refresh after an edit swaps in place. */
  host.toggleAttribute('data-enter', !refresh);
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

const refreshView = () => route({ refresh: true });

/* --- Overview ----------------------------------------------------------- */

async function viewOverview(ctx) {
  setTitle('Overview');

  const count = (table, filter = (query) => query) =>
    filter(supabase.from(table).select('id', { count: 'exact', head: true }));

  const [students, courses, published, lessons, attempts, activity] = await Promise.all([
    count('profiles', (query) => query.eq('role', 'student')),
    count('courses'),
    count('courses', (query) => query.eq('is_published', true)),
    count('lessons'),
    count('exercise_attempts', (query) => query.not('submitted_at', 'is', null)),
    supabase
      .from('lesson_progress')
      .select('status, last_viewed_at, student_id, profiles(full_name, email), lessons(title)')
      .order('last_viewed_at', { ascending: false })
      .limit(10),
  ]);

  for (const result of [students, courses, published, lessons, attempts, activity]) {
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
        el('a', {
          className: 'row row--interactive',
          attrs: { href: `#student/${row.student_id}` },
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
      className: 'stat-row stat-row--four section',
      children: [
        stat(String(students.count ?? 0), 'Students'),
        stat(String(courses.count ?? 0), 'Courses', `${published.count ?? 0} published`),
        stat(String(lessons.count ?? 0), 'Lessons'),
        stat(String(attempts.count ?? 0), 'Attempts', 'submitted'),
      ],
    }),
    el('section', { className: 'section', children: [sectionHead('Recent activity'), feed] }),
  );
}

/* --- Courses list ------------------------------------------------------- */

async function viewCourses(ctx) {
  setTitle('Chapters');

  const { data, error } = await supabase
    .from('courses')
    .select('id, title, is_published, estimated_minutes, sort_order, levels(code, sort_order), course_modules(count)');
  if (error) throw error;

  /* Path order: level, then the chapter's position in it. */
  data.sort(
    (a, b) =>
      (a.levels?.sort_order ?? 99) - (b.levels?.sort_order ?? 99) || a.sort_order - b.sort_order || a.title.localeCompare(b.title),
  );

  const list = el('div', { className: data.length ? 'list' : 'stack' });
  if (!data.length) {
    emptyState(list, {
      title: 'No chapters yet',
      text: 'Create the first chapter of a level, then add topics and lessons to it.',
      action: { label: 'New chapter', href: '#course/new' },
    });
  } else {
    for (const course of data) {
      const modules = course.course_modules?.[0]?.count ?? 0;
      const meta = [`Chapter ${course.sort_order + 1}`, `${modules} topic${modules === 1 ? '' : 's'}`, formatDuration(course.estimated_minutes)]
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
        intro('Content', 'Chapters', 'Each level is a path of chapters; each chapter holds topics, and each topic its lessons. Drafts are visible only here.'),
        el('a', { className: 'btn btn--primary', text: 'New chapter', attrs: { href: '#course/new' } }),
      ],
    }),
    data.length > 5 ? filterBox(list, { label: 'Search chapters', placeholder: 'Search by title or level' }) : null,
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
          .select('id, title, description, objectives, cover_path, estimated_minutes, is_published, level_id, sort_order')
          .eq('id', id)
          .single(),
  ]);
  if (levelsResult.error) throw levelsResult.error;
  if (courseResult.error) throw courseResult.error;

  const course = courseResult.data;
  setTitle(isNew ? 'New chapter' : course.title);

  if (!levelsResult.data.length) {
    paint(
      ctx,
      backLink('#courses', 'All chapters'),
      el('p', {
        className: 'alert alert--error',
        text: 'No CEFR levels exist yet. Run sql/seed.sql in the Supabase SQL editor first.',
      }),
    );
    return;
  }

  if (isNew) {
    paint(ctx, backLink('#courses', 'All chapters'), courseForm(null, levelsResult.data));
    return;
  }

  const curriculum = await curriculumReady();
  const modules = await loadModules(course.id, curriculum);

  paint(
    ctx,
    backLink('#courses', 'All chapters'),
    el('a', {
      className: 'btn btn--secondary btn--sm section-gap',
      text: 'Preview as a student',
      attrs: { href: `course.html?id=${course.id}`, target: '_blank', rel: 'noopener' },
    }),
    courseForm(course, levelsResult.data),
    coverSection(course),
    modulesSection(course, modules, curriculum),
    dangerZone(
      'Delete chapter',
      'This deletes the chapter with every topic, lesson, exercise and uploaded file in it, and every student result recorded against it. It cannot be undone.',
      () => deleteCourse(course, modules),
    ),
  );
}

function courseForm(course, levels) {
  const message = formMessage();
  const title = textInput('title', course?.title, { maxlength: 160 });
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
  const position = textInput('position', course ? course.sort_order + 1 : 1, {
    type: 'number', min: 1, step: 1, inputmode: 'numeric',
  });
  const published = checkbox('Published — part of the level’s path and the catalogue', course?.is_published);
  const save = button(course ? 'Save chapter' : 'Create chapter', 'primary', { type: 'submit' });

  const form = el('form', {
    className: 'card stack section',
    attrs: { novalidate: true },
    children: [
      el('h2', { className: 'section__title', text: course ? 'Details' : 'New chapter' }),
      message,
      field('Title', title),
      field('CEFR level', level),
      field('Chapter number', position, 'Its place in the level’s path: chapter 1 opens first, then 2, and so on.'),
      field('Description', description),
      field('Learning objectives', objectives, 'One objective per line.'),
      field('Estimated duration (minutes)', minutes),
      published.node,
      actions(save),
    ],
  });

  onSubmit(form, save, message, 'Saving…', async () => {
    const duration = minutes.value.trim() ? Number(minutes.value) : null;
    const place = Number(position.value);
    if (!(Number.isInteger(place) && place > 0)) throw invalid('The chapter number must be a whole number from 1.');
    const payload = {
      sort_order: place - 1,
      title: title.value.trim(),
      level_id: level.value || null,
      description: description.value.trim() || null,
      objectives: objectives.value.trim() || null,
      estimated_minutes: duration,
      is_published: published.input.checked,
    };

    if (!payload.title) throw invalid('Give the chapter a title.');
    if (!payload.level_id) throw invalid('Choose a CEFR level.');
    if (duration !== null && !(Number.isInteger(duration) && duration > 0)) {
      throw invalid('Duration must be a whole number of minutes.');
    }

    if (!course) {
      const { data, error } = await supabase
        .from('courses')
        .insert({ ...payload, created_by: me.id })
        .select('id')
        .single();
      if (error) throw error;
      window.location.hash = `#course/${data.id}`;
      return null;
    }

    const { error } = await supabase.from('courses').update(payload).eq('id', course.id);
    if (error) throw error;
    setTitle(payload.title);
    return 'Saved.';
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
    upload.dataset.label = upload.textContent;
    if (path) preview.src = coverUrl(path);
    else preview.removeAttribute('src');
  };

  onAction(upload, message, 'Uploading…', async () => {
    const chosen = file.files[0];
    const problem = validateFile(chosen, UPLOAD_LIMITS.cover);
    if (problem) throw invalid(problem);

    const path = STORAGE_PATH.cover(course.id, storageName(chosen.name));
    const { error: uploadError } = await supabase.storage
      .from(BUCKETS.covers)
      .upload(path, chosen, { contentType: chosen.type, upsert: false });
    if (uploadError) throw uploadError;

    const { error } = await supabase.from('courses').update({ cover_path: path }).eq('id', course.id);
    if (error) {
      await removeFiles(BUCKETS.covers, [path]);
      throw error;
    }

    await removeFiles(BUCKETS.covers, [current]);
    show(path);
    file.value = '';
    setMessage(message, 'Cover updated.', 'success');
  });

  onAction(remove, message, 'Removing…', async () => {
    if (!(await confirmDelete('Remove the cover image?', 'The course falls back to its level-coloured cover.', 'Remove'))) return;
    const { error } = await supabase.from('courses').update({ cover_path: null }).eq('id', course.id);
    if (error) throw error;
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
      actions(upload, remove),
    ],
  });
}

async function loadModules(courseId, curriculum = false) {
  const { data, error } = await supabase
    .from('course_modules')
    .select(curriculum
      ? 'id, title, description, subject, assessment_exercise_id, sort_order, lessons(id, title, is_published, sort_order, skill, exercises(id, title, kind))'
      : 'id, title, description, sort_order, lessons(id, title, is_published, sort_order)')
    .eq('course_id', courseId)
    .order('sort_order')
    .order('created_at');
  if (error) throw error;
  for (const module of data) {
    module.lessons.sort((a, b) => a.sort_order - b.sort_order);
  }
  return data;
}

function modulesSection(course, modules, curriculum) {
  const message = formMessage();
  const list = el('div', { className: 'stack' });

  if (!modules.length) {
    list.append(
      el('p', {
        className: 'text-muted text-sm',
        text: 'No topics yet. A chapter is organised into topics, and each topic holds lessons.',
      }),
    );
  }
  modules.forEach((module, index) => list.append(moduleCard(module, index, modules, message, curriculum)));

  const add = inlineCreate('New topic title', 'Add topic', async (title) => {
    const { error } = await supabase
      .from('course_modules')
      .insert({ course_id: course.id, title, sort_order: modules.length });
    if (error) throw error;
    await refreshView();
  });

  return el('section', {
    className: 'section stack',
    children: [sectionHead('Topics and lessons'), message, list, add],
  });
}

function moduleCard(module, index, modules, message, curriculum) {
  const edit = smallButton('Edit');
  const remove = deleteButton();
  const editor = moduleEditor(module, curriculum);
  collapsible(`module:${module.id}`, editor, edit);

  onAction(remove, message, '…', async () => {
    const lessonCount = module.lessons.length;
    const ok = await confirmDelete(
      `Delete “${module.title}”?`,
      lessonCount
        ? `Its ${lessonCount} lesson${lessonCount === 1 ? '' : 's'}, their files, exercises and student results are deleted too. This cannot be undone.`
        : 'The topic is empty.',
    );
    if (!ok) return;

    const paths = await lessonFilePaths(module.lessons.map((lesson) => lesson.id));
    const { error } = await supabase.from('course_modules').delete().eq('id', module.id);
    if (error) throw error;
    await removeFiles(BUCKETS.media, paths);
    await refreshView();
  });

  const lessons = el('ol', { className: 'lesson-list', attrs: { role: 'list' } });
  module.lessons.forEach((lesson, lessonIndex) => {
    lessons.append(lessonRow(lesson, lessonIndex, module.lessons, message));
  });

  /* An empty topic can start from the suggested sequence: one draft lesson
   * per stage, titled by stage, with nothing in it. */
  const sequence = curriculum && !module.lessons.length ? smallButton('Add the standard lesson sequence', 'secondary') : null;
  if (sequence) {
    onAction(sequence, message, 'Adding…', async () => {
      const rows = SKILLS.map((skill, i) => ({ module_id: module.id, title: skill.long, skill: skill.key, sort_order: i, is_published: false }));
      const { error } = await supabase.from('lessons').insert(rows);
      if (error) throw error;
      await refreshView();
    });
  }
  const assessment = curriculum && module.assessment_exercise_id
    ? module.lessons.flatMap((l) => l.exercises ?? []).find((x) => x.id === module.assessment_exercise_id)
    : null;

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
              el('p', { className: 'module__eyebrow', text: `Topic ${index + 1}${module.subject ? ` · ${module.subject}` : ''}` }),
              el('h3', { className: 'module__title', text: module.title }),
            ],
          }),
          ...orderButtons('course_modules', modules, index, message, 'module'),
        ],
      }),
      module.description ? el('p', { className: 'text-muted text-sm', text: module.description }) : null,
      curriculum
        ? el('p', {
            className: `text-sm ${assessment ? 'text-muted' : 'text-subtle'}`,
            text: assessment
              ? `Final assessment: ${assessment.title}. Students pass it to open the next topic.`
              : 'No final assessment: the next topic opens when every lesson here is completed.',
          })
        : null,
      actions(edit, remove),
      editor,
      module.lessons.length
        ? lessons
        : el('p', { className: 'text-subtle text-sm', text: 'No lessons in this topic yet.' }),
      sequence,
      addLesson,
    ],
  });
}

function moduleEditor(module, curriculum) {
  const message = formMessage();
  const title = textInput('title', module.title, { maxlength: 160 });
  const subject = curriculum ? textInput('subject', module.subject, { maxlength: 80, placeholder: 'Family, Food, Travel…' }) : null;
  const description = textArea('description', module.description, 2);
  const exercises = curriculum ? module.lessons.flatMap((l) => (l.exercises ?? []).map((x) => ({ ...x, lesson: l.title }))) : [];
  const assessment = curriculum
    ? selectInput(
        'assessment',
        [
          { value: '', label: 'None — open the next topic when every lesson is done' },
          ...exercises.map((x) => ({ value: x.id, label: `${x.title} (${x.kind === 'test' ? 'test' : 'exercise'} in “${x.lesson}”)` })),
        ],
        module.assessment_exercise_id,
      )
    : null;
  const save = smallButton('Save topic', 'primary', { type: 'submit' });

  const form = el('form', {
    className: 'module__editor stack',
    attrs: { novalidate: true },
    children: [
      message,
      field('Topic title', title),
      subject ? field('Subject', subject, 'What the topic is about, shown on the path.') : null,
      field('Description', description),
      assessment
        ? field('Final assessment', assessment, exercises.length
          ? 'Passing it (its pass mark) opens the next topic. Usually a test in the Review lesson.'
          : 'Add an exercise or test to one of this topic’s lessons to choose it here.')
        : null,
      actions(save),
    ],
  });

  onSubmit(form, save, message, 'Saving…', async () => {
    if (!title.value.trim()) throw invalid('A topic needs a title.');
    const payload = { title: title.value.trim(), description: description.value.trim() || null };
    if (curriculum) {
      payload.subject = subject.value.trim() || null;
      payload.assessment_exercise_id = assessment.value || null;
    }
    const { error } = await supabase
      .from('course_modules')
      .update(payload)
      .eq('id', module.id);
    if (error) throw error;
    await refreshView();
    return 'Saved.';
  });
  return form;
}

function lessonRow(lesson, index, lessons, message) {
  return el('li', {
    className: 'row',
    children: [
      el('a', {
        className: 'row__body',
        attrs: { href: `#lesson/${lesson.id}` },
        children: [
          el('p', { className: 'row__title', text: lesson.title }),
          el('p', { className: 'row__sub', text: [`Lesson ${index + 1}`, skillInfo(lesson.skill)?.long].filter(Boolean).join(' · ') }),
        ],
      }),
      lesson.is_published ? null : el('span', { className: 'badge badge--warning', text: 'Draft' }),
      ...orderButtons('lessons', lessons, index, message, 'lesson'),
    ],
  });
}

async function deleteCourse(course, modules) {
  const lessonIds = modules.flatMap((module) => module.lessons.map((lesson) => lesson.id));
  const paths = await lessonFilePaths(lessonIds);
  const { error } = await supabase.from('courses').delete().eq('id', course.id);
  if (error) throw error;
  await removeFiles(BUCKETS.media, paths);
  await removeFiles(BUCKETS.covers, [course.cover_path]);
  window.location.hash = '#courses';
}

/* --- Lesson editor ------------------------------------------------------ */

async function viewLesson(ctx, id) {
  const curriculum = await curriculumReady();
  const [lessonResult, attachmentsResult, vocabulary, grammar, exercises, tasks] = await Promise.all([
    supabase
      .from('lessons')
      .select(`id, title, description, content, is_published, ${curriculum ? 'skill, ' : ''}module_id, course_modules(id, title, course_id, courses(id, title, level_id))`)
      .eq('id', id)
      .single(),
    supabase
      .from('lesson_attachments')
      .select('id, kind, storage_path, file_name, mime_type, size_bytes, title, transcript, sort_order')
      .eq('lesson_id', id)
      .order('sort_order')
      .order('created_at'),
    loadLessonVocabulary(id, curriculum),
    loadLessonGrammar(id),
    loadLessonExercises(id),
    curriculum ? loadLessonTasks(id) : Promise.resolve(null),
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
    el('p', { className: 'text-muted text-sm section-gap', text: `Topic: ${module.title}` }),
    curriculum ? null : el('p', {
      className: 'alert alert--info section-gap',
      text: 'Run sql/migrations/004_cefr_curriculum.sql to add lesson skills, speaking and writing tasks, Vietnamese examples and collocations.',
    }),
    el('nav', {
      className: 'jump-links section-gap',
      attrs: { 'aria-label': 'Lesson sections' },
      children: [
        ['#lesson-content', 'Content'],
        ['#lesson-files', 'Files'],
        ['#lesson-vocabulary', 'Vocabulary'],
        ['#lesson-grammar', 'Grammar'],
        tasks ? ['#lesson-tasks', 'Speak & write'] : null,
        ['#lesson-exercises', 'Exercises'],
      ].filter(Boolean).map(([target, label]) => jumpLink(target, label)),
    }),
    anchor('lesson-content', lessonForm(lesson, curriculum)),
    anchor('lesson-files', attachmentsSection(lesson, attachmentsResult.data)),
    anchor('lesson-vocabulary', vocabularySection(lesson, course.level_id, vocabulary, curriculum)),
    anchor('lesson-grammar', grammarSection(lesson, course.level_id, grammar)),
    tasks ? anchor('lesson-tasks', tasksSection(lesson, tasks)) : null,
    anchor('lesson-exercises', exercisesSection(lesson, exercises)),
    dangerZone(
      'Delete lesson',
      'This deletes the lesson with its files, vocabulary, grammar, exercises and every student result for them. It cannot be undone.',
      async () => {
        const paths = await lessonFilePaths([lesson.id]);
        const { error } = await supabase.from('lessons').delete().eq('id', lesson.id);
        if (error) throw error;
        await removeFiles(BUCKETS.media, paths);
        window.location.hash = `#course/${course.id}`;
      },
    ),
  );
}

/* The lesson editor is long; these jump within it without touching the
 * hash, which drives routing. */
function jumpLink(target, label) {
  const link = el('a', { className: 'chip', text: label, attrs: { href: target } });
  link.addEventListener('click', (event) => {
    event.preventDefault();
    document.getElementById(target.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  return link;
}

function anchor(id, node) {
  node.id = id;
  node.classList.add('scroll-target');
  return node;
}

function lessonForm(lesson, curriculum) {
  const message = formMessage();
  const title = textInput('title', lesson.title, { maxlength: 160 });
  const skill = curriculum
    ? selectInput('skill', [{ value: '', label: 'Not set' }, ...SKILLS.map((s) => ({ value: s.key, label: s.long }))], lesson.skill)
    : null;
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
      skill ? field('Skill', skill, 'Its stage in the topic. Shown on the path and counted in the student’s progress by skill.') : null,
      field('Short description', description),
      field(
        'Lesson content',
        content,
        'Plain text — reading passages go here too. Leave a blank line between paragraphs.',
      ),
      published.node,
      actions(save),
    ],
  });

  onSubmit(form, save, message, 'Saving…', async () => {
    if (!title.value.trim()) throw invalid('A lesson needs a title.');
    const { error } = await supabase
      .from('lessons')
      .update({
        title: title.value.trim(),
        description: description.value.trim() || null,
        content: content.value.trim() || null,
        is_published: published.input.checked,
        ...(skill ? { skill: skill.value || null } : {}),
      })
      .eq('id', lesson.id);
    if (error) throw error;
    setTitle(title.value.trim());
    return 'Saved.';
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
  attachments.forEach((attachment, index) => {
    list.append(attachmentRow(attachment, index, attachments, message));
  });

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

  onAction(upload, message, 'Uploading…', async () => {
    const chosen = file.files[0];
    if (!chosen) throw invalid('Choose a file first.');

    const mime = normalizedMime(chosen);
    const kind = kindFromMime(mime);
    if (!kind) throw invalid('Upload an image (PNG, JPEG, WebP), a PDF, or audio (MP3, M4A, OGG, WAV, WebM).');
    const problem = validateFile({ type: mime, size: chosen.size }, UPLOAD_LIMITS[kind]);
    if (problem) throw invalid(problem);

    const path = STORAGE_PATH.lesson(lesson.id, storageName(chosen.name));
    const { error: uploadError } = await supabase.storage
      .from(BUCKETS.media)
      .upload(path, uploadBody(chosen, mime), { contentType: mime, upsert: false });
    if (uploadError) throw uploadError;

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
      await removeFiles(BUCKETS.media, [path]);
      throw error;
    }
    await refreshView();
  });

  return el('section', {
    className: 'card stack section',
    children: [
      el('h2', { className: 'section__title', text: 'Files' }),
      el('p', {
        className: 'text-muted text-sm',
        text: 'Images and audio appear inside the lesson; PDFs open separately. Images up to 5 MB, PDFs up to 20 MB, audio up to 50 MB. Only enrolled students can open them.',
      }),
      message,
      list,
      el('div', {
        className: 'upload-box stack',
        children: [field('File', file), field('Title', title), actions(upload)],
      }),
    ],
  });
}

function attachmentRow(attachment, index, attachments, message) {
  const open = smallButton('Open');
  open.addEventListener('click', () => openSigned(BUCKETS.media, attachment.storage_path, message));
  const edit = smallButton('Edit');
  const remove = deleteButton();
  const editor = attachmentEditor(attachment);
  collapsible(`attachment:${attachment.id}`, editor, edit);

  onAction(remove, message, '…', async () => {
    if (!(await confirmDelete(`Delete “${attachment.title || attachment.file_name}”?`, 'The file is removed from the lesson and from storage.'))) return;
    const { error } = await supabase.from('lesson_attachments').delete().eq('id', attachment.id);
    if (error) throw error;
    await removeFiles(BUCKETS.media, [attachment.storage_path]);
    await refreshView();
  });

  const detail = [attachment.title ? attachment.file_name : null, formatBytes(attachment.size_bytes)]
    .filter(Boolean)
    .join(' · ');

  return el('article', {
    className: 'entry',
    children: [
      el('div', {
        className: 'entry__head',
        children: [
          el('span', { className: 'badge', text: KIND_LABEL[attachment.kind] ?? attachment.kind }),
          el('div', {
            className: 'row__body',
            children: [
              el('p', { className: 'row__title', text: attachment.title || attachment.file_name }),
              detail ? el('p', { className: 'row__sub', text: detail }) : null,
            ],
          }),
          ...orderButtons('lesson_attachments', attachments, index, message, 'file'),
        ],
      }),
      actions(open, edit, remove),
      editor,
    ],
  });
}

function attachmentEditor(attachment) {
  const message = formMessage();
  const title = textInput('title', attachment.title, { maxlength: 160 });
  const transcript = attachment.kind === 'audio' ? textArea('transcript', attachment.transcript, 6) : null;
  const save = smallButton('Save', 'primary', { type: 'submit' });

  const form = el('form', {
    className: 'entry__editor stack',
    attrs: { novalidate: true },
    children: [
      message,
      field('Title', title),
      transcript ? field('Transcript', transcript, 'Shown under the audio player for students.') : null,
      actions(save),
    ],
  });

  onSubmit(form, save, message, 'Saving…', async () => {
    const update = { title: title.value.trim() || null };
    if (transcript) update.transcript = transcript.value.trim() || null;
    const { error } = await supabase.from('lesson_attachments').update(update).eq('id', attachment.id);
    if (error) throw error;
    await refreshView();
    return 'Saved.';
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
  const save = smallButton('Save', 'primary', { type: 'submit' });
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
      actions(save),
    ],
  });

  onSubmit(form, save, message, 'Saving…', async () => {
    if (!name.value.trim()) throw invalid('A level needs a name.');
    const { error } = await supabase
      .from('levels')
      .update({ name: name.value.trim(), description: description.value.trim() || null })
      .eq('id', level.id);
    if (error) throw error;
    return `${level.code} saved.`;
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
      actions(create),
    ],
  });

  onSubmit(form, create, message, 'Adding…', async () => {
    if (!name.value.trim()) throw invalid('A level needs a name.');
    const { error } = await supabase.from('levels').insert({
      code: code.value,
      name: name.value.trim(),
      sort_order: CEFR_LEVELS.indexOf(code.value) + 1,
    });
    if (error) throw error;
    await refreshView();
    return null;
  });
  return form;
}

/* --- Students ----------------------------------------------------------- */

function accountBadge(account) {
  if (account.role === 'admin') return el('span', { className: 'badge', text: 'Admin' });
  if (account.status === 'suspended') return el('span', { className: 'badge badge--danger', text: 'Suspended' });
  return el('span', { className: 'badge', text: 'Student' });
}

async function viewStudents(ctx) {
  setTitle('Students');

  const [profiles, enrolments] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, email, full_name, role, status, created_at')
      .order('created_at', { ascending: false }),
    supabase.from('course_enrollments').select('student_id'),
  ]);
  if (profiles.error) throw profiles.error;
  if (enrolments.error) throw enrolments.error;

  const enrolled = new Map();
  for (const row of enrolments.data) enrolled.set(row.student_id, (enrolled.get(row.student_id) ?? 0) + 1);

  const list = el('div', { className: profiles.data.length ? 'list' : 'stack' });
  if (!profiles.data.length) {
    emptyState(list, { title: 'No accounts yet', text: 'Accounts appear here after people register.' });
  }

  for (const account of profiles.data) {
    const courses = enrolled.get(account.id) ?? 0;
    list.append(
      el('a', {
        className: 'row row--interactive',
        attrs: { href: `#student/${account.id}` },
        children: [
          el('div', {
            className: 'row__body',
            children: [
              el('p', { className: 'row__title', text: account.full_name || account.email }),
              el('p', {
                className: 'row__sub',
                text: `${account.email} · ${courses} course${courses === 1 ? '' : 's'} · joined ${formatDate(account.created_at)}`,
              }),
            ],
          }),
          accountBadge(account),
        ],
      }),
    );
  }

  paint(
    ctx,
    intro('Accounts', 'Students'),
    profiles.data.length > 5 ? filterBox(list, { label: 'Search students', placeholder: 'Search by name or email' }) : null,
    list,
  );
}

async function viewStudent(ctx, id) {
  const [profileResult, enrolmentsResult, progressResult, attemptsResult] = await Promise.all([
    supabase.from('profiles').select('id, email, full_name, role, status, created_at').eq('id', id).single(),
    supabase
      .from('course_enrollments')
      .select('enrolled_at, completed_at, courses(id, title, levels(code), course_modules(lessons(id, is_published)))')
      .eq('student_id', id)
      .order('enrolled_at', { ascending: false }),
    supabase
      .from('lesson_progress')
      .select('lesson_id, status, last_viewed_at, completed_at, lessons(title)')
      .eq('student_id', id)
      .order('last_viewed_at', { ascending: false }),
    supabase
      .from('exercise_attempts')
      .select('id, submitted_at, score, max_score, passed, exercises(title, kind)')
      .eq('student_id', id)
      .not('submitted_at', 'is', null)
      .order('submitted_at', { ascending: false })
      .limit(30),
  ]);
  for (const result of [profileResult, enrolmentsResult, progressResult, attemptsResult]) {
    if (result.error) throw result.error;
  }

  const account = profileResult.data;
  setTitle(account.full_name || account.email);

  const completed = new Set(
    progressResult.data.filter((row) => row.status === 'completed').map((row) => row.lesson_id),
  );

  /* Account status */
  const statusMessage = formMessage();
  const isSelf = account.id === me.id;
  const suspended = account.status === 'suspended';
  const toggle = button(suspended ? 'Activate account' : 'Suspend account', suspended ? 'secondary' : 'danger', {
    disabled: isSelf,
    title: isSelf ? 'You cannot suspend your own account' : null,
  });
  onAction(toggle, statusMessage, '…', async () => {
    if (!suspended && !(await confirmDelete(`Suspend ${account.full_name || account.email}?`, 'They are signed out on their next visit and cannot sign in until reactivated.', 'Suspend'))) {
      return;
    }
    const { error } = await supabase
      .from('profiles')
      .update({ status: suspended ? 'active' : 'suspended' })
      .eq('id', account.id);
    if (error) throw error;
    await refreshView();
  });

  /* Enrolments with progress */
  const courses = el('div', { className: 'stack stack--tight' });
  if (!enrolmentsResult.data.length) {
    courses.append(el('p', { className: 'text-muted text-sm', text: 'Not enrolled in any course.' }));
  }
  for (const row of enrolmentsResult.data) {
    if (!row.courses) continue;
    const lessonIds = row.courses.course_modules
      .flatMap((module) => module.lessons)
      .filter((lesson) => lesson.is_published)
      .map((lesson) => lesson.id);
    const done = lessonIds.filter((lessonId) => completed.has(lessonId)).length;
    const pct = percent(done, lessonIds.length);
    const fill = el('div', { className: 'progress__fill' });
    fill.style.width = `${pct}%`;
    courses.append(
      el('div', {
        className: 'card stack stack--tight',
        children: [
          el('div', {
            className: 'module__head',
            children: [
              row.courses.levels ? levelChip(row.courses.levels.code) : null,
              el('a', {
                className: 'row__title module__heading',
                text: row.courses.title,
                attrs: { href: `#course/${row.courses.id}` },
              }),
            ],
          }),
          el('div', { className: 'progress', attrs: { role: 'presentation' }, children: [fill] }),
          el('div', {
            className: 'progress-meta',
            children: [
              el('span', { text: `${done} of ${lessonIds.length} lessons` }),
              el('span', { text: `Enrolled ${formatDate(row.enrolled_at)}` }),
            ],
          }),
        ],
      }),
    );
  }

  /* Results */
  const results = el('div', { className: 'stack stack--tight' });
  if (!attemptsResult.data.length) {
    results.append(el('p', { className: 'text-muted text-sm', text: 'No exercises or tests submitted yet.' }));
  }
  for (const attempt of attemptsResult.data) {
    const pct = attempt.max_score > 0 ? Math.round((attempt.score / attempt.max_score) * 100) : 0;
    results.append(
      el('a', {
        className: 'row row--interactive',
        attrs: { href: `exercise.html?attempt=${attempt.id}`, target: '_blank', rel: 'noopener' },
        children: [
          el('div', {
            className: 'row__body',
            children: [
              el('p', { className: 'row__title', text: attempt.exercises?.title ?? 'Exercise' }),
              el('p', {
                className: 'row__sub',
                text: `${attempt.exercises?.kind === 'test' ? 'Test' : 'Exercise'} · ${formatDate(attempt.submitted_at)} · ${Number(attempt.score)} / ${Number(attempt.max_score)}`,
              }),
            ],
          }),
          el('span', { className: `badge ${attempt.passed ? 'badge--success' : 'badge--danger'}`, text: `${pct}%` }),
        ],
      }),
    );
  }

  /* Recent lessons */
  const recent = el('div', { className: 'stack stack--tight' });
  const recentRows = progressResult.data.slice(0, 8);
  if (!recentRows.length) {
    recent.append(el('p', { className: 'text-muted text-sm', text: 'No lessons opened yet.' }));
  }
  for (const row of recentRows) {
    recent.append(
      el('div', {
        className: 'row',
        children: [
          el('div', {
            className: 'row__body',
            children: [
              el('p', { className: 'row__title', text: row.lessons?.title ?? 'Lesson' }),
              el('p', { className: 'row__sub', text: formatDate(row.last_viewed_at) }),
            ],
          }),
          el('span', {
            className: `badge${row.status === 'completed' ? ' badge--success' : ''}`,
            text: row.status === 'completed' ? 'Completed' : 'In progress',
          }),
        ],
      }),
    );
  }

  paint(
    ctx,
    backLink('#students', 'All students'),
    el('section', {
      className: 'card stack section',
      children: [
        el('div', {
          className: 'module__head',
          children: [
            el('div', {
              className: 'module__heading',
              children: [
                el('h1', { className: 'module__title', text: account.full_name || 'No name given' }),
                el('p', { className: 'text-muted text-sm', text: `${account.email} · joined ${formatDate(account.created_at)}` }),
              ],
            }),
            accountBadge(account),
          ],
        }),
        statusMessage,
        account.role === 'admin' ? null : actions(toggle),
      ],
    }),
    el('div', {
      className: 'stat-row section',
      children: [
        stat(String(enrolmentsResult.data.length), 'Courses'),
        stat(String(completed.size), 'Lessons', 'completed'),
        stat(String(attemptsResult.data.length), 'Attempts', 'submitted'),
      ],
    }),
    el('section', { className: 'section', children: [sectionHead('Courses and progress'), courses] }),
    el('section', { className: 'section', children: [sectionHead('Exercise and test results'), results] }),
    el('section', { className: 'section', children: [sectionHead('Recent lessons'), recent] }),
  );
}
