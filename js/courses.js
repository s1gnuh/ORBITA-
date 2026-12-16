/* ORBITA — course catalogue and course page */

import { supabase, describeError } from './supabase.js';
import { ROUTES, CEFR_LEVELS } from './config.js';
import { requireAuth } from './auth.js';
import { renderNav, icon } from './navigation.js';
import { qs, el, clear, emptyState, setMessage, setBusy, formatDuration, param } from './utils.js';
import { debounce } from './ui.js';
import { loadProgress, summarise, progressBar, levelChip, courseCover } from './progress.js';
import { renderPath } from './path.js';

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
  const search = qs('#course-search');
  const status = qs('#catalogue-status');

  /* The student's path comes first; the full catalogue follows it. */
  renderPath(qs('#path'), session.user.id).then(() => {
    /* No path (curriculum not installed): the catalogue is the page, so its
     * heading becomes the page's h1. */
    const heading = qs('#catalogue-intro .page-intro__title');
    if (qs('#path').hidden && heading?.tagName === 'H2') {
      heading.replaceWith(el('h1', { className: heading.className, text: heading.textContent }));
    }
  });

  try {
    const [courses, enrolments, counts] = await Promise.all([
      supabase
        .from('courses')
        .select('id, title, description, cover_path, estimated_minutes, levels(code, name, sort_order)')
        .eq('is_published', true),
      supabase.from('course_enrollments').select('course_id').eq('student_id', session.user.id),
      /* sql/migrations/002: until it is run the call fails and the cards
       * simply leave the lesson count off. */
      supabase.rpc('course_lesson_counts'),
    ]);
    if (courses.error) throw courses.error;
    if (enrolments.error) throw enrolments.error;

    const enrolled = new Set(enrolments.data.map((row) => row.course_id));
    const lessonCounts = new Map((counts.error ? [] : counts.data ?? []).map((row) => [row.course_id, row.lessons]));
    const all = courses.data.sort(
      (a, b) => (a.levels?.sort_order ?? 99) - (b.levels?.sort_order ?? 99) || a.title.localeCompare(b.title),
    );

    if (!all.length) {
      filters.hidden = true;
      search.closest('.search').hidden = true;
      emptyState(list, {
        title: 'No chapters published yet',
        text: 'Chapters appear here as soon as an administrator publishes them.',
      });
      return;
    }

    const perLevel = new Map();
    for (const course of all) {
      const code = course.levels?.code;
      if (code) perLevel.set(code, (perLevel.get(code) ?? 0) + 1);
    }

    let active = CEFR_LEVELS.includes(param('level')) ? param('level') : 'all';
    let query = '';

    /* Matches title, description and level, ignoring case and accents. */
    const fold = (text) => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const matches = (course) => {
      if (!query) return true;
      const haystack = fold(`${course.title} ${course.description ?? ''} ${course.levels?.code ?? ''} ${course.levels?.name ?? ''}`);
      return query.split(/\s+/).every((word) => haystack.includes(word));
    };

    const render = () => {
      clear(list);
      const shown = all.filter((course) => (active === 'all' || course.levels?.code === active) && matches(course));
      status.textContent = `${shown.length} chapter${shown.length === 1 ? '' : 's'} shown`;
      if (!shown.length) {
        emptyState(list, query
          ? { title: 'No chapters match your search', text: 'Try a different word, or clear the search to see every chapter.' }
          : { title: `No ${active} chapters yet`, text: 'Try another level.' });
        return;
      }
      for (const course of shown) list.append(catalogueCard(course, enrolled.has(course.id), lessonCounts.get(course.id)));
    };

    search.addEventListener('input', debounce(() => {
      query = fold(search.value.trim());
      render();
    }, 180));

    const chips = [['all', `All · ${all.length}`], ...CEFR_LEVELS.filter((c) => perLevel.has(c)).map((c) => [c, `${c} · ${perLevel.get(c)}`])];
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

function catalogueCard(course, isEnrolled, lessonCount) {
  const meta = [
    Number.isInteger(lessonCount) ? `${lessonCount} lesson${lessonCount === 1 ? '' : 's'}` : null,
    formatDuration(course.estimated_minutes),
  ].filter(Boolean).join(' · ');
  return el('a', {
    className: 'card card--interactive course-card',
    attrs: { href: `${ROUTES.course}?id=${course.id}` },
    children: [
      courseCover(course, 'course-card__cover'),
      el('div', {
        className: 'course-card__overlay',
        children: [
          course.levels && course.cover_path ? levelChip(course.levels.code) : el('span'),
          isEnrolled ? el('span', { className: 'badge badge--success', text: 'Enrolled' }) : null,
        ],
      }),
      el('div', {
        className: 'course-card__body',
        children: [
          el('h3', { className: 'card__title', text: course.title }),
          course.description ? el('p', { className: 'course-card__desc', text: course.description }) : null,
          meta ? el('p', { className: 'card__meta', text: meta }) : null,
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
        title: 'Chapter not available',
        text: 'It may have been unpublished. Your path in Explore shows the current chapters.',
        action: { label: 'Open your path', href: ROUTES.explore },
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
  /* The lesson the student should open next; its module starts expanded. */
  const upNext = enrolled ? summarise(lessons, progress).next?.id ?? null : null;
  const objectives = (course.objectives ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
  const meta = [
    formatDuration(course.estimated_minutes),
    `${modules.length} topic${modules.length === 1 ? '' : 's'}`,
    `${lessons.length} lesson${lessons.length === 1 ? '' : 's'}`,
  ].filter(Boolean).join(' · ');

  clear(host);

  host.append(courseCover(course, 'course-hero'));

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
        el('h2', { className: 'section__title section__title--spaced', text: 'Topics' }),
        modules.length
          ? el('div', { className: 'outline-group', children: modules.map((m, i) => outlineModule(m, i, enrolled, progress, upNext, modules.length)) })
          : el('p', { className: 'text-muted', text: 'The topics for this chapter are still being written.' }),
      ],
    }),
  );
}

function enrolPanel(course, studentId, lessons) {
  const message = el('p', { className: 'alert', attrs: { hidden: true, role: 'status' } });
  const button = el('button', { className: 'btn btn--primary btn--block', text: 'Enrol in this chapter', attrs: { type: 'button' } });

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
      progressBar(pct, 'Chapter progress'),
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
        text: 'Practise this chapter’s vocabulary',
        attrs: { href: `${ROUTES.vocabulary}?course=${course.id}` },
      }),
    ],
  });
}

/* A module is an expandable section. Lessons show their number, a tick
 * once complete, and "Up next" for the one to open now. Before enrolment
 * the titles are visible but not links: enrolling is what opens them. */
function outlineModule(module, index, enrolled, progress, upNext, moduleCount) {
  const done = module.lessons.filter((lesson) => progress.get(lesson.id)?.status === 'completed').length;
  const holdsNext = module.lessons.some((lesson) => lesson.id === upNext);
  const open = moduleCount <= 2 || holdsNext || (!upNext && index === 0);

  const items = module.lessons.map((lesson, lessonIndex) => {
    const status = progress.get(lesson.id)?.status;
    const isNext = lesson.id === upNext;
    const step = el('span', {
      className: `step${status === 'completed' ? ' step--done' : isNext ? ' step--current' : status ? ' step--open' : ''}`,
      attrs: { 'aria-hidden': 'true' },
      children: [status === 'completed' ? icon('check') : document.createTextNode(String(lessonIndex + 1))],
    });
    const label = status === 'completed' ? 'Completed' : isNext ? 'Up next' : status ? 'In progress' : null;
    const body = el('span', {
      className: 'row__body',
      children: [
        el('span', { className: 'row__title', text: lesson.title }),
        el('span', {
          className: `row__sub${isNext ? ' row__sub--accent' : ''}`,
          text: label ? `Lesson ${lessonIndex + 1} · ${label}` : `Lesson ${lessonIndex + 1}`,
        }),
      ],
    });
    return el('li', {
      children: [
        enrolled
          ? el('a', {
              className: `outline__lesson outline__lesson--link${isNext ? ' is-next' : ''}`,
              attrs: { href: `${ROUTES.lesson}?id=${lesson.id}`, ...(isNext ? { 'aria-current': 'step' } : {}) },
              children: [step, body, el('span', { className: 'row__chevron', text: '›', attrs: { 'aria-hidden': 'true' } })],
            })
          : el('div', { className: 'outline__lesson', children: [step, body] }),
      ],
    });
  });

  const count = module.lessons.length;
  return el('details', {
    className: 'outline',
    attrs: { open },
    children: [
      el('summary', {
        className: 'outline__summary',
        children: [
          el('span', {
            className: 'outline__heading',
            children: [
              el('span', { className: 'module__eyebrow', text: `Topic ${index + 1}` }),
              el('span', { className: 'outline__title', text: module.title }),
              el('span', {
                className: 'outline__meta',
                text: enrolled && count ? `${done} of ${count} lessons complete` : `${count} lesson${count === 1 ? '' : 's'}`,
              }),
            ],
          }),
          el('span', { className: 'outline__toggle', attrs: { 'aria-hidden': 'true' }, children: [icon('chevron')] }),
        ],
      }),
      items.length
        ? el('ol', { className: 'list outline__lessons', attrs: { role: 'list' }, children: items })
        : el('p', { className: 'text-subtle text-sm outline__empty', text: 'Lessons coming soon.' }),
    ],
  });
}
