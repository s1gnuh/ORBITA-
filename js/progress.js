/* ORBITA — progress, Home and My Learning
 *
 * Progress is derived, never stored as a number: a course's completion is the
 * share of its published lessons the student has marked complete. Unpublishing
 * a lesson therefore changes the percentage, which is the honest answer.
 */

import { supabase, describeError, coverUrl } from './supabase.js';
import { ROUTES } from './config.js';
import { requireAuth } from './auth.js';
import { renderNav, icon } from './navigation.js';
import { qs, el, clear, emptyState, formatDate, percent, chevron, scorePct, byOrder } from './utils.js';
import { endOfToday } from './srs.js';
import { loadStats, orbitFor, badges, badgeTile, weekStrip, countUp } from './gamify.js';
import { loadPath, skillBars, curriculumReady } from './path.js';
import { skillScores } from './skills.js';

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

export function courseProgressCard(course, progress) {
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
                  finished ? el('span', { className: 'badge badge--success', text: 'Đã hoàn thành' }) : null,
                ],
              }),
              el('span', { className: 'course-tile__title', text: course.title }),
            ],
          }),
        ],
      }),
      progressBar(pct, `Tiến độ ${course.title}`),
      el('div', {
        className: 'course-tile__foot',
        children: [
          el('div', {
            className: 'progress-meta',
            children: [
              el('span', { text: total ? `${done}/${total} bài học` : 'Chưa có bài học nào được xuất bản' }),
              el('span', { text: `${pct}%` }),
            ],
          }),
          target
            ? el('a', {
                className: `btn ${finished ? 'btn--secondary' : 'btn--primary'} btn--sm`,
                text: finished ? 'Xem lại' : done ? 'Tiếp tục' : 'Bắt đầu',
                attrs: { href: `${ROUTES.lesson}?id=${target.id}` },
              })
            : null,
        ],
      }),
    ],
  });
}

export function rowIcon(name, modifier) {
  return el('span', { className: `row__icon${modifier ? ` row__icon--${modifier}` : ''}`, children: [icon(name)] });
}

export function list(children) {
  return el('div', { className: 'list', children });
}

export function lessonLink(lessonId, title, sub, badge, iconName = 'learning') {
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
      chevron(),
    ],
  });
}

export function resultRow(attempt) {
  const pct = scorePct(attempt.score, attempt.max_score);
  return el('a', {
    className: 'row row--interactive',
    attrs: { href: `${ROUTES.exercise}?attempt=${attempt.id}` },
    children: [
      el('div', {
        className: 'row__body',
        children: [
          el('p', { className: 'row__title', text: attempt.exercises?.title ?? 'Bài tập' }),
          el('p', {
            className: 'row__sub',
            text: `${attempt.exercises?.kind === 'test' ? 'Bài kiểm tra' : 'Bài tập'} · ${formatDate(attempt.submitted_at)}`,
          }),
        ],
      }),
      el('span', { className: `badge ${attempt.passed ? 'badge--success' : 'badge--danger'}`, text: `${pct}%` }),
    ],
  });
}

export function section(title, body, link) {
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

/* --- Home lives in js/home.js; this card is shared with it. ---------- */

export function continueBlock(lessonId, lessonTitle, courseTitle) {
  return el('a', {
    className: 'continue-card section',
    attrs: { href: `${ROUTES.lesson}?id=${lessonId}`, 'aria-label': `Tiếp tục học: ${lessonTitle}` },
    children: [
      el('span', {
        className: 'continue-card__text',
        children: [
          el('span', { className: 'continue-card__eyebrow', text: 'Tiếp tục học' }),
          el('span', { className: 'continue-card__title', text: lessonTitle }),
          courseTitle ? el('span', { className: 'continue-card__sub', text: courseTitle }) : null,
        ],
      }),
      el('span', { className: 'continue-card__play', children: [icon('play')] }),
    ],
  });
}

/* --- My Learning -------------------------------------------------------- */

/* The student's submitted attempts with the skill of each exercise's lesson,
 * newest first; null when that cannot be read (no migration 004, or an error). */
async function skillResults() {
  try {
    if (!(await curriculumReady())) return null;
    const { data, error } = await supabase
      .from('exercise_attempts')
      .select('exercise_id, score, max_score, submitted_at, exercises(lessons(skill))')
      .not('submitted_at', 'is', null)
      .order('submitted_at', { ascending: false })
      .limit(300);
    return error ? null : data;
  } catch {
    return null;
  }
}

function skillScoreCard(scores) {
  const weak = scores.filter((s) => s.weak);
  return el('div', {
    className: 'stack',
    children: [
      weak.length
        ? el('p', { className: 'alert alert--info', text: `Nên luyện thêm: ${weak.map((s) => `${s.label} (${s.pct}%)`).join(', ')}. Làm lại các câu sai trong phần xem lại kết quả để cải thiện.` })
        : el('p', { className: 'alert alert--success', text: 'Điểm các kỹ năng đều ổn. Cứ giữ nhịp học đều nhé.' }),
      list(scores.map((s) => el('div', {
        className: 'row',
        children: [
          rowIcon(s.icon),
          el('div', {
            className: 'row__body',
            children: [
              el('p', { className: 'row__title', text: s.label }),
              el('p', { className: 'row__sub', text: `Trung bình ${s.exercises} bài tập, lấy lần làm gần nhất` }),
            ],
          }),
          el('span', { className: `badge ${s.weak ? 'badge--warning' : 'badge--success'}`, text: `${s.pct}%` }),
        ],
      }))),
    ],
  });
}

export async function initMyLearning() {
  const { profile } = await requireAuth();
  renderNav();

  const host = qs('#my-learning');
  try {
    const [courses, progress, bookmarks, vocabulary, started, due, stats, path, attempts] = await Promise.all([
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
      loadStats(profile.id),
      /* The path is optional here: without migration 004, or on any error, the
         skills card is simply left out. */
      loadPath().catch(() => null),
      /* Results by skill need the lesson's skill column (migration 004) too. */
      skillResults(),
    ]);
    for (const result of [bookmarks, vocabulary, started, due]) if (result.error) throw result.error;

    clear(host);
    if (stats) host.append(...progressSections(stats));
    const skills = path?.level ? skillBars(path.skills) : null;
    if (skills) {
      host.append(section(`Kỹ năng · ${path.level.code}`, el('div', { className: 'card', children: [skills] }), { label: 'Lộ trình của bạn', href: ROUTES.explore }));
    }
    const scores = skillScores(attempts);
    if (scores.length) host.append(section('Điểm bài tập theo kỹ năng', skillScoreCard(scores)));

    if (!courses.length) {
      const empty = el('div');
      emptyState(empty, {
        title: 'Bạn chưa đăng ký chương nào',
        text: 'Mọi chương bạn đăng ký sẽ được gom ở đây.',
        action: { label: 'Bắt đầu lộ trình', href: ROUTES.explore },
      });
      host.append(empty);
      return;
    }

    host.append(
      section(
        'Các chương',
        el('div', { className: 'stack card-grid', children: courses.map((c) => courseProgressCard(c, progress)) }),
      ),
    );

    const words = vocabulary.count ?? 0;
    const fresh = Math.max(0, words - (started.count ?? 0));
    const dueNow = due.count ?? 0;
    host.append(
      section(
        'Từ vựng',
        list([el('a', {
          className: 'row row--interactive',
          attrs: { href: ROUTES.vocabulary },
          children: [
            rowIcon('cards'),
            el('div', {
              className: 'row__body',
              children: [
                el('p', { className: 'row__title', text: 'Thẻ ghi nhớ' }),
                el('p', {
                  className: 'row__sub',
                  text: words
                    ? `${dueNow} đến hạn hôm nay · ${fresh} mới · tổng ${words} thẻ`
                    : 'Từ vựng trong các bài học sẽ hiện ở đây',
                }),
              ],
            }),
            chevron(),
          ],
        })]),
      ),
    );

    const saved = bookmarks.data.filter((row) => row.lessons);
    host.append(
      section(
        'Bài học đã đánh dấu',
        saved.length
          ? list(
              saved.map((row) =>
                lessonLink(row.lesson_id, row.lessons.title, row.lessons.course_modules?.courses?.title, null, 'bookmark'),
              ),
            )
          : el('p', { className: 'text-muted text-sm', text: 'Đánh dấu một bài học để giữ nó ở đây.' }),
      ),
    );
  } catch (error) {
    clear(host);
    host.append(el('p', { className: 'alert alert--error', text: describeError(error) }));
  }
}

/* --- My Learning: progress and achievements -------------------------------
 * Orbit level, the numbers behind it, this week against the weekly goal
 * (the daily goal reached on five days), and every badge with its progress.
 */
const WEEKLY_GOAL_DAYS = 5;

function statBox(value, label) {
  const number = el('p', { className: 'stat__value' });
  countUp(number, value);
  return el('div', { className: 'stat', children: [number, el('p', { className: 'stat__label', text: label })] });
}

function progressSections(stats) {
  const orbit = orbitFor(stats.total_xp);
  const goal = Number(stats.daily_goal) || 20;
  const goalDays = (stats.week ?? []).filter((day) => Number(day.xp) >= goal).length;
  const earned = badges(stats);
  const total = el('span', { className: 'orbit-card__xp' });
  countUp(total, stats.total_xp, { suffix: ' XP' });

  const orbitCard = el('section', {
    className: 'card orbit-card section',
    attrs: { id: 'progress', 'aria-labelledby': 'orbit-title' },
    children: [
      el('div', {
        className: 'orbit-card__head',
        children: [
          el('span', { className: 'orbit-card__medal', attrs: { 'aria-hidden': 'true' }, text: String(orbit.level) }),
          el('div', {
            className: 'orbit-card__summary',
            children: [
              el('h2', { className: 'orbit-card__title', text: `Orbit ${orbit.level}`, attrs: { id: 'orbit-title' } }),
              total,
            ],
          }),
        ],
      }),
      progressBar(orbit.pct, `Tiến độ lên Orbit ${orbit.level + 1}`),
      el('p', { className: 'text-muted text-sm', text: `Còn ${orbit.next - Math.max(0, Number(stats.total_xp) || 0)} XP để lên Orbit ${orbit.level + 1}` }),
      el('div', {
        className: 'stat-row stat-row--four',
        children: [
          statBox(stats.streak, 'Chuỗi ngày'),
          statBox(stats.best_streak, 'Chuỗi dài nhất'),
          statBox(stats.cards_learned, 'Từ đã học'),
          statBox(stats.lessons_completed, 'Bài đã xong'),
        ],
      }),
    ],
  });

  const weekly = section(
    'Mục tiêu tuần',
    el('div', {
      className: 'card stack',
      children: [
        el('p', {
          className: 'weekly__text',
          children: [
            el('strong', { text: `${Math.min(goalDays, WEEKLY_GOAL_DAYS)}/${WEEKLY_GOAL_DAYS} ngày` }),
            el('span', { className: 'text-muted', text: ` đạt mục tiêu hằng ngày ${goal} XP` }),
          ],
        }),
        weekStrip(stats.week, stats.today, goal),
        goalDays >= WEEKLY_GOAL_DAYS
          ? el('p', { className: 'alert alert--success', text: 'Đã hoàn thành mục tiêu tuần. Bạn học rất đều đặn.' })
          : el('p', { className: 'text-subtle text-sm', text: `Tổng cộng đã học ${stats.minutes_total} phút. Đổi mục tiêu hằng ngày trong Hồ sơ.` }),
      ],
    }),
  );

  const achievements = section(
    `Thành tích · ${earned.filter((b) => b.earned).length}/${earned.length}`,
    el('ul', {
      className: 'badge-grid plain-list',
      attrs: { role: 'list' },
      children: [...earned].sort((a, b) => Number(b.earned) - Number(a.earned)).map(badgeTile),
    }),
  );

  return [orbitCard, weekly, achievements];
}
