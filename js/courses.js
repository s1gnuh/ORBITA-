/* ORBITA — course catalogue and course page */

import { supabase, describeError, coverUrl } from './supabase.js';
import { ROUTES, CEFR_LEVELS } from './config.js';
import { requireAuth } from './auth.js';
import { renderNav } from './navigation.js';
import { qs, el, clear, emptyState, setMessage, setBusy, formatDuration, param } from './utils.js';
import { loadProgress, summarise, progressBar, levelChip } from './progress.js';

/* Module and lesson titles in reading order, via the course_outline function
 * (sql/functions.sql), which works before enrolment. */
export async function loadOutline(courseId) {
  const { data, error } = await supabase.rpc('course_outline', { p_course_id: courseId });
  if (error) throw error;

  const modules = [];
  const byId = new Map();
  for (const row of data) {
    let module = byId.get(row.module_id);
    if (!module) {
      module = { id: row.module_id, title: row.module_title, lessons: [] };
      byId.set(row.module_id, module);
      modules.push(module);
    }
    if (row.lesson_id) module.lessons.push({ id: row.lesson_id, title: row.lesson_title, moduleTitle: row.module_title });
  }
  return modules;
}

export function flattenLessons(modules) {
  return modules.flatMap((module) => module.lessons);
}

/* --- Explore ------------------------------------------------------------ */

export async function initExplore() {
  const { session } = await requireAuth();
  renderNav();

  const list = qs('#course-catalogue');
  const filters = qs('#level-filters');

  try {
    const [courses, enrolments] = await Promise.all([
      supabase
        .from('courses')
        .select('id, title, description, cover_path, estimated_minutes, levels(code, name, sort_order)')
        .eq('is_published', true),
      supabase.from('course_enrollments').select('course_id').eq('student_id', session.user.id),
    ]);
    if (courses.error) throw courses.error;
    if (enrolments.error) throw enrolments.error;

    const enrolled = new Set(enrolments.data.map((row) => row.course_id));
    const all = courses.data.sort(
      (a, b) => (a.levels?.sort_order ?? 99) - (b.levels?.sort_order ?? 99) || a.title.localeCompare(b.title),
    );

    if (!all.length) {
      filters.hidden = true;
      emptyState(list, {
        title: 'No courses published yet',
        text: 'Courses appear here as soon as an administrator publishes them.',
      });
      return;
    }

    const counts = new Map();
    for (const course of all) {
      const code = course.levels?.code;
      if (code) counts.set(code, (counts.get(code) ?? 0) + 1);
    }

    let active = CEFR_LEVELS.includes(param('level')) ? param('level') : 'all';

    const render = () => {
      clear(list);
      const shown = active === 'all' ? all : all.filter((course) => course.levels?.code === active);
      if (!shown.length) {
        emptyState(list, { title: `No ${active} courses yet`, text: 'Try another level.' });
        return;
      }
      for (const course of shown) list.append(catalogueCard(course, enrolled.has(course.id)));
    };

    const chips = [['all', `All · ${all.length}`], ...CEFR_LEVELS.filter((c) => counts.has(c)).map((c) => [c, `${c} · ${counts.get(c)}`])];
    clear(filters);
    for (const [value, label] of chips) {
      const chip = el('button', {
        className: 'chip',
        text: label,
        attrs: { type: 'button', 'aria-pressed': String(value === active) },
      });
      chip.addEventListener('click', () => {
        active = value;
        for (const other of filters.children) other.setAttribute('aria-pressed', String(other === chip));
        const url = new URL(window.location.href);
        if (value === 'all') url.searchParams.delete('level');
        else url.searchParams.set('level', value);
        window.history.replaceState(null, '', url);
        render();
      });
      filters.append(chip);
    }

    render();
  } catch (error) {
    clear(list);
    list.append(el('p', { className: 'alert alert--error', text: describeError(error) }));
  }
}

function catalogueCard(course, isEnrolled) {
  const cover = course.cover_path
    ? el('img', {
        className: 'course-card__cover',
        attrs: { src: coverUrl(course.cover_path), alt: '', loading: 'lazy', decoding: 'async' },
      })
    : el('div', {
        className: 'course-card__cover course-card__cover--empty',
        attrs: { 'aria-hidden': 'true' },
        children: [el('span', { text: course.levels?.code ?? '' })],
      });

  return el('a', {
    className: 'card card--interactive course-card',
    attrs: { href: `${ROUTES.course}?id=${course.id}` },
    children: [
      cover,
      el('div', {
        className: 'course-card__body',
        children: [
          el('div', {
            className: 'card__top',
            children: [
              course.levels ? levelChip(course.levels.code) : null,
              isEnrolled ? el('span', { className: 'badge badge--success', text: 'Enrolled' }) : null,
            ],
          }),
          el('h3', { className: 'card__title', text: course.title }),
          course.description ? el('p', { className: 'course-card__desc', text: course.description }) : null,
          course.estimated_minutes
            ? el('p', { className: 'card__meta', text: formatDuration(course.estimated_minutes) })
            : null,
        ],
      }),
    ],
  });
}

/* --- Course page -------------------------------------------------------- */

export async function initCourse() {
  const { session } = await requireAuth();
  renderNav();

  const host = qs('#course');
  const id = param('id');

  try {
    if (!id) throw new Error('No course was specified.');

    const [courseResult, enrolmentResult, modules] = await Promise.all([
      supabase
        .from('courses')
        .select('id, title, description, objectives, cover_path, estimated_minutes, levels(code, name)')
        .eq('id', id)
        .maybeSingle(),
      supabase
        .from('course_enrollments')
        .select('id')
        .eq('course_id', id)
        .eq('student_id', session.user.id)
        .maybeSingle(),
      loadOutline(id),
    ]);
    if (courseResult.error) throw courseResult.error;
    if (enrolmentResult.error) throw enrolmentResult.error;

    const course = courseResult.data;
    if (!course) {
      clear(host);
      emptyState(host, {
        title: 'Course not available',
        text: 'It may have been unpublished. Browse the catalogue for current courses.',
        action: { label: 'Explore courses', href: ROUTES.explore },
      });
      return;
    }

    document.title = `${course.title} · ORBITA`;
    qs('#course-title').textContent = course.title;

    const enrolled = Boolean(enrolmentResult.data);
    const progress = enrolled ? await loadProgress() : new Map();
    renderCourse(host, course, modules, enrolled, progress, session.user.id);
  } catch (error) {
    clear(host);
    host.append(el('p', { className: 'alert alert--error', text: describeError(error) }));
  }
}

function renderCourse(host, course, modules, enrolled, progress, studentId) {
  const lessons = flattenLessons(modules);
  const objectives = (course.objectives ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
  const meta = [
    formatDuration(course.estimated_minutes),
    `${modules.length} module${modules.length === 1 ? '' : 's'}`,
    `${lessons.length} lesson${lessons.length === 1 ? '' : 's'}`,
  ].filter(Boolean).join(' · ');

  clear(host);

  if (course.cover_path) {
    host.append(el('img', { className: 'course-hero', attrs: { src: coverUrl(course.cover_path), alt: '' } }));
  }

  host.append(
    el('div', {
      className: 'page-intro',
      children: [
        course.levels
          ? el('div', {
              className: 'card__top',
              children: [levelChip(course.levels.code), el('span', { className: 'text-muted text-sm', text: course.levels.name })],
            })
          : null,
        el('h1', { className: 'page-intro__title', text: course.title }),
        course.description ? el('p', { className: 'page-intro__lead', text: course.description }) : null,
        el('p', { className: 'card__meta', text: meta }),
      ],
    }),
  );

  host.append(enrolled ? progressPanel(course, lessons, progress) : enrolPanel(course, studentId, lessons));

  if (objectives.length) {
    host.append(
      el('section', {
        className: 'section',
        children: [
          el('h2', { className: 'section__title section__title--spaced', text: 'What you will learn' }),
          el('ul', {
            className: 'objectives',
            attrs: { role: 'list' },
            children: objectives.map((text) => el('li', { text })),
          }),
        ],
      }),
    );
  }

  host.append(
    el('section', {
      className: 'section',
      children: [
        el('h2', { className: 'section__title section__title--spaced', text: 'Course outline' }),
        modules.length
          ? el('div', { className: 'stack', children: modules.map((m, i) => outlineModule(m, i, enrolled, progress)) })
          : el('p', { className: 'text-muted', text: 'The outline for this course is still being written.' }),
      ],
    }),
  );
}

function enrolPanel(course, studentId, lessons) {
  const message = el('p', { className: 'alert', attrs: { hidden: true, role: 'status' } });
  const button = el('button', { className: 'btn btn--primary btn--block', text: 'Enrol in this course', attrs: { type: 'button' } });

  button.addEventListener('click', async () => {
    setMessage(message, '');
    setBusy(button, true, 'Enrolling…');
    const { error } = await supabase.from('course_enrollments').insert({ student_id: studentId, course_id: course.id });
    if (error && error.code !== '23505') {
      setBusy(button, false);
      setMessage(message, describeError(error));
      return;
    }
    window.location.replace(lessons.length ? `${ROUTES.lesson}?id=${lessons[0].id}` : window.location.href);
  });

  return el('section', {
    className: 'card stack section',
    children: [
      el('p', { className: 'text-muted', text: 'Enrol to open the lessons, track your progress and take the exercises.' }),
      message,
      button,
    ],
  });
}

function progressPanel(course, lessons, progress) {
  const { done, total, pct, next } = summarise(lessons, progress);
  const target = next ?? lessons[0];
  const finished = total > 0 && done === total;

  return el('section', {
    className: 'card stack section',
    children: [
      progressBar(pct, 'Course progress'),
      el('div', {
        className: 'progress-meta',
        children: [el('span', { text: `${done} of ${total} lessons complete` }), el('span', { text: `${pct}%` })],
      }),
      target
        ? el('a', {
            className: 'btn btn--primary btn--block',
            text: finished ? 'Review from the start' : done ? `Continue: ${target.title}` : 'Start the first lesson',
            attrs: { href: `${ROUTES.lesson}?id=${target.id}` },
          })
        : null,
      el('a', {
        className: 'btn btn--secondary btn--block',
        text: 'Practise this course’s vocabulary',
        attrs: { href: `${ROUTES.vocabulary}?course=${course.id}` },
      }),
    ],
  });
}

function outlineModule(module, index, enrolled, progress) {
  const items = module.lessons.map((lesson, lessonIndex) => {
    const status = progress.get(lesson.id)?.status;
    const dot = el('span', {
      className: `status-dot${status === 'completed' ? ' status-dot--done' : status ? ' status-dot--open' : ''}`,
      attrs: { 'aria-hidden': 'true' },
    });
    const label = status === 'completed' ? 'Completed' : status ? 'In progress' : null;
    const body = el('span', {
      className: 'row__body',
      children: [
        el('span', { className: 'row__title', text: lesson.title }),
        el('span', { className: 'row__sub', text: label ? `Lesson ${lessonIndex + 1} · ${label}` : `Lesson ${lessonIndex + 1}` }),
      ],
    });
    return el('li', {
      children: [
        enrolled
          ? el('a', {
              className: 'outline__lesson outline__lesson--link',
              attrs: { href: `${ROUTES.lesson}?id=${lesson.id}` },
              children: [dot, body],
            })
          : el('div', { className: 'outline__lesson', children: [dot, body] }),
      ],
    });
  });

  return el('article', {
    className: 'outline',
    children: [
      el('p', { className: 'module__eyebrow', text: `Module ${index + 1}` }),
      el('h3', { className: 'outline__title', text: module.title }),
      items.length
        ? el('ol', { className: 'outline__lessons', attrs: { role: 'list' }, children: items })
        : el('p', { className: 'text-subtle text-sm', text: 'Lessons coming soon.' }),
    ],
  });
}
