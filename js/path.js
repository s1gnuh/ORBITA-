/* ORBITA — the learning path
 *
 * Level -> Chapter -> Topic -> Lesson, drawn as a winding trail of topic
 * stops under each chapter. Everything comes from curriculum_path()
 * (sql/functions.sql, migration 004), which also decides what is open:
 * topics open in order, each when the one before it is complete (its final
 * assessment passed, or every lesson done if it has none). Opening the path
 * enrols the student in each chapter as it unlocks.
 *
 * Without migration 004 the RPC is missing and the path is simply left out;
 * the catalogue below it works as before.
 */

import { supabase, describeError } from './supabase.js';
import { ROUTES, SKILLS, skillInfo } from './config.js';
import { icon } from './navigation.js';
import { el, clear, chevron } from './utils.js';
import { toast, haptic, presentDialog } from './ui.js';
import { levelChip, progressBar } from './progress.js';
import { reducedMotion } from './gamify.js';

/* --- Data ------------------------------------------------------------------ */

/* Whether migration 004 has been run: until it has, pages read only the
 * columns that already exist and leave the curriculum extras out. Asked
 * once per page, and a yes is remembered for the tab (a migration is never
 * undone), which saves a round trip before every lesson, flashcard and admin
 * page. A no is never remembered, so running the migration takes effect at
 * once. */
const READY_KEY = 'orbita-curriculum';
let ready = null;
export function curriculumReady() {
  try {
    if (sessionStorage.getItem(READY_KEY) === '1') ready ??= Promise.resolve(true);
  } catch { /* storage off: ask every time */ }
  ready ??= supabase
    .from('practice_tasks')
    .select('id', { count: 'exact', head: true })
    .then(({ error }) => {
      if (error) return false;
      try { sessionStorage.setItem(READY_KEY, '1'); } catch { /* storage off */ }
      return true;
    }, () => false);
  return ready;
}

/* The path of a level (default: the student's current level), or null when
 * the curriculum functions are not installed. */
export async function loadPath(levelId = null) {
  const { data, error } = await supabase.rpc('curriculum_path', levelId ? { p_level_id: levelId } : {});
  if (error) {
    if (error.code === 'PGRST202' || error.code === '42883') return null;
    throw error;
  }
  return data;
}

export async function setCurrentLevel(userId, levelId) {
  const { error } = await supabase.from('profiles').update({ current_level_id: levelId }).eq('id', userId);
  if (error) throw error;
}

async function loadLevels() {
  const { data, error } = await supabase.from('levels').select('id, code, name, description').order('sort_order');
  if (error) throw error;
  return data;
}

const allTopics = (path) => path.chapters.flatMap((chapter) => chapter.topics);

/* The stop the student is on: the first open topic not yet complete. */
export function currentTopic(path) {
  return allTopics(path).find((topic) => topic.unlocked && !topic.completed && !topic.empty) ?? null;
}

/* What to open next inside a topic: the first unfinished lesson, then the
 * final assessment. */
export function nextStep(topic) {
  if (!topic) return null;
  const lesson = topic.lessons.find((l) => !l.done);
  if (lesson) return { label: lesson.title, href: `${ROUTES.lesson}?id=${lesson.id}`, skill: lesson.skill };
  if (topic.assessment && !topic.assessment.passed) {
    return { label: topic.assessment.title, href: `${ROUTES.exercise}?id=${topic.assessment.exercise_id}`, skill: 'review' };
  }
  return null;
}

/* --- Path page (top of Explore) ------------------------------------------- */

export async function renderPath(host, userId) {
  let path;
  try {
    path = await loadPath();
  } catch (error) {
    clear(host);
    host.append(el('p', { className: 'alert alert--error', text: describeError(error) }));
    return;
  }
  if (!path) {
    host.hidden = true;
    return;
  }

  clear(host);
  host.hidden = false;

  const changeLevel = async () => {
    const levels = await loadLevels();
    const chosen = await levelSheet(levels, path.current_level_id);
    if (!chosen || chosen === path.current_level_id) return;
    try {
      await setCurrentLevel(userId, chosen);
      haptic();
      await renderPath(host, userId);
      host.scrollIntoView({ block: 'start' });
    } catch (error) {
      toast(describeError(error), { tone: 'error' });
    }
  };

  if (!path.level) {
    const levels = await loadLevels();
    host.append(levelPicker(levels, null, async (levelId) => {
      try {
        await setCurrentLevel(userId, levelId);
        haptic();
        await renderPath(host, userId);
      } catch (error) {
        toast(describeError(error), { tone: 'error' });
      }
    }));
    return;
  }

  host.append(pathHead(path, changeLevel));

  if (!path.chapters.length) {
    host.append(el('div', {
      className: 'card stack section',
      children: [
        el('p', { className: 'card__title', text: `Chưa có chương ${path.level.code}` }),
        el('p', { className: 'text-muted', text: 'Các chương của cấp độ này sẽ hiện ở đây ngay khi được xuất bản. Trong lúc chờ, hãy xem các chương khác bên dưới.' }),
      ],
    }));
    return;
  }

  const current = currentTopic(path);
  path.chapters.forEach((chapter, index) => host.append(chapterBlock(chapter, index, current)));

  /* Bring the student's stop into view, below the sticky header. */
  const stop = host.querySelector('.path-node--current');
  if (stop) {
    window.requestAnimationFrame(() => stop.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' }));
  }
}

function pathHead(path, onChangeLevel) {
  const topics = allTopics(path).filter((t) => !t.empty);
  const done = topics.filter((t) => t.completed).length;
  const pct = topics.length ? Math.round((done / topics.length) * 100) : 0;
  const step = nextStep(currentTopic(path));
  const change = el('button', { className: 'btn btn--quiet btn--sm', text: 'Đổi cấp độ', attrs: { type: 'button' } });
  change.addEventListener('click', onChangeLevel);

  return el('section', {
    className: 'path-head section',
    attrs: { 'aria-labelledby': 'path-title' },
    children: [
      el('div', {
        className: 'path-head__top',
        children: [
          levelChip(path.level.code),
          el('div', {
            className: 'path-head__text',
            children: [
              el('p', { className: 'page-intro__eyebrow', text: 'Lộ trình của bạn' }),
              el('h1', { className: 'path-head__title', text: path.level.name, attrs: { id: 'path-title' } }),
            ],
          }),
          change,
        ],
      }),
      progressBar(pct, `Tiến độ ${path.level.code}`),
      el('p', { className: 'progress-meta', children: [el('span', { text: `${done}/${topics.length} chủ đề đã xong` }), el('span', { text: `${pct}%` })] }),
      skillBars(path.skills, { compact: true }),
      step
        ? el('a', {
            className: 'btn btn--primary btn--block',
            text: `Tiếp tục: ${step.label}`,
            attrs: { href: step.href },
          })
        : topics.length && done === topics.length
          ? el('p', { className: 'alert alert--success', text: `Bạn đã hoàn thành mọi chủ đề ${path.level.code}. Hãy chọn cấp độ tiếp theo khi bạn sẵn sàng.` })
          : null,
    ],
  });
}

/* Progress per skill: lessons of that skill completed across the level. */
export function skillBars(skills, { compact = false } = {}) {
  const byKey = new Map((skills ?? []).map((s) => [s.skill, s]));
  const rows = SKILLS.filter((s) => byKey.has(s.key)).map((s) => ({ ...s, ...byKey.get(s.key) }));
  if (!rows.length) return null;
  return el('ul', {
    className: `skill-bars plain-list${compact ? ' skill-bars--compact' : ''}`,
    attrs: { role: 'list', 'aria-label': 'Tiến độ theo kỹ năng' },
    children: rows.map((row) => {
      const fill = el('span', { className: 'skill-bars__fill' });
      fill.style.setProperty('--share', String(row.total ? row.done / row.total : 0));
      return el('li', {
        className: `skill-bars__item skill-bars__item--${row.key}`,
        children: [
          el('span', { className: 'skill-bars__icon', attrs: { 'aria-hidden': 'true' }, children: [icon(row.icon)] }),
          el('span', { className: 'skill-bars__label', text: row.label }),
          el('span', { className: 'skill-bars__count', text: `${row.done}/${row.total}` }),
          el('span', {
            className: 'skill-bars__track',
            attrs: { role: 'progressbar', 'aria-label': `${row.label}: ${row.done}/${row.total} bài học`, 'aria-valuemin': 0, 'aria-valuemax': row.total, 'aria-valuenow': row.done },
            children: [fill],
          }),
        ],
      });
    }),
  });
}

/* The trail swings left and right, like a path up a hill. */
const SWING = [0, 1, 2, 1, 0, -1, -2, -1];

function chapterBlock(chapter, index, current) {
  const topics = chapter.topics.filter((t) => !t.empty);
  const done = topics.filter((t) => t.completed).length;
  const state = chapter.completed ? 'done' : chapter.unlocked ? 'open' : 'locked';

  return el('section', {
    className: `path-chapter path-chapter--${state}`,
    attrs: { 'aria-labelledby': `chapter-${chapter.id}` },
    children: [
      el('header', {
        className: 'path-chapter__head',
        children: [
          el('div', {
            className: 'path-chapter__text',
            children: [
              el('p', { className: 'path-chapter__eyebrow', text: `Chương ${index + 1}` }),
              el('h2', { className: 'path-chapter__title', text: chapter.title, attrs: { id: `chapter-${chapter.id}` } }),
              el('p', {
                className: 'path-chapter__meta',
                text: state === 'locked' ? 'Đã khóa · hoàn thành chương trước đó' : `${done}/${topics.length} chủ đề đã xong`,
              }),
            ],
          }),
          el('a', {
            className: 'path-chapter__link',
            attrs: { href: `${ROUTES.course}?id=${chapter.id}`, 'aria-label': `Mở ${chapter.title}` },
            children: [icon(state === 'locked' ? 'lock' : state === 'done' ? 'check' : 'chevron')],
          }),
        ],
      }),
      chapter.topics.length
        ? el('ol', {
            className: 'path-track plain-list',
            attrs: { role: 'list' },
            children: chapter.topics.map((topic, i) => topicNode(topic, i, chapter, index, topic === current)),
          })
        : el('p', { className: 'text-subtle text-sm path-chapter__empty', text: 'Các chủ đề sắp ra mắt.' }),
    ],
  });
}

function topicState(topic, isCurrent) {
  if (topic.empty) return 'empty';
  if (topic.completed) return 'done';
  if (isCurrent) return 'current';
  return topic.unlocked ? 'open' : 'locked';
}

const STATE_ICON = { done: 'check', current: 'star', open: 'play', locked: 'lock', empty: 'clock' };
const STATE_WORD = { done: 'Đã xong', current: 'Tiếp theo', open: 'Đã mở', locked: 'Đã khóa', empty: 'Sắp ra mắt' };

function topicNode(topic, index, chapter, chapterIndex, isCurrent) {
  const state = topicState(topic, isCurrent);
  const progress = topic.lessons_total ? `${topic.lessons_done}/${topic.lessons_total} bài học` : '';
  const button = el('button', {
    className: 'path-node__stop',
    attrs: {
      type: 'button',
      'aria-label': `Chủ đề ${index + 1}: ${topic.title}. ${STATE_WORD[state]}${progress ? `, ${progress}` : ''}`,
      ...(isCurrent ? { 'aria-current': 'step' } : {}),
    },
    children: [icon(STATE_ICON[state])],
  });
  button.addEventListener('click', () => {
    haptic();
    topicSheet(topic, index, chapter, chapterIndex, state);
  });

  const node = el('li', {
    className: `path-node path-node--${state}`,
    children: [
      button,
      state === 'current' ? el('span', { className: 'path-node__flag', text: 'Bắt đầu', attrs: { 'aria-hidden': 'true' } }) : null,
      el('span', {
        className: 'path-node__label',
        attrs: { 'aria-hidden': 'true' },
        children: [
          el('span', { className: 'path-node__title', text: topic.title }),
          topic.subject ? el('span', { className: 'path-node__subject', text: topic.subject }) : null,
        ],
      }),
    ],
  });
  node.style.setProperty('--swing', String(SWING[index % SWING.length]));
  if (topic.lessons_total && state !== 'done') {
    node.style.setProperty('--share', String(topic.lessons_done / topic.lessons_total));
  }
  return node;
}

/* --- Sheets ----------------------------------------------------------------- */

function sheet(labelledBy, children) {
  const dialog = el('dialog', {
    className: 'sheet path-sheet',
    attrs: { 'aria-labelledby': labelledBy },
    children: [el('div', { className: 'sheet__handle', attrs: { 'aria-hidden': 'true' } }), ...children],
  });
  const opener = document.activeElement;
  let closed = false;
  const close = () => {
    if (closed) return;
    if (typeof dialog.close === 'function') {
      if (dialog.open) dialog.close();
      return;
    }
    /* No <dialog> support: the fallback opened it as a plain element. */
    dialog.removeAttribute('open');
    dialog.dispatchEvent(new Event('close'));
  };
  dialog.addEventListener('close', () => {
    closed = true;
    dialog.remove();
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
  });
  dialog.addEventListener('click', (event) => { if (event.target === dialog) close(); });
  presentDialog(dialog);
  return { dialog, close };
}

function topicSheet(topic, index, chapter, chapterIndex, state) {
  const id = `topic-sheet-${topic.id}`;
  const open = topic.unlocked;
  const closeButton = el('button', { className: 'btn btn--secondary btn--block', text: 'Đóng', attrs: { type: 'button' } });

  const lessons = topic.lessons.map((lesson) => {
    const info = skillInfo(lesson.skill);
    const body = [
      el('span', { className: `row__icon skill-icon skill-icon--${lesson.skill ?? 'none'}`, attrs: { 'aria-hidden': 'true' }, children: [icon(lesson.done ? 'check' : info?.icon ?? 'learning')] }),
      el('span', {
        className: 'row__body',
        children: [
          el('span', { className: 'row__title', text: lesson.title }),
          el('span', { className: 'row__sub', text: [info?.long, lesson.done ? 'Đã hoàn thành' : null].filter(Boolean).join(' · ') || 'Bài học' }),
        ],
      }),
    ];
    return el('li', {
      children: [
        open
          ? el('a', { className: 'row row--interactive', attrs: { href: `${ROUTES.lesson}?id=${lesson.id}` }, children: [...body, chevron()] })
          : el('div', { className: 'row', children: body }),
      ],
    });
  });

  const assessment = topic.assessment;
  const step = open ? nextStep(topic) : null;

  const { close } = sheet(id, [
    el('p', { className: 'path-sheet__eyebrow', text: `Chương ${chapterIndex + 1} · Chủ đề ${index + 1}` }),
    el('h2', { className: 'sheet__title', text: topic.title, attrs: { id } }),
    topic.subject ? el('p', { className: 'path-sheet__subject', text: topic.subject }) : null,
    topic.description ? el('p', { className: 'sheet__body', text: topic.description }) : null,
    !open
      ? el('p', {
          className: 'alert alert--info',
          text: 'Đã khóa. Hãy hoàn thành chủ đề trước đó để mở chủ đề này: vượt qua bài đánh giá cuối, hoặc học hết các bài nếu chủ đề đó không có bài đánh giá.',
        })
      : null,
    topic.lessons.length
      ? el('ol', { className: 'list path-sheet__lessons', attrs: { role: 'list' }, children: lessons })
      : el('p', { className: 'text-muted text-sm', text: 'Các bài học của chủ đề này sắp được thêm vào.' }),
    assessment
      ? el('div', {
          className: `path-sheet__assessment${assessment.passed ? ' is-passed' : ''}`,
          children: [
            el('span', { className: 'row__icon', attrs: { 'aria-hidden': 'true' }, children: [icon(assessment.passed ? 'trophy' : 'target')] }),
            el('span', {
              className: 'row__body',
              children: [
                el('span', { className: 'row__title', text: assessment.title }),
                el('span', {
                  className: 'row__sub',
                  text: assessment.passed
                    ? `Đánh giá cuối · đã đạt${assessment.best_pct !== null ? ` · cao nhất ${assessment.best_pct}%` : ''}`
                    : assessment.best_pct !== null
                      ? `Đánh giá cuối · cao nhất cho đến nay ${assessment.best_pct}%`
                      : 'Đánh giá cuối · vượt qua để mở chủ đề tiếp theo',
                }),
              ],
            }),
            open
              ? el('a', {
                  className: `btn btn--sm ${assessment.passed ? 'btn--secondary' : 'btn--primary'}`,
                  text: assessment.passed ? 'Xem lại' : 'Làm bài',
                  attrs: { href: `${ROUTES.exercise}?id=${assessment.exercise_id}` },
                })
              : null,
          ],
        })
      : null,
    el('div', {
      className: 'sheet__actions',
      children: [
        closeButton,
        step ? el('a', { className: 'btn btn--primary btn--block', text: `${state === 'done' ? 'Xem lại' : 'Tiếp tục'}: ${step.label}`, attrs: { href: step.href } }) : null,
      ],
    }),
  ]);
  closeButton.addEventListener('click', close);
}

/* The level list, used inline (first visit) and in the Change level sheet. */
function levelPicker(levels, currentId, onPick) {
  return el('section', {
    className: 'card stack section level-picker',
    attrs: { 'aria-labelledby': 'level-picker-title' },
    children: [
      el('p', { className: 'page-intro__eyebrow', text: 'Lộ trình của bạn' }),
      el('h1', { className: 'path-head__title', text: 'Bạn bắt đầu từ cấp độ nào?', attrs: { id: 'level-picker-title' } }),
      el('p', { className: 'text-muted', text: 'Lộ trình của bạn theo các cấp độ CEFR. Hãy chọn cấp độ thấy phù hợp, bạn có thể đổi bất cứ lúc nào.' }),
      levelList(levels, currentId, onPick),
    ],
  });
}

function levelList(levels, currentId, onPick) {
  return el('ul', {
    className: 'list level-list plain-list',
    attrs: { role: 'list' },
    children: levels.map((level) => {
      const button = el('button', {
        className: `row row--interactive level-list__item${level.id === currentId ? ' is-current' : ''}`,
        attrs: { type: 'button', ...(level.id === currentId ? { 'aria-current': 'true' } : {}) },
        children: [
          levelChip(level.code),
          el('span', {
            className: 'row__body',
            children: [
              el('span', { className: 'row__title', text: level.name }),
              level.description ? el('span', { className: 'row__sub', text: level.description }) : null,
            ],
          }),
          level.id === currentId ? el('span', { className: 'badge badge--success', text: 'Hiện tại' }) : chevron(),
        ],
      });
      button.addEventListener('click', () => onPick(level.id));
      return el('li', { children: [button] });
    }),
  });
}

function levelSheet(levels, currentId) {
  return new Promise((resolve) => {
    let picked = null;
    const cancel = el('button', { className: 'btn btn--secondary btn--block', text: 'Hủy', attrs: { type: 'button' } });
    const { dialog, close } = sheet('level-sheet-title', [
      el('h2', { className: 'sheet__title', text: 'Đổi cấp độ của bạn', attrs: { id: 'level-sheet-title' } }),
      el('p', { className: 'sheet__body', text: 'Tiến độ ở mọi cấp độ đều được giữ lại. Việc đổi chỉ thay đổi lộ trình bạn đang xem.' }),
      levelList(levels, currentId, (levelId) => { picked = levelId; close(); }),
      el('div', { className: 'sheet__actions', children: [cancel] }),
    ]);
    cancel.addEventListener('click', close);
    dialog.addEventListener('close', () => resolve(picked));
  });
}
