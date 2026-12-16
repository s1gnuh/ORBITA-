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
import { el, clear } from './utils.js';
import { toast, haptic } from './ui.js';
import { levelChip, progressBar } from './progress.js';
import { reducedMotion } from './gamify.js';

/* --- Data ------------------------------------------------------------------ */

/* Whether migration 004 has been run: until it has, pages read only the
 * columns that already exist and leave the curriculum extras out. Asked
 * once per page. */
let ready = null;
export function curriculumReady() {
  ready ??= supabase
    .from('practice_tasks')
    .select('id', { count: 'exact', head: true })
    .then(({ error }) => !error, () => false);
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
        el('p', { className: 'card__title', text: `No ${path.level.code} chapters yet` }),
        el('p', { className: 'text-muted', text: 'Chapters for this level appear here as soon as they are published. Browse other courses below in the meantime.' }),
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
  const change = el('button', { className: 'btn btn--quiet btn--sm', text: 'Change level', attrs: { type: 'button' } });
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
              el('p', { className: 'page-intro__eyebrow', text: 'Your path' }),
              el('h1', { className: 'path-head__title', text: path.level.name, attrs: { id: 'path-title' } }),
            ],
          }),
          change,
        ],
      }),
      progressBar(pct, `${path.level.code} progress`),
      el('p', { className: 'progress-meta', children: [el('span', { text: `${done} of ${topics.length} topics complete` }), el('span', { text: `${pct}%` })] }),
      skillBars(path.skills, { compact: true }),
      step
        ? el('a', {
            className: 'btn btn--primary btn--block',
            text: `Continue: ${step.label}`,
            attrs: { href: step.href },
          })
        : topics.length && done === topics.length
          ? el('p', { className: 'alert alert--success', text: `Every ${path.level.code} topic is complete. Choose the next level when you are ready.` })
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
    attrs: { role: 'list', 'aria-label': 'Progress by skill' },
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
            attrs: { role: 'progressbar', 'aria-label': `${row.label}: ${row.done} of ${row.total} lessons`, 'aria-valuemin': 0, 'aria-valuemax': row.total, 'aria-valuenow': row.done },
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
              el('p', { className: 'path-chapter__eyebrow', text: `Chapter ${index + 1}` }),
              el('h2', { className: 'path-chapter__title', text: chapter.title, attrs: { id: `chapter-${chapter.id}` } }),
              el('p', {
                className: 'path-chapter__meta',
                text: state === 'locked' ? 'Locked · finish the chapter before it' : `${done} of ${topics.length} topics complete`,
              }),
            ],
          }),
          el('a', {
            className: 'path-chapter__link',
            attrs: { href: `${ROUTES.course}?id=${chapter.id}`, 'aria-label': `Open ${chapter.title}` },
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
        : el('p', { className: 'text-subtle text-sm path-chapter__empty', text: 'Topics coming soon.' }),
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
const STATE_WORD = { done: 'Complete', current: 'Up next', open: 'Open', locked: 'Locked', empty: 'Coming soon' };

function topicNode(topic, index, chapter, chapterIndex, isCurrent) {
  const state = topicState(topic, isCurrent);
  const progress = topic.lessons_total ? `${topic.lessons_done} of ${topic.lessons_total} lessons` : '';
  const button = el('button', {
    className: 'path-node__stop',
    attrs: {
      type: 'button',
      'aria-label': `Topic ${index + 1}: ${topic.title}. ${STATE_WORD[state]}${progress ? `, ${progress}` : ''}`,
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
      state === 'current' ? el('span', { className: 'path-node__flag', text: 'Start', attrs: { 'aria-hidden': 'true' } }) : null,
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
  document.body.append(dialog);
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
  return { dialog, close };
}

function topicSheet(topic, index, chapter, chapterIndex, state) {
  const id = `topic-sheet-${topic.id}`;
  const open = topic.unlocked;
  const closeButton = el('button', { className: 'btn btn--secondary btn--block', text: 'Close', attrs: { type: 'button' } });

  const lessons = topic.lessons.map((lesson) => {
    const info = skillInfo(lesson.skill);
    const body = [
      el('span', { className: `row__icon skill-icon skill-icon--${lesson.skill ?? 'none'}`, attrs: { 'aria-hidden': 'true' }, children: [icon(lesson.done ? 'check' : info?.icon ?? 'learning')] }),
      el('span', {
        className: 'row__body',
        children: [
          el('span', { className: 'row__title', text: lesson.title }),
          el('span', { className: 'row__sub', text: [info?.long, lesson.done ? 'Completed' : null].filter(Boolean).join(' · ') || 'Lesson' }),
        ],
      }),
    ];
    return el('li', {
      children: [
        open
          ? el('a', { className: 'row row--interactive', attrs: { href: `${ROUTES.lesson}?id=${lesson.id}` }, children: [...body, el('span', { className: 'row__chevron', text: '›', attrs: { 'aria-hidden': 'true' } })] })
          : el('div', { className: 'row', children: body }),
      ],
    });
  });

  const assessment = topic.assessment;
  const step = open ? nextStep(topic) : null;

  const { close } = sheet(id, [
    el('p', { className: 'path-sheet__eyebrow', text: `Chapter ${chapterIndex + 1} · Topic ${index + 1}` }),
    el('h2', { className: 'sheet__title', text: topic.title, attrs: { id } }),
    topic.subject ? el('p', { className: 'path-sheet__subject', text: topic.subject }) : null,
    topic.description ? el('p', { className: 'sheet__body', text: topic.description }) : null,
    !open
      ? el('p', {
          className: 'alert alert--info',
          text: 'Locked. Complete the topic before it to open this one: pass its final assessment, or finish all its lessons if it has none.',
        })
      : null,
    topic.lessons.length
      ? el('ol', { className: 'list path-sheet__lessons', attrs: { role: 'list' }, children: lessons })
      : el('p', { className: 'text-muted text-sm', text: 'Lessons for this topic are on their way.' }),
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
                    ? `Final assessment · passed${assessment.best_pct !== null ? ` · best ${assessment.best_pct}%` : ''}`
                    : assessment.best_pct !== null
                      ? `Final assessment · best so far ${assessment.best_pct}%`
                      : 'Final assessment · pass it to open the next topic',
                }),
              ],
            }),
            open
              ? el('a', {
                  className: `btn btn--sm ${assessment.passed ? 'btn--secondary' : 'btn--primary'}`,
                  text: assessment.passed ? 'Review' : 'Take it',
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
        step ? el('a', { className: 'btn btn--primary btn--block', text: `${state === 'done' ? 'Review' : 'Continue'}: ${step.label}`, attrs: { href: step.href } }) : null,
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
      el('p', { className: 'page-intro__eyebrow', text: 'Your path' }),
      el('h1', { className: 'path-head__title', text: 'Which level are you starting from?', attrs: { id: 'level-picker-title' } }),
      el('p', { className: 'text-muted', text: 'Your path follows the CEFR levels. Pick the one that feels right; you can change it any time.' }),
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
          level.id === currentId ? el('span', { className: 'badge badge--success', text: 'Current' }) : el('span', { className: 'row__chevron', text: '›', attrs: { 'aria-hidden': 'true' } }),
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
    const cancel = el('button', { className: 'btn btn--secondary btn--block', text: 'Cancel', attrs: { type: 'button' } });
    const { dialog, close } = sheet('level-sheet-title', [
      el('h2', { className: 'sheet__title', text: 'Change your level', attrs: { id: 'level-sheet-title' } }),
      el('p', { className: 'sheet__body', text: 'Your progress in every level is kept. Switching only changes which path you see.' }),
      levelList(levels, currentId, (levelId) => { picked = levelId; close(); }),
      el('div', { className: 'sheet__actions', children: [cancel] }),
    ]);
    cancel.addEventListener('click', close);
    dialog.addEventListener('close', () => resolve(picked));
  });
}
