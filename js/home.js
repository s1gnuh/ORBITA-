/* ORBITA — Home
 *
 * Built to answer two questions within a glance: how am I doing today, and
 * what should I do next. Top to bottom: today's goal ring, the next thing to
 * study, daily missions, the streak week, recently studied words, then the
 * course list and history.
 *
 * Goal, missions and streak come from learning_stats() (js/gamify.js). When
 * that is unavailable (migration 003 not run, or offline) those sections are
 * simply left out and the rest of Home works as before.
 */

import { supabase, describeError } from './supabase.js';
import { ROUTES } from './config.js';
import { requireAuth, isAdmin } from './auth.js';
import { renderNav, icon } from './navigation.js';
import { qs, el, clear, emptyState, formatDate, initials } from './utils.js';
import { endOfToday } from './srs.js';
import {
  loadEnrolledCourses, loadProgress, summarise, courseProgressCard, section, list, lessonLink, resultRow, continueBlock,
} from './progress.js';
import {
  loadStats, rewardEvents, showRewards, orbitFor, ring, cometIcon, weekStrip, missionRow, orbitAvatar, streakChip, countUp,
} from './gamify.js';

/* One line a day, the same all day. Encouragement, never pressure. */
const LINES = [
  'Small steps every day add up to fluency.',
  'Ten minutes today beats an hour someday.',
  'Every word you learn widens your orbit.',
  'Mistakes show you the edge of what you know. Step past it.',
  'Read it, hear it, say it, write it.',
  'Steady beats fast. Come back tomorrow too.',
  'Review is where new words become yours.',
  'One lesson is a good day. Two is a great one.',
];

function dayOfYear(date = new Date()) {
  return Math.floor((date - new Date(date.getFullYear(), 0, 0)) / 86400000);
}

function motivation(stats) {
  if (stats) {
    if (stats.today_xp >= stats.daily_goal) return 'Daily goal reached. Anything more is a bonus.';
    if (stats.streak > 0 && !stats.active_today) {
      return `Any lesson, exercise or flashcard today keeps your ${stats.streak}-day streak alive.`;
    }
  }
  return LINES[dayOfYear() % LINES.length];
}

export async function initDashboard() {
  const { profile } = await requireAuth();
  renderNav();

  const first = profile.full_name?.split(' ')[0] || 'there';
  const hour = new Date().getHours();
  const part = hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 18 ? 'Good afternoon' : 'Good evening';
  qs('#greeting').textContent = `${part}, ${first}`;
  qs('#today').textContent = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  qs('#admin-entry').hidden = !isAdmin(profile);

  const host = qs('#dashboard');
  try {
    const [courses, progress, recent, attempts, stats, due, open, words] = await Promise.all([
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
      loadStats(profile.id),
      supabase
        .from('vocabulary_progress')
        .select('id', { count: 'exact', head: true })
        .neq('state', 'new')
        .lte('due_at', endOfToday().toISOString()),
      supabase
        .from('exercise_attempts')
        .select('id, exercise_id, started_at, exercises(title, kind)')
        .is('submitted_at', null)
        .order('started_at', { ascending: false })
        .limit(2),
      supabase
        .from('vocabulary_progress')
        .select('vocabulary_id, last_reviewed_at, vocabulary(term, meaning_vi, lesson_id)')
        .not('last_reviewed_at', 'is', null)
        .order('last_reviewed_at', { ascending: false })
        .limit(8),
    ]);
    for (const result of [recent, attempts, due, open, words]) if (result.error) throw result.error;

    paintWelcome(profile, stats);
    clear(host);

    if (stats) host.append(todayCard(stats));

    if (!courses.length) {
      const empty = el('div');
      emptyState(empty, {
        title: 'Nothing in your orbit yet',
        text: 'Choose your CEFR level in Explore and your path opens its first chapter for you.',
        action: { label: 'Start your path', href: ROUTES.explore },
      });
      host.append(empty);
      celebrateNew(profile.id, stats);
      return;
    }

    /* Continue learning: the lesson most recently opened but not finished,
     * otherwise the next lesson of the most recently joined course. */
    const visible = recent.data.filter((row) => row.lessons);
    const openLesson = visible.find((row) => row.status !== 'completed');
    let continueCard = null;
    if (openLesson) {
      continueCard = continueBlock(openLesson.lesson_id, openLesson.lessons.title, openLesson.lessons.course_modules?.courses?.title);
    } else {
      const withNext = courses.map((course) => ({ course, next: summarise(course.lessons, progress).next })).find((c) => c.next);
      if (withNext) continueCard = continueBlock(withNext.next.id, withNext.next.title, withNext.course.title);
    }

    const tiles = activityTiles(due.count ?? 0, open.data.filter((row) => row.exercises));
    host.append(
      el('section', {
        className: 'section',
        attrs: { 'aria-label': 'Keep learning' },
        children: [continueCard, tiles.length ? el('div', { className: 'tiles', children: tiles }) : null],
      }),
    );

    if (stats) {
      host.append(
        section(
          'Daily missions',
          el('div', {
            className: 'stack stack--tight',
            children: [
              el('div', { className: 'missions', children: (stats.missions ?? []).map(missionRow) }),
              el('p', { className: 'text-subtle text-sm', text: 'New missions every day at midnight. Bonus XP counts toward your goal.' }),
            ],
          }),
        ),
        streakCard(stats),
      );
    }

    const studied = words.data.filter((row) => row.vocabulary);
    if (studied.length) {
      host.append(
        section(
          'Recently studied words',
          el('ul', {
            className: 'word-chips plain-list',
            attrs: { role: 'list' },
            children: studied.map((row) =>
              el('li', {
                children: [
                  el('a', {
                    className: 'word-chip',
                    attrs: { href: row.vocabulary.lesson_id ? `${ROUTES.vocabulary}?lesson=${row.vocabulary.lesson_id}` : ROUTES.vocabulary },
                    children: [
                      el('span', { className: 'word-chip__term', text: row.vocabulary.term }),
                      row.vocabulary.meaning_vi ? el('span', { className: 'word-chip__meaning', text: row.vocabulary.meaning_vi, attrs: { lang: 'vi' } }) : null,
                    ],
                  }),
                ],
              }),
            ),
          }),
          { label: 'All flashcards', href: ROUTES.vocabulary },
        ),
      );
    }

    host.append(
      section(
        'Your chapters',
        el('div', { className: 'stack card-grid', children: courses.slice(0, 4).map((c) => courseProgressCard(c, progress)) }),
        courses.length > 4 ? { label: 'All chapters', href: ROUTES.myLearning } : null,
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
    const completed = [...progress.values()].filter((row) => row.status === 'completed' && lessonTitles.has(row.lesson_id));
    const latestCompleted = [...completed]
      .sort((a, b) => String(b.completed_at).localeCompare(String(a.completed_at)))
      .slice(0, 3);
    host.append(
      section(
        `Completed lessons · ${completed.length}`,
        latestCompleted.length
          ? list(latestCompleted.map((row) => lessonLink(row.lesson_id, lessonTitles.get(row.lesson_id), `Completed ${formatDate(row.completed_at)}`, null, 'check')))
          : el('p', { className: 'text-muted text-sm', text: 'Mark a lesson complete when you finish it and it will show here.' }),
      ),
      section(
        'Latest results',
        attempts.data.length
          ? list(attempts.data.map(resultRow))
          : el('p', { className: 'text-muted text-sm', text: 'Exercise and test scores will appear here.' }),
      ),
    );

    celebrateNew(profile.id, stats);
  } catch (error) {
    clear(host);
    host.append(el('p', { className: 'alert alert--error', text: describeError(error) }));
  }
}

/* Anything earned since this device last showed Home (a lesson finished on
 * another page that could not report it, a streak day ticking over) is
 * announced once, after the page has painted. */
function celebrateNew(userId, stats) {
  if (!stats) return;
  const events = rewardEvents(userId, stats);
  if (events.length) window.setTimeout(() => showRewards(events), 450);
}

function paintWelcome(profile, stats) {
  const avatar = qs('#welcome-avatar');
  if (avatar) {
    clear(avatar);
    avatar.append(orbitAvatar(initials(profile.full_name, profile.email), stats ? orbitFor(stats.total_xp) : null));
  }
  const line = qs('#welcome-line');
  if (line) line.textContent = motivation(stats);

  qs('.streak-chip')?.remove();
  if (stats) qs('.app-header')?.insertBefore(streakChip(stats), qs('#admin-entry'));
}

function todayCard(stats) {
  const goal = Number(stats.daily_goal) || 20;
  const xp = Number(stats.today_xp) || 0;
  const reached = xp >= goal;
  const missions = stats.missions ?? [];
  const missionsDone = missions.filter((m) => m.done).length;
  const weekXp = (stats.week ?? []).reduce((sum, day) => sum + (Number(day.xp) || 0), 0);

  const value = el('span', { className: 'today-card__xp' });
  countUp(value, xp);

  return el('section', {
    className: `today-card section${reached ? ' today-card--reached' : ''}`,
    attrs: { 'aria-labelledby': 'today-card-title' },
    children: [
      ring(xp, goal, {
        className: 'today-card__ring',
        children: [value, el('span', { className: 'today-card__goal', text: `of ${goal} XP` })],
      }),
      el('div', {
        className: 'today-card__body',
        children: [
          el('h2', { className: 'today-card__title', text: reached ? 'Goal reached' : 'Today’s goal', attrs: { id: 'today-card-title' } }),
          el('p', {
            className: 'today-card__text',
            text: reached ? `${xp} XP earned today. Well done.` : `${goal - xp} XP to go. ${xp ? 'Nearly there.' : 'One lesson gets you most of the way.'}`,
          }),
          el('ul', {
            className: 'today-card__facts plain-list',
            attrs: { role: 'list' },
            children: [
              missions.length
                ? el('li', { children: [icon('target'), el('span', { text: `${missionsDone} of ${missions.length} missions` })] })
                : null,
              el('li', { children: [icon('bolt'), el('span', { text: `${weekXp} XP this week` })] }),
            ],
          }),
        ],
      }),
    ],
  });
}

function streakCard(stats) {
  const days = Number(stats.streak) || 0;
  const best = Number(stats.best_streak) || 0;
  const number = el('span', { className: 'streak-card__number' });
  countUp(number, days);
  const text = stats.active_today
    ? 'You have learned today. See you tomorrow.'
    : days
      ? 'Learn something today to keep it going.'
      : 'Learn something today to start a streak.';

  return el('section', {
    className: `card streak-card section${stats.active_today ? ' streak-card--lit' : ''}`,
    attrs: { 'aria-labelledby': 'streak-card-title' },
    children: [
      el('div', {
        className: 'streak-card__head',
        children: [
          cometIcon(stats.active_today, 'streak-card__comet'),
          el('div', {
            className: 'streak-card__summary',
            children: [
              el('h2', {
                className: 'streak-card__title',
                attrs: { id: 'streak-card-title' },
                children: [number, el('span', { className: 'streak-card__unit', text: ' day streak' })],
              }),
              el('p', { className: 'streak-card__text', text }),
            ],
          }),
        ],
      }),
      weekStrip(stats.week, stats.today, stats.daily_goal),
      el('p', { className: 'streak-card__best', text: best ? `Best streak: ${best} day${best === 1 ? '' : 's'}` : 'Your best streak will show here.' }),
    ],
  });
}

function tile({ iconName, tone, eyebrow, title, sub, href }) {
  return el('a', {
    className: `tile tile--${tone}`,
    attrs: { href },
    children: [
      el('span', { className: 'tile__icon', children: [icon(iconName)] }),
      el('span', { className: 'tile__eyebrow', text: eyebrow }),
      el('span', { className: 'tile__title', text: title }),
      sub ? el('span', { className: 'tile__sub', text: sub }) : null,
    ],
  });
}

/* The other things worth doing next, as large tiles: cards due today and
 * any exercise started but not submitted. */
function activityTiles(dueCount, openAttempts) {
  const tiles = [
    tile({
      iconName: 'cards',
      tone: 'cards',
      eyebrow: 'Flashcards',
      title: dueCount ? `Review ${dueCount} card${dueCount === 1 ? '' : 's'}` : 'Learn new words',
      sub: dueCount ? 'Due today' : 'Practise your vocabulary',
      href: ROUTES.vocabulary,
    }),
    ...openAttempts.map((attempt) =>
      tile({
        iconName: 'pencil',
        tone: 'exercise',
        eyebrow: attempt.exercises.kind === 'test' ? 'Unfinished test' : 'Unfinished exercise',
        title: attempt.exercises.title,
        sub: `Started ${formatDate(attempt.started_at)}`,
        href: `${ROUTES.exercise}?id=${attempt.exercise_id}`,
      }),
    ),
  ];
  if (tiles.length === 1) {
    tiles.push(tile({ iconName: 'explore', tone: 'explore', eyebrow: 'Explore', title: 'Your learning path', sub: 'Topics from Pre-A1 to C2', href: ROUTES.explore }));
  }
  return tiles;
}
