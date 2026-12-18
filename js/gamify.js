/* ORBITA — XP, streaks, daily missions, Orbit levels and badges
 *
 * Every number here comes from learning_stats() (sql/functions.sql), which
 * reads the server-side activity log. Nothing is counted in the browser and
 * nothing is invented: if the function is missing (migration 003 not run) or
 * unreachable, loadStats() returns null and pages leave these parts out.
 *
 * What this module adds on top of the numbers:
 *   orbitFor()      personal Orbit level from total XP
 *   badges()        achievements, earned or in progress, from the same stats
 *   rewardEvents()  what changed since this device last looked, so a page
 *                   can say "+20 XP" or celebrate a badge exactly once
 *   trackStudyTime()  reports active study time for the minutes mission
 *   ring(), cometIcon(), weekStrip(), missionRow(), badgeTile(),
 *   orbitAvatar()   the visual pieces Home, My Learning and Profile share
 */

import { supabase } from './supabase.js';
import { ROUTES } from './config.js';
import { el } from './utils.js';
import { icon } from './navigation.js';
import { toast, haptic } from './ui.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ZONE_KEY = 'orbita-zone-sent';
const raf = (fn) => (window.requestAnimationFrame ? window.requestAnimationFrame(fn) : window.setTimeout(fn, 16));
export const reducedMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/* --- Data ------------------------------------------------------------------ */

export function deviceZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

/* The student's stats, or null when they are not available. The first call
 * on a device also records the device's time zone, so "today" and streak
 * days follow the student's own calendar. */
export async function loadStats(userId) {
  const { data, error } = await supabase.rpc('learning_stats');
  if (error || !data || typeof data !== 'object') return null;

  const zone = deviceZone();
  let sent = null;
  try { sent = localStorage.getItem(ZONE_KEY); } catch { /* storage off */ }
  if (userId && zone && data.time_zone !== zone && sent !== zone) {
    try { localStorage.setItem(ZONE_KEY, zone); } catch { /* storage off */ }
    const { error: zoneError } = await supabase.from('profiles').update({ time_zone: zone }).eq('id', userId);
    if (!zoneError) {
      const again = await supabase.rpc('learning_stats');
      if (!again.error && again.data) return again.data;
    }
  }
  return data;
}

export async function setDailyGoal(userId, goal) {
  const { error } = await supabase.from('profiles').update({ daily_goal_xp: goal }).eq('id', userId);
  if (error) throw error;
}

export const GOAL_OPTIONS = [
  { xp: 10, label: 'Nhẹ nhàng' },
  { xp: 20, label: 'Đều đặn' },
  { xp: 30, label: 'Nghiêm túc' },
  { xp: 50, label: 'Chuyên sâu' },
];

/* --- Orbit levels -----------------------------------------------------------
 * Orbit n starts at 25·n·(n−1) XP: 0, 50, 150, 300, 500, 750 … Each orbit
 * takes 50 XP more than the last, so early ones come quickly and later ones
 * still mean something.
 */
export function orbitFor(totalXp) {
  const xp = Math.max(0, Number(totalXp) || 0);
  let level = 1;
  while (25 * (level + 1) * level <= xp) level += 1;
  const floor = 25 * level * (level - 1);
  const next = 25 * (level + 1) * level;
  return { level, floor, next, into: xp - floor, span: next - floor, pct: Math.round(((xp - floor) / (next - floor)) * 100) };
}

/* --- Missions ---------------------------------------------------------------
 * Targets and XP come from the server (daily_missions()); this is only the
 * wording and where each one is done. */
const MISSION_COPY = {
  lesson: { title: () => 'Hoàn thành một bài học hoặc bài tập', icon: 'learning', href: ROUTES.myLearning },
  cards: { title: (t) => `Ôn ${t} thẻ ghi nhớ`, icon: 'cards', href: ROUTES.vocabulary },
  new_words: { title: (t) => `Học ${t} từ mới`, icon: 'star', href: ROUTES.vocabulary },
  minutes: { title: (t) => `Học ${t} phút`, icon: 'clock', href: ROUTES.myLearning },
};

export function missionCopy(mission) {
  const copy = MISSION_COPY[mission.key];
  return copy
    ? { title: copy.title(mission.target), icon: copy.icon, href: copy.href }
    : { title: mission.key, icon: 'target', href: ROUTES.myLearning };
}

/* --- Badges ---------------------------------------------------------------- */

export const BADGES = [
  { key: 'first-lesson', name: 'Bước đầu tiên', text: 'Hoàn thành bài học đầu tiên', icon: 'check', stat: 'lessons_completed', target: 1 },
  { key: 'lessons-10', name: 'Mọt sách', text: 'Hoàn thành 10 bài học', icon: 'learning', stat: 'lessons_completed', target: 10 },
  { key: 'lessons-50', name: 'Học giả', text: 'Hoàn thành 50 bài học', icon: 'learning', stat: 'lessons_completed', target: 50 },
  { key: 'words-50', name: 'Người sưu tầm từ', text: 'Học 50 từ', icon: 'cards', stat: 'cards_learned', target: 50 },
  { key: 'words-250', name: 'Kho từ vựng', text: 'Học 250 từ', icon: 'cards', stat: 'cards_learned', target: 250 },
  { key: 'pass-1', name: 'Trí óc sắc bén', text: 'Vượt qua một bài tập hoặc bài kiểm tra', icon: 'target', stat: 'exercises_passed', target: 1 },
  { key: 'perfect', name: 'Hoàn hảo', text: 'Đạt 100% ở một bài tập', icon: 'star', stat: 'perfect_scores', target: 1 },
  { key: 'streak-7', name: 'Đà chiến thắng', text: 'Giữ chuỗi 7 ngày', icon: 'comet', stat: 'best_streak', target: 7 },
  { key: 'streak-30', name: 'Không thể cản', text: 'Giữ chuỗi 30 ngày', icon: 'comet', stat: 'best_streak', target: 30 },
  { key: 'goal-7', name: 'Đạt mục tiêu', text: 'Đạt mục tiêu hằng ngày trong 7 ngày', icon: 'target', stat: 'goal_days', target: 7 },
  { key: 'hours-10', name: 'Tận tâm', text: 'Học đủ 10 giờ', icon: 'clock', stat: 'minutes_total', target: 600 },
  { key: 'orbit-5', name: 'Quỹ đạo cao', text: 'Đạt Orbit 5', icon: 'trophy', stat: 'orbit', target: 5 },
];

export function badges(stats) {
  const orbit = orbitFor(stats.total_xp).level;
  return BADGES.map((badge) => {
    const value = badge.stat === 'orbit' ? orbit : Number(stats[badge.stat] ?? 0);
    return { ...badge, value: Math.min(value, badge.target), earned: value >= badge.target };
  });
}

/* --- Rewards ----------------------------------------------------------------
 * Each device keeps a small snapshot of the last stats it showed. Comparing
 * the fresh stats with it tells a page what the student has just earned. The
 * very first snapshot produces nothing, so history earned before this device
 * was used (or before migration 003) is never celebrated as new.
 */
const snapshotKey = (userId) => `orbita-rewards:${userId}`;

function readSnapshot(userId) {
  try {
    const value = JSON.parse(localStorage.getItem(snapshotKey(userId)) ?? 'null');
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

export function rewardEvents(userId, stats) {
  const before = readSnapshot(userId);
  const now = {
    total: Number(stats.total_xp) || 0,
    day: stats.today,
    missions: (stats.missions ?? []).filter((m) => m.done).map((m) => m.key),
    goal: stats.today_xp >= stats.daily_goal,
    streak: Number(stats.streak) || 0,
    badges: badges(stats).filter((b) => b.earned).map((b) => b.key),
  };
  try { localStorage.setItem(snapshotKey(userId), JSON.stringify(now)); } catch { /* storage off */ }
  if (!before) return [];

  const sameDay = before.day === now.day;
  const events = [];
  const gained = now.total - (Number(before.total) || 0);
  if (gained > 0) events.push({ type: 'xp', amount: gained });
  for (const key of now.missions) {
    if (!sameDay || !before.missions?.includes(key)) {
      events.push({ type: 'mission', mission: stats.missions.find((m) => m.key === key) });
    }
  }
  if (now.goal && !(sameDay && before.goal)) events.push({ type: 'goal', goal: stats.daily_goal });
  if (stats.active_today && now.streak > (Number(before.streak) || 0)) events.push({ type: 'streak', days: now.streak });
  for (const key of now.badges) {
    if (!before.badges?.includes(key)) events.push({ type: 'badge', badge: BADGES.find((b) => b.key === key) });
  }
  const orbitBefore = orbitFor(before.total).level;
  const orbitNow = orbitFor(now.total).level;
  if (orbitNow > orbitBefore) events.push({ type: 'orbit', level: orbitNow });
  return events;
}

const STREAK_MILESTONES = new Set([3, 7, 14, 30, 50, 100, 200, 365]);

/* Small things become toasts; milestones get one celebration sheet that
 * lists everything earned together. Returns the XP gained, for pages that
 * show it in place. */
export async function showRewards(events, { xpToast = true } = {}) {
  let xp = 0;
  const big = [];
  for (const event of events) {
    if (event.type === 'xp') {
      xp = event.amount;
      if (xpToast) toast(`+${event.amount} XP`, { tone: 'xp' });
    } else if (event.type === 'mission' && event.mission) {
      toast(`Hoàn thành nhiệm vụ · +${event.mission.xp} XP`, { tone: 'success' });
    } else if (event.type === 'streak') {
      if (STREAK_MILESTONES.has(event.days)) big.push({ icon: 'comet', tone: 'streak', title: `Chuỗi ${event.days} ngày`, text: 'Bạn đã học mỗi ngày. Hãy giữ vững quỹ đạo.' });
      else toast(`Chuỗi ${event.days} ngày`, { tone: 'streak' });
    } else if (event.type === 'goal') {
      big.push({ icon: 'target', tone: 'accent', title: 'Đã đạt mục tiêu hằng ngày', text: `${event.goal} XP hôm nay. Phần thêm là điểm cộng.` });
    } else if (event.type === 'badge' && event.badge) {
      big.push({ icon: event.badge.icon, tone: 'xp', title: `Huy hiệu: ${event.badge.name}`, text: event.badge.text });
    } else if (event.type === 'orbit') {
      big.push({ icon: 'trophy', tone: 'xp', title: `Orbit ${event.level}`, text: 'Bạn đã lên một quỹ đạo cao hơn.' });
    }
  }
  if (big.length) {
    haptic(20);
    await celebrate(big);
  }
  return xp;
}

/* Fetch, compare, show: what a page calls after the student finishes
 * something. Never throws; a missing stats function just means no rewards. */
export async function checkRewards(userId, options) {
  try {
    const stats = await loadStats(userId);
    if (!stats) return { stats: null, xp: 0 };
    const xp = await showRewards(rewardEvents(userId, stats), options);
    return { stats, xp };
  } catch {
    return { stats: null, xp: 0 };
  }
}

/* --- Celebration sheet ------------------------------------------------------ */

let celebrationCount = 0;

export function celebrate(items) {
  return new Promise((resolve) => {
    const id = `celebration-${++celebrationCount}`;
    const [first, ...rest] = items;
    const opener = document.activeElement;
    const done = el('button', { className: 'btn btn--primary btn--block', text: 'Tiếp tục', attrs: { type: 'button' } });

    const burst = el('div', { className: 'burst', attrs: { 'aria-hidden': 'true' } });
    for (let i = 0; i < 12; i += 1) {
      const dot = el('span', { className: 'burst__dot' });
      dot.style.setProperty('--angle', `${i * 30}deg`);
      burst.append(dot);
    }

    const dialog = el('dialog', {
      className: 'sheet celebration',
      attrs: { 'aria-labelledby': `${id}-title` },
      children: [
        el('div', {
          className: `celebration__medal celebration__medal--${first.tone}`,
          children: [burst, icon(first.icon, 'celebration__icon')],
        }),
        el('h2', { className: 'celebration__title', text: first.title, attrs: { id: `${id}-title` } }),
        el('p', { className: 'celebration__text', text: first.text }),
        rest.length
          ? el('ul', {
              className: 'celebration__more plain-list',
              attrs: { role: 'list' },
              children: rest.map((item) =>
                el('li', { children: [icon(item.icon, `celebration__more-icon celebration__more-icon--${item.tone}`), el('span', { text: item.title })] }),
              ),
            })
          : null,
        el('div', { className: 'sheet__actions', children: [done] }),
      ],
    });

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (typeof dialog.close === 'function' && dialog.open) dialog.close();
      dialog.remove();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
      resolve();
    };
    done.addEventListener('click', finish);
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); finish(); });
    dialog.addEventListener('click', (event) => { if (event.target === dialog) finish(); });

    document.body.append(dialog);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    done.focus();
  });
}

/* --- Study time -------------------------------------------------------------
 * Counts seconds while the page is visible and in use: a tap, key or scroll
 * in the last minute, or audio playing. Reported about once a minute and
 * when the page is hidden; the server clamps every report to real elapsed
 * time, so this cannot over-count.
 */
export function trackStudyTime() {
  let active = 0;
  let lastInput = Date.now();
  let lastTick = Date.now();

  const markInput = () => { lastInput = Date.now(); };
  for (const type of ['pointerdown', 'keydown', 'scroll', 'touchstart', 'input']) {
    window.addEventListener(type, markInput, { passive: true, capture: true });
  }
  const mediaPlaying = () => [...document.querySelectorAll('audio, video')].some((media) => !media.paused);

  const tick = () => {
    const now = Date.now();
    if (document.visibilityState !== 'hidden' && (now - lastInput < 60000 || mediaPlaying())) {
      active += (now - lastTick) / 1000;
    }
    lastTick = now;
  };

  const flush = () => {
    tick();
    const seconds = Math.min(120, Math.floor(active));
    if (seconds < 5) return;
    active -= seconds;
    supabase.rpc('log_study_time', { p_seconds: seconds }).then(() => {}, () => {});
  };

  window.setInterval(tick, 5000);
  window.setInterval(flush, 60000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
    else lastTick = Date.now();
  });
}

/* --- Visual pieces --------------------------------------------------------- */

/* Counts a number up to its value; instant when motion is reduced. */
export function countUp(node, to, { from = 0, duration = 700, suffix = '' } = {}) {
  const target = Number(to) || 0;
  if (reducedMotion() || !window.requestAnimationFrame || target === from) {
    node.textContent = `${target}${suffix}`;
    return;
  }
  /* Timed from the first frame: a frame's timestamp can be earlier than
   * performance.now() at the call, which would start below zero. */
  let start = null;
  const step = (now) => {
    start ??= now;
    const t = Math.min(1, Math.max(0, (now - start) / duration));
    const eased = 1 - (1 - t) ** 3;
    node.textContent = `${Math.round(from + (target - from) * eased)}${suffix}`;
    if (t < 1) window.requestAnimationFrame(step);
  };
  node.textContent = `${from}${suffix}`;
  window.requestAnimationFrame(step);
}

/* A progress ring that fills from empty when it appears. */
export function ring(value, max, { className = '', children = [] } = {}) {
  const radius = 52;
  const length = 2 * Math.PI * radius;
  const share = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 120 120');
  svg.setAttribute('aria-hidden', 'true');
  const circle = (cls) => {
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('class', cls);
    c.setAttribute('cx', '60');
    c.setAttribute('cy', '60');
    c.setAttribute('r', String(radius));
    return c;
  };
  const arc = circle('ring__arc');
  arc.setAttribute('stroke-dasharray', String(length));
  arc.setAttribute('stroke-dashoffset', String(length));
  if (share <= 0) arc.setAttribute('visibility', 'hidden');
  svg.append(circle('ring__track'), arc);
  raf(() => raf(() => arc.setAttribute('stroke-dashoffset', String(length * (1 - share)))));
  return el('div', {
    className: `ring${share >= 1 ? ' ring--full' : ''}${className ? ` ${className}` : ''}`,
    children: [svg, el('div', { className: 'ring__center', children })],
  });
}

/* The streak mark: a comet, lit when the student has learned today. */
export function cometIcon(lit, className = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 32 32');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', `comet${lit ? ' comet--lit' : ''}${className ? ` ${className}` : ''}`);
  const tails = [
    ['M15 17 28 4', 'comet__tail comet__tail--main'],
    ['M12.4 14.2 21.5 5.1', 'comet__tail comet__tail--a'],
    ['M17.8 19.6 26.9 10.5', 'comet__tail comet__tail--b'],
  ];
  for (const [d, cls] of tails) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('class', cls);
    svg.append(path);
  }
  const head = document.createElementNS(SVG_NS, 'circle');
  head.setAttribute('class', 'comet__head');
  head.setAttribute('cx', '10.5');
  head.setAttribute('cy', '21.5');
  head.setAttribute('r', '6.5');
  svg.append(head);
  return svg;
}

const DAY_LETTERS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const DAY_NAMES = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'];

/* This week, Monday to Sunday: learned days filled, today ringed. */
export function weekStrip(week, today, goal) {
  return el('ol', {
    className: 'week plain-list',
    attrs: { role: 'list', 'aria-label': 'Tuần này' },
    children: (week ?? []).map((day, i) => {
      const xp = Number(day.xp) || 0;
      const state = day.date === today ? 'today' : day.date > today ? 'future' : 'past';
      const label = `${DAY_NAMES[i]}${state === 'today' ? ' (hôm nay)' : ''}: ${state === 'future' ? 'sắp tới' : xp ? `${xp} XP${xp >= goal ? ', đã đạt mục tiêu' : ''}` : 'chưa học'}`;
      return el('li', {
        className: `week__day week__day--${state}${xp > 0 ? ' is-active' : ''}${xp >= goal ? ' is-goal' : ''}`,
        attrs: { 'aria-label': label },
        children: [
          el('span', { className: 'week__letter', text: DAY_LETTERS[i], attrs: { 'aria-hidden': 'true' } }),
          el('span', { className: 'week__dot', attrs: { 'aria-hidden': 'true' }, children: xp > 0 ? [icon('check')] : [] }),
        ],
      });
    }),
  });
}

export function xpChip(amount, { done = false } = {}) {
  return el('span', { className: `xp-chip${done ? ' xp-chip--done' : ''}`, text: `+${amount} XP` });
}

export function missionRow(mission) {
  const copy = missionCopy(mission);
  const value = Math.min(Number(mission.value) || 0, mission.target);
  const fill = el('span', { className: 'mission__fill' });
  raf(() => raf(() => fill.style.setProperty('--share', String(mission.target ? value / mission.target : 0))));
  return el('a', {
    className: `mission${mission.done ? ' mission--done' : ''}`,
    attrs: { href: copy.href },
    children: [
      el('span', { className: 'mission__icon', children: [icon(mission.done ? 'check' : copy.icon)] }),
      el('span', {
        className: 'mission__body',
        children: [
          el('span', { className: 'mission__title', text: copy.title }),
          el('span', {
            className: 'mission__track',
            attrs: { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': mission.target, 'aria-valuenow': value, 'aria-label': copy.title },
            children: [fill],
          }),
          el('span', { className: 'mission__count', text: mission.done ? 'Xong' : `${value} / ${mission.target}` }),
        ],
      }),
      xpChip(mission.xp, { done: mission.done }),
    ],
  });
}

export function badgeTile(badge) {
  return el('li', {
    className: `badge-tile${badge.earned ? ' badge-tile--earned' : ''}`,
    children: [
      el('span', { className: 'badge-tile__medal', attrs: { 'aria-hidden': 'true' }, children: [icon(badge.earned ? badge.icon : 'lock')] }),
      el('span', { className: 'badge-tile__name', text: badge.name }),
      el('span', {
        className: 'badge-tile__text',
        text: badge.earned ? badge.text : `${badge.value} / ${badge.target} · ${badge.text}`,
      }),
      el('span', { className: 'visually-hidden', text: badge.earned ? 'Đã đạt' : 'Chưa đạt' }),
    ],
  });
}

/* The initials avatar inside a ring showing progress to the next orbit. */
export function orbitAvatar(initialsText, orbit) {
  return el('div', {
    className: 'orbit-avatar',
    children: [
      orbit
        ? ring(orbit.into, orbit.span, { className: 'orbit-avatar__ring', children: [el('span', { className: 'orbit-avatar__initials', text: initialsText })] })
        : el('span', { className: 'orbit-avatar__plain', children: [el('span', { className: 'orbit-avatar__initials', text: initialsText })] }),
      orbit ? el('span', { className: 'orbit-avatar__level', text: `Orbit ${orbit.level}` }) : null,
    ],
  });
}

/* The header pill: comet and streak length, linking to the progress page. */
export function streakChip(stats) {
  return el('a', {
    className: `streak-chip${stats.active_today ? ' streak-chip--lit' : ''}`,
    attrs: {
      href: `${ROUTES.myLearning}#progress`,
      'aria-label': `Chuỗi ${stats.streak} ngày${stats.active_today ? ', hôm nay đã học' : ', hôm nay chưa học'}`,
    },
    children: [cometIcon(stats.active_today, 'streak-chip__icon'), el('span', { text: String(stats.streak) })],
  });
}
