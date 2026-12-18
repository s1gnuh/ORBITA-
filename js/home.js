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

import { supabase, describeError, isNetworkError } from './supabase.js';
import { hasSavedDecks } from './offline.js';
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
  'Mỗi ngày một bước nhỏ rồi sẽ thành thành thạo.',
  'Mười phút hôm nay hơn một giờ của "để mai".',
  'Mỗi từ bạn học làm quỹ đạo của bạn rộng thêm.',
  'Lỗi sai chỉ ra ranh giới của điều bạn biết. Hãy bước qua nó.',
  'Đọc nó, nghe nó, nói nó, viết nó.',
  'Đều đặn quan trọng hơn nhanh. Ngày mai hãy quay lại nhé.',
  'Ôn tập là lúc từ mới thật sự thuộc về bạn.',
  'Một bài học là một ngày tốt. Hai bài là một ngày tuyệt vời.',
];

function dayOfYear(date = new Date()) {
  return Math.floor((date - new Date(date.getFullYear(), 0, 0)) / 86400000);
}

function motivation(stats) {
  if (stats) {
    if (stats.today_xp >= stats.daily_goal) return 'Đã đạt mục tiêu hằng ngày. Phần thêm là điểm cộng.';
    if (stats.streak > 0 && !stats.active_today) {
      return `Chỉ cần một bài học, bài tập hay thẻ ghi nhớ hôm nay là giữ được chuỗi ${stats.streak} ngày.`;
    }
  }
  return LINES[dayOfYear() % LINES.length];
}

export async function initDashboard() {
  const { profile } = await requireAuth();
  renderNav();

  /* Vietnamese names put the given name last. */
  const first = profile.full_name?.trim().split(/\s+/).pop() || 'bạn';
  const hour = new Date().getHours();
  const part = hour >= 5 && hour < 12 ? 'Chào buổi sáng' : hour >= 12 && hour < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
  qs('#greeting').textContent = `${part}, ${first}`;
  qs('#today').textContent = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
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
        title: 'Quỹ đạo của bạn còn trống',
        text: 'Hãy chọn cấp độ CEFR trong mục Khám phá, lộ trình sẽ tự mở chương đầu tiên cho bạn.',
        action: { label: 'Bắt đầu lộ trình', href: ROUTES.explore },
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
        attrs: { 'aria-label': 'Tiếp tục học' },
        children: [continueCard, tiles.length ? el('div', { className: 'tiles', children: tiles }) : null],
      }),
    );

    if (stats) {
      host.append(
        section(
          'Nhiệm vụ hằng ngày',
          el('div', {
            className: 'stack stack--tight',
            children: [
              el('div', { className: 'missions', children: (stats.missions ?? []).map(missionRow) }),
              el('p', { className: 'text-subtle text-sm', text: 'Nhiệm vụ mới mỗi ngày vào lúc nửa đêm. XP thưởng được tính vào mục tiêu của bạn.' }),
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
          'Từ đã học gần đây',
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
          { label: 'Tất cả thẻ ghi nhớ', href: ROUTES.vocabulary },
        ),
      );
    }

    host.append(
      section(
        'Các chương của bạn',
        el('div', { className: 'stack card-grid', children: courses.slice(0, 4).map((c) => courseProgressCard(c, progress)) }),
        courses.length > 4 ? { label: 'Tất cả các chương', href: ROUTES.myLearning } : null,
      ),
    );

    const recentRows = visible.slice(0, 5);
    if (recentRows.length) {
      host.append(
        section(
          'Mở gần đây',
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
        `Bài học đã hoàn thành · ${completed.length}`,
        latestCompleted.length
          ? list(latestCompleted.map((row) => lessonLink(row.lesson_id, lessonTitles.get(row.lesson_id), `Hoàn thành ${formatDate(row.completed_at)}`, null, 'check')))
          : el('p', { className: 'text-muted text-sm', text: 'Đánh dấu hoàn thành khi học xong, bài học sẽ hiện ở đây.' }),
      ),
      section(
        'Kết quả gần đây',
        attempts.data.length
          ? list(attempts.data.map(resultRow))
          : el('p', { className: 'text-muted text-sm', text: 'Điểm bài tập và bài kiểm tra sẽ hiện ở đây.' }),
      ),
    );

    celebrateNew(profile.id, stats);
  } catch (error) {
    clear(host);
    if (isNetworkError(error) && (await hasSavedDecks(profile.id))) {
      /* Offline, but flashcards opened earlier can still be studied. */
      const study = el('a', { className: 'btn btn--primary btn--block', text: 'Ôn thẻ ghi nhớ đã lưu', attrs: { href: ROUTES.vocabulary } });
      host.append(
        el('p', { className: 'alert alert--info', text: 'Chưa có mạng nên chưa tải được trang chủ. Bạn vẫn ôn được các thẻ đã lưu trên máy.' }),
        study,
      );
      return;
    }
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
        children: [value, el('span', { className: 'today-card__goal', text: `/ ${goal} XP` })],
      }),
      el('div', {
        className: 'today-card__body',
        children: [
          el('h2', { className: 'today-card__title', text: reached ? 'Đã đạt mục tiêu' : 'Mục tiêu hôm nay', attrs: { id: 'today-card-title' } }),
          el('p', {
            className: 'today-card__text',
            text: reached ? `Hôm nay bạn đã được ${xp} XP. Làm tốt lắm.` : `Còn ${goal - xp} XP nữa. ${xp ? 'Sắp tới rồi.' : 'Một bài học là gần đủ.'}`,
          }),
          el('ul', {
            className: 'today-card__facts plain-list',
            attrs: { role: 'list' },
            children: [
              missions.length
                ? el('li', { children: [icon('target'), el('span', { text: `${missionsDone}/${missions.length} nhiệm vụ` })] })
                : null,
              el('li', { children: [icon('bolt'), el('span', { text: `${weekXp} XP tuần này` })] }),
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
    ? 'Hôm nay bạn đã học rồi. Hẹn gặp lại ngày mai.'
    : days
      ? 'Hãy học một chút hôm nay để giữ chuỗi.'
      : 'Hãy học một chút hôm nay để bắt đầu chuỗi.';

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
                children: [number, el('span', { className: 'streak-card__unit', text: ' ngày liên tiếp' })],
              }),
              el('p', { className: 'streak-card__text', text }),
            ],
          }),
        ],
      }),
      weekStrip(stats.week, stats.today, stats.daily_goal),
      el('p', { className: 'streak-card__best', text: best ? `Chuỗi dài nhất: ${best} ngày` : 'Chuỗi dài nhất của bạn sẽ hiện ở đây.' }),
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
      eyebrow: 'Thẻ ghi nhớ',
      title: dueCount ? `Ôn ${dueCount} thẻ` : 'Học từ mới',
      sub: dueCount ? 'Đến hạn hôm nay' : 'Luyện từ vựng của bạn',
      href: ROUTES.vocabulary,
    }),
    ...openAttempts.map((attempt) =>
      tile({
        iconName: 'pencil',
        tone: 'exercise',
        eyebrow: attempt.exercises.kind === 'test' ? 'Bài kiểm tra đang làm dở' : 'Bài tập đang làm dở',
        title: attempt.exercises.title,
        sub: `Bắt đầu ${formatDate(attempt.started_at)}`,
        href: `${ROUTES.exercise}?id=${attempt.exercise_id}`,
      }),
    ),
  ];
  if (tiles.length === 1) {
    tiles.push(tile({ iconName: 'explore', tone: 'explore', eyebrow: 'Khám phá', title: 'Lộ trình học của bạn', sub: 'Các chủ đề từ Pre-A1 đến C2', href: ROUTES.explore }));
  }
  return tiles;
}
