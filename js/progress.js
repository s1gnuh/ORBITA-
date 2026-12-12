/* ORBITA — progress, Home and My Learning
 *
 * Progress is derived, never stored as a number: a course's completion is the
 * share of its published lessons the student has marked complete. Unpublishing
 * a lesson therefore changes the percentage, which is the honest answer.
 */

import { supabase, describeError, coverUrl } from './supabase.js';
import { ROUTES } from './config.js';
import { requireAuth, isAdmin } from './auth.js';
import { renderNav, icon } from './navigation.js';
import { qs, el, clear, emptyState, formatDate, percent } from './utils.js';
import { endOfToday } from './srs.js';

/* --- Data --------------------------------------------------------------- */

/* Enrolled courses with their published lessons in reading order. RLS hides
 * unpublished lessons from students, so no filter is needed here. */
export async function loadEnrolledCourses() {
  const { data, error } = await supabase
    .from('course_enrollments')
    .select(`
      enrolled_at,
      courses (
        id, title, description, cover_path, estimated_minutes, is_published,
        levels ( code ),
        course_modules ( id, title, sort_order, created_at,
          lessons ( id, title, sort_order, created_at, is_published ) )
      )`)
    .order('enrolled_at', { ascending: false });
  if (error) throw error;

  return data
    .filter((row) => row.courses)
    .map((row) => {
      const modules = [...row.courses.course_modules].sort(byOrder);
      const lessons = modules.flatMap((module) =>
        [...module.lessons]
          .filter((lesson) => lesson.is_published)
          .sort(byOrder)
          .map((lesson) => ({ ...lesson, moduleTitle: module.title })),
      );
      return { ...row.courses, enrolledAt: row.enrolled_at, lessons };
    });
}

function byOrder(a, b) {
  return a.sort_order - b.sort_order || String(a.created_at).localeCompare(String(b.created_at));
}

/* lesson id -> { status, last_viewed_at, completed_at } for the current user. */
export async function loadProgress() {
  const { data, error } = await supabase
    .from('lesson_progress')
    .select('lesson_id, status, last_viewed_at, completed_at');
  if (error) throw error;
  return new Map(data.map((row) => [row.lesson_id, row]));
}

export function summarise(lessons, progress) {
  const done = lessons.filter((lesson) => progress.get(lesson.id)?.status === 'completed').length;
  const next = lessons.find((lesson) => progress.get(lesson.id)?.status !== 'completed') ?? null;
  return { done, total: lessons.length, pct: percent(done, lessons.length), next };
}

/* Opening a lesson records it as viewed without ever undoing a completion. */
export async function recordLessonView(studentId, lessonId) {
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from('lesson_progress')
    .select('id')
    .eq('lesson_id', lessonId)
    .maybeSingle();
  if (error) throw error;

  const result = data
    ? await supabase.from('lesson_progress').update({ last_viewed_at: now }).eq('id', data.id)
    : await supabase
        .from('lesson_progress')
        .insert({ student_id: studentId, lesson_id: lessonId, status: 'in_progress', last_viewed_at: now });
  if (result.error) throw result.error;
}

export async function setLessonComplete(studentId, lessonId, complete) {
  const now = new Date().toISOString();
  const { error } = await supabase.from('lesson_progress').upsert(
    {
      student_id: studentId,
      lesson_id: lessonId,
      status: complete ? 'completed' : 'in_progress',
      completed_at: complete ? now : null,
      last_viewed_at: now,
    },
    { onConflict: 'student_id,lesson_id' },
  );
  if (error) throw error;
}

/* --- Shared rendering --------------------------------------------------- */

export function progressBar(pct, label) {
  const fill = el('div', { className: 'progress__fill' });
  fill.style.width = `${pct}%`;
  return el('div', {
    className: 'progress',
    attrs: { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct, 'aria-label': label },
    children: [fill],
  });
}

export function levelChip(code) {
  return el('span', { className: 'level-chip', text: code, attrs: { 'data-level': code } });
}

/* The course's cover image, or cover art in its level's colour when it has
 * none. */
export function courseCover(course, className) {
  const code = course.levels?.code ?? '';
  if (course.cover_path) {
    return el('img', {
      className,
      attrs: { src: coverUrl(course.cover_path), alt: '', loading: 'lazy', decoding: 'async' },
    });
  }
  return el('div', {
    className: `${className} cover-art`,
    attrs: { 'aria-hidden': 'true', 'data-level': code },
    text: code,
  });
}

function courseProgressCard(course, progress) {
  const { done, total, pct, next } = summarise(course.lessons, progress);
  const target = next ?? course.lessons[0];
  const finished = total > 0 && done === total;

  return el('article', {
    className: 'card course-tile',
    children: [
      el('a', {
        className: 'course-tile__head',
        attrs: { href: `${ROUTES.course}?id=${course.id}` },
        children: [
          courseCover(course, 'cover-art--thumb'),
          el('span', {
            className: 'course-tile__body',
            children: [
              el('span', {
                className: 'card__top',
                children: [
                  /* Cover art already shows the level. */
                  course.levels && course.cover_path ? levelChip(course.levels.code) : null,
                  finished ? el('span', { className: 'badge badge--success', text: 'Completed' }) : null,
                ],
              }),
              el('span', { className: 'course-tile__title', text: course.title }),
            ],
          }),
        ],
      }),
      progressBar(pct, `${course.title} progress`),
      el('div', {
        className: 'course-tile__foot',
        children: [
          el('div', {
            className: 'progress-meta',
            children: [
              el('span', { text: total ? `${done} of ${total} lessons` : 'No lessons published yet' }),
              el('span', { text: `${pct}%` }),
            ],
          }),
          target
            ? el('a', {
                className: `btn ${finished ? 'btn--secondary' : 'btn--primary'} btn--sm`,
                text: finished ? 'Review' : done ? 'Continue' : 'Start',
                attrs: { href: `${ROUTES.lesson}?id=${target.id}` },
              })
            : null,
        ],
      }),
    ],
  });
}

function rowIcon(name, modifier) {
  return el('span', { className: `row__icon${modifier ? ` row__icon--${modifier}` : ''}`, children: [icon(name)] });
}

function list(children) {
  return el('div', { className: 'list', children });
}

function lessonLink(lessonId, title, sub, badge, iconName = 'learning') {
  return el('a', {
    className: 'row row--interactive',
    attrs: { href: `${ROUTES.lesson}?id=${lessonId}` },
    children: [
      iconName === 'check' ? rowIcon('check', 'done') : rowIcon(iconName),
      el('div', {
        className: 'row__body',
        children: [el('p', { className: 'row__title', text: title }), sub ? el('p', { className: 'row__sub', text: sub }) : null],
      }),
      badge ?? null,
      el('span', { className: 'row__chevron', text: '›', attrs: { 'aria-hidden': 'true' } }),
    ],
  });
}

function resultRow(attempt) {
  const pct = attempt.max_score > 0 ? Math.round((attempt.score / attempt.max_score) * 100) : 0;
  return el('a', {
    className: 'row row--interactive',
    attrs: { href: `${ROUTES.exercise}?attempt=${attempt.id}` },
    children: [
      el('div', {
        className: 'row__body',
        children: [
          el('p', { className: 'row__title', text: attempt.exercises?.title ?? 'Exercise' }),
          el('p', {
            className: 'row__sub',
            text: `${attempt.exercises?.kind === 'test' ? 'Test' : 'Exercise'} · ${formatDate(attempt.submitted_at)}`,
          }),
        ],
      }),
      el('span', { className: `badge ${attempt.passed ? 'badge--success' : 'badge--danger'}`, text: `${pct}%` }),
    ],
  });
}

function section(title, body, link) {
  return el('section', {
    className: 'section',
    children: [
      el('div', {
        className: 'section__head',
        children: [
          el('h2', { className: 'section__title', text: title }),
          link ? el('a', { className: 'section__link', text: link.label, attrs: { href: link.href } }) : null,
        ],
      }),
      body,
    ],
  });
}

/* --- Home --------------------------------------------------------------- */

export async function initDashboard() {
  const { profile } = await requireAuth();
  renderNav();

  const name = profile.full_name?.split(' ')[0] || 'there';
  const hour = new Date().getHours();
  const part = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  qs('#greeting').textContent = `${part}, ${name}`;
  qs('#today').textContent = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  qs('#admin-entry').hidden = !isAdmin(profile);

  const host = qs('#dashboard');
  try {
    const [courses, progress, recent, attempts] = await Promise.all([
      loadEnrolledCourses(),
      loadProgress(),
      supabase
        .from('lesson_progress')
        .select('lesson_id, status, last_viewed_at, completed_at, lessons(title, course_modules(courses(title)))')
        .order('last_viewed_at', { ascending: false })
        .limit(20),
      supabase
        .from('exercise_attempts')
        .select('id, submitted_at, score, max_score, passed, exercises(title, kind)')
        .not('submitted_at', 'is', null)
        .order('submitted_at', { ascending: false })
        .limit(5),
    ]);
    if (recent.error) throw recent.error;
    if (attempts.error) throw attempts.error;

    clear(host);

    if (!courses.length) {
      const empty = el('div');
      emptyState(empty, {
        title: 'Nothing in your orbit yet',
        text: 'Browse the course catalogue and enrol in the level that fits you.',
        action: { label: 'Explore courses', href: ROUTES.explore },
      });
      host.append(empty);
      return;
    }

    /* Continue learning: the lesson most recently opened but not finished,
     * otherwise the next lesson of the most recently joined course. */
    const visible = recent.data.filter((row) => row.lessons);
    const open = visible.find((row) => row.status !== 'completed');
    let continueCard = null;
    if (open) {
      continueCard = continueBlock(open.lesson_id, open.lessons.title, open.lessons.course_modules?.courses?.title);
    } else {
      const withNext = courses.map((course) => ({ course, next: summarise(course.lessons, progress).next })).find((c) => c.next);
      if (withNext) continueCard = continueBlock(withNext.next.id, withNext.next.title, withNext.course.title);
    }
    if (continueCard) host.append(continueCard);

    host.append(
      section(
        'Your courses',
        el('div', { className: 'stack card-grid', children: courses.slice(0, 4).map((c) => courseProgressCard(c, progress)) }),
        courses.length > 4 ? { label: 'All courses', href: ROUTES.myLearning } : null,
      ),
    );

    const recentRows = visible.slice(0, 5);
    if (recentRows.length) {
      host.append(
        section(
          'Recently opened',
          list(
            recentRows.map((row) =>
              lessonLink(
                row.lesson_id,
                row.lessons.title,
                `${row.lessons.course_modules?.courses?.title ?? ''} · ${formatDate(row.last_viewed_at)}`,
                null,
                row.status === 'completed' ? 'check' : 'learning',
              ),
            ),
          ),
        ),
      );
    }

    /* Counted against the published lessons of enrolled courses, so a lesson
     * that was later unpublished does not inflate the number. */
    const lessonTitles = new Map(courses.flatMap((course) => course.lessons.map((l) => [l.id, l.title])));
    const completed = [...progress.values()].filter(
      (row) => row.status === 'completed' && lessonTitles.has(row.lesson_id),
    );
    const latestCompleted = [...completed]
      .sort((a, b) => String(b.completed_at).localeCompare(String(a.completed_at)))
      .slice(0, 3);
    host.append(
      section(
        `Completed lessons · ${completed.length}`,
        latestCompleted.length
          ? list(
              latestCompleted.map((row) =>
                lessonLink(row.lesson_id, lessonTitles.get(row.lesson_id), `Completed ${formatDate(row.completed_at)}`, null, 'check'),
              ),
            )
          : el('p', { className: 'text-muted text-sm', text: 'Mark a lesson complete when you finish it and it will show here.' }),
      ),
    );

    host.append(
      section(
        'Latest results',
        attempts.data.length
          ? list(attempts.data.map(resultRow))
          : el('p', { className: 'text-muted text-sm', text: 'Exercise and test scores will appear here.' }),
      ),
    );
  } catch (error) {
    clear(host);
    host.append(el('p', { className: 'alert alert--error', text: describeError(error) }));
  }
}

function continueBlock(lessonId, lessonTitle, courseTitle) {
  return el('a', {
    className: 'continue-card section',
    attrs: { href: `${ROUTES.lesson}?id=${lessonId}`, 'aria-label': `Continue learning: ${lessonTitle}` },
    children: [
      el('span', {
        className: 'continue-card__text',
        children: [
          el('span', { className: 'continue-card__eyebrow', text: 'Continue learning' }),
          el('span', { className: 'continue-card__title', text: lessonTitle }),
          courseTitle ? el('span', { className: 'continue-card__sub', text: courseTitle }) : null,
        ],
      }),
      el('span', { className: 'continue-card__play', children: [icon('play')] }),
    ],
  });
}

/* --- My Learning -------------------------------------------------------- */

export async function initMyLearning() {
  await requireAuth();
  renderNav();

  const host = qs('#my-learning');
  try {
    const [courses, progress, bookmarks, vocabulary, started, due] = await Promise.all([
      loadEnrolledCourses(),
      loadProgress(),
      supabase
        .from('bookmarks')
        .select('lesson_id, created_at, lessons(title, course_modules(courses(title)))')
        .order('created_at', { ascending: false }),
      supabase.from('vocabulary').select('id', { count: 'exact', head: true }).not('lesson_id', 'is', null),
      supabase.from('vocabulary_progress').select('id', { count: 'exact', head: true }).neq('state', 'new'),
      /* Same rule as the flashcard deck: reviews are due by the day. */
      supabase
        .from('vocabulary_progress')
        .select('id', { count: 'exact', head: true })
        .neq('state', 'new')
        .lte('due_at', endOfToday().toISOString()),
    ]);
    for (const result of [bookmarks, vocabulary, started, due]) if (result.error) throw result.error;

    clear(host);

    if (!courses.length) {
      const empty = el('div');
      emptyState(empty, {
        title: 'You have not enrolled yet',
        text: 'Everything you enrol in will be collected here.',
        action: { label: 'Explore courses', href: ROUTES.explore },
      });
      host.append(empty);
      return;
    }

    host.append(
      section(
        'Courses',
        el('div', { className: 'stack card-grid', children: courses.map((c) => courseProgressCard(c, progress)) }),
      ),
    );

    const words = vocabulary.count ?? 0;
    const fresh = Math.max(0, words - (started.count ?? 0));
    const dueNow = due.count ?? 0;
    host.append(
      section(
        'Vocabulary',
        list([el('a', {
          className: 'row row--interactive',
          attrs: { href: ROUTES.vocabulary },
          children: [
            rowIcon('cards'),
            el('div', {
              className: 'row__body',
              children: [
                el('p', { className: 'row__title', text: 'Flashcards' }),
                el('p', {
                  className: 'row__sub',
                  text: words
                    ? `${dueNow} due today · ${fresh} new · ${words} cards in total`
                    : 'Words from your lessons will appear here',
                }),
              ],
            }),
            el('span', { className: 'row__chevron', text: '›', attrs: { 'aria-hidden': 'true' } }),
          ],
        })]),
      ),
    );

    const saved = bookmarks.data.filter((row) => row.lessons);
    host.append(
      section(
        'Bookmarked lessons',
        saved.length
          ? list(
              saved.map((row) =>
                lessonLink(row.lesson_id, row.lessons.title, row.lessons.course_modules?.courses?.title, null, 'bookmark'),
              ),
            )
          : el('p', { className: 'text-muted text-sm', text: 'Bookmark a lesson to keep it here.' }),
      ),
    );
  } catch (error) {
    clear(host);
    host.append(el('p', { className: 'alert alert--error', text: describeError(error) }));
  }
}
