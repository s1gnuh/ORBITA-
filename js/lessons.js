/* ORBITA — lesson reader
 *
 * One lesson: its text, files, vocabulary, grammar and exercises, plus the
 * student's own controls (mark complete, bookmark) and a pager through the
 * course. Everything authored in admin is rendered as text, never as markup.
 */

import { supabase, describeError, openSigned } from './supabase.js';
import { ROUTES, BUCKETS, skillInfo } from './config.js';
import { requireAuth } from './auth.js';
import { icon } from './navigation.js';
import { qs, el, clear, emptyState, renderParagraphs, setMessage, setBusy, formatDuration, param } from './utils.js';
import { recordLessonView, setLessonComplete, levelChip } from './progress.js';
import { loadOutline, flattenLessons } from './courses.js';
import { checkRewards, trackStudyTime } from './gamify.js';
import { haptic } from './ui.js';
import { curriculumReady } from './path.js';
import { practiceSection, taskAudioUrls } from './practice.js';

/* Signed URLs for images and audio rendered inline. An hour comfortably
 * outlasts a reading session; PDFs are signed on demand when opened. */
const INLINE_URL_SECONDS = 3600;

export async function initLesson() {
  const { session } = await requireAuth();

  const host = qs('#lesson');
  const id = param('id');
  const studentId = session.user.id;
  trackStudyTime();

  try {
    if (!id) throw new Error('Không chỉ rõ bài học nào.');

    /* The curriculum columns exist only once migration 004 has run. */
    const curriculum = await curriculumReady();
    const { data: lesson, error } = await supabase
      .from('lessons')
      .select(curriculum
        ? 'id, title, description, content, skill, course_modules(id, title, subject, course_id, courses(id, title, levels(code)))'
        : 'id, title, description, content, course_modules(id, title, course_id, courses(id, title, levels(code)))')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;

    /* RLS returns nothing for a lesson the student is not enrolled in or that
     * is unpublished, so both cases land here. */
    if (!lesson || !lesson.course_modules?.courses) {
      clear(host);
      emptyState(host, {
        title: 'Bạn chưa mở được bài học này',
        text: 'Hãy mở chương của bài này từ lộ trình trước, hoặc bài học có thể đã được gỡ xuất bản.',
        action: { label: 'Mở lộ trình của bạn', href: ROUTES.explore },
      });
      return;
    }

    const course = lesson.course_modules.courses;
    document.title = `${lesson.title} · ORBITA`;
    qs('#lesson-course').textContent = course.title;

    const [modules, attachments, vocabulary, grammar, exercises, progress, bookmark, tasks] = await Promise.all([
      loadOutline(course.id),
      query(supabase.from('lesson_attachments').select('id, kind, storage_path, file_name, title, transcript, sort_order, created_at').eq('lesson_id', id)),
      query(supabase.from('vocabulary').select(`id, term, phonetic, audio_path, part_of_speech, definition_en, meaning_vi, example, ${curriculum ? 'example_vi, collocations, ' : ''}sort_order, created_at`).eq('lesson_id', id)),
      query(supabase.from('grammar_topics').select('id, title, explanation, rules, examples, sort_order, created_at').eq('lesson_id', id)),
      query(supabase.from('exercises').select('id, title, kind, duration_minutes, passing_score, sort_order, created_at').eq('lesson_id', id)),
      query(supabase.from('lesson_progress').select('status').eq('lesson_id', id).maybeSingle()),
      query(supabase.from('bookmarks').select('id').eq('lesson_id', id).maybeSingle()),
      curriculum
        ? query(supabase.from('practice_tasks').select('id, kind, prompt, model_answer, audio_path, sort_order, created_at').eq('lesson_id', id))
        : Promise.resolve([]),
    ]);

    const best = await bestScores(exercises.map((exercise) => exercise.id));

    /* Viewing is recorded in the background; failing to record it must not
     * block reading. */
    recordLessonView(studentId, id).catch((err) => console.warn('Could not record lesson view', err));

    clear(host);
    const lessons = flattenLessons(modules);
    const index = lessons.findIndex((item) => item.id === id);

    const skill = skillInfo(lesson.skill);
    host.append(
      el('div', {
        className: 'page-intro',
        children: [
          el('div', {
            className: 'card__top',
            children: [
              course.levels ? levelChip(course.levels.code) : null,
              skill
                ? el('span', { className: `skill-pill skill-pill--${skill.key}`, children: [icon(skill.icon), el('span', { text: skill.long })] })
                : null,
              el('span', {
                className: 'text-muted text-sm',
                text: index >= 0 ? `${lesson.course_modules.title} · Bài ${index + 1}/${lessons.length}` : lesson.course_modules.title,
              }),
            ],
          }),
          el('h1', { className: 'page-intro__title', text: lesson.title }),
          lesson.description ? el('p', { className: 'page-intro__lead', text: lesson.description }) : null,
        ],
      }),
    );

    host.append(bookmarkToggle(studentId, id, Boolean(bookmark)));

    const sections = [];
    if (lesson.content?.trim()) {
      const prose = el('div', { className: 'prose', attrs: { lang: 'en' } });
      renderParagraphs(prose, lesson.content);
      sections.push(el('section', { className: 'section', children: [prose] }));
    }

    const ordered = (rows) => [...rows].sort((a, b) => a.sort_order - b.sort_order || String(a.created_at).localeCompare(String(b.created_at)));

    if (attachments.length) sections.push(await mediaSection(ordered(attachments)));
    if (vocabulary.length) sections.push(vocabularySection(ordered(vocabulary), id));
    if (vocabulary.length && sections[0]?.querySelector('.prose')) highlightVocabulary(sections[0].querySelector('.prose'), vocabulary);
    if (grammar.length) sections.push(grammarSection(ordered(grammar)));
    if (tasks.length) sections.push(practiceSection(ordered(tasks), await taskAudioUrls(tasks, INLINE_URL_SECONDS)));
    if (exercises.length) sections.push(exercisesSection(ordered(exercises), best));

    if (!sections.length) {
      sections.push(el('p', { className: 'empty section', text: 'Bài học này chưa có nội dung.' }));
    }
    host.append(...sections);

    host.append(completeSection(studentId, id, progress?.status === 'completed'));
    host.append(pager(lessons, index, course.id));
  } catch (error) {
    clear(host);
    host.append(el('p', { className: 'alert alert--error', text: describeError(error) }));
  }
}

async function query(builder) {
  const { data, error } = await builder;
  if (error) throw error;
  return data;
}

/* exercise id -> best submitted attempt ({ pct, passed }). */
async function bestScores(exerciseIds) {
  const best = new Map();
  if (!exerciseIds.length) return best;
  const rows = await query(
    supabase
      .from('exercise_attempts')
      .select('exercise_id, score, max_score, passed')
      .in('exercise_id', exerciseIds)
      .not('submitted_at', 'is', null),
  );
  for (const row of rows) {
    const pct = row.max_score > 0 ? Math.round((row.score / row.max_score) * 100) : 0;
    const current = best.get(row.exercise_id);
    if (!current || pct > current.pct) best.set(row.exercise_id, { pct, passed: row.passed });
  }
  return best;
}

function sectionTitle(text) {
  return el('h2', { className: 'section__title section__title--spaced', text });
}

/* --- Files -------------------------------------------------------------- */

async function mediaSection(attachments) {
  const inline = attachments.filter((item) => item.kind !== 'pdf').map((item) => item.storage_path);
  const urls = new Map();
  if (inline.length) {
    const { data, error } = await supabase.storage.from(BUCKETS.media).createSignedUrls(inline, INLINE_URL_SECONDS);
    if (error) throw error;
    for (const row of data) if (row.signedUrl) urls.set(row.path, row.signedUrl);
  }

  const message = el('p', { className: 'alert', attrs: { hidden: true, role: 'status' } });
  const items = attachments.map((item) => {
    const label = item.title || item.file_name || 'Tệp chưa đặt tên';
    const url = urls.get(item.storage_path);

    if (item.kind === 'image') {
      return el('figure', {
        className: 'media',
        children: [
          url
            ? el('img', { className: 'media__image', attrs: { src: url, alt: item.title ?? '', loading: 'lazy', decoding: 'async' } })
            : el('p', { className: 'text-muted text-sm', text: 'Không tải được hình ảnh này.' }),
          item.title ? el('figcaption', { className: 'media__caption', text: item.title }) : null,
        ],
      });
    }

    if (item.kind === 'audio') {
      return el('div', {
        className: 'media media--panel',
        children: [
          el('p', { className: 'media__title', text: label }),
          url
            ? el('audio', { className: 'media__audio', attrs: { controls: true, preload: 'metadata', src: url } })
            : el('p', { className: 'text-muted text-sm', text: 'Không tải được bản ghi âm này.' }),
          item.transcript?.trim()
            ? el('details', {
                className: 'transcript',
                children: [
                  el('summary', { text: 'Bản ghi lời thoại' }),
                  (() => {
                    const body = el('div', { className: 'transcript__body', attrs: { lang: 'en' } });
                    renderParagraphs(body, item.transcript);
                    return body;
                  })(),
                ],
              })
            : null,
        ],
      });
    }

    const open = el('button', { className: 'btn btn--secondary btn--sm', text: 'Mở PDF', attrs: { type: 'button' } });
    open.addEventListener('click', () => openSigned(BUCKETS.media, item.storage_path, message));
    return el('div', {
      className: 'row',
      children: [
        el('span', { className: 'file-kind', text: 'PDF', attrs: { 'aria-hidden': 'true' } }),
        el('div', { className: 'row__body', children: [el('p', { className: 'row__title', text: label })] }),
        open,
      ],
    });
  });

  return el('section', {
    className: 'section',
    children: [sectionTitle('Tài liệu'), message, el('div', { className: 'stack', children: items })],
  });
}

/* --- Vocabulary --------------------------------------------------------- */

/* Pronunciation audio is fetched only when asked for, one signed URL at a
 * time, and the clip is reused for repeat plays. */
export function pronunciationButton(entry) {
  if (!entry.audio_path) return null;
  const button = el('button', {
    className: 'icon-btn icon-btn--audio',
    text: '▶',
    attrs: { type: 'button', 'aria-label': `Nghe phát âm của ${entry.term}` },
  });
  let audio = null;
  button.addEventListener('click', async () => {
    try {
      if (!audio) {
        button.disabled = true;
        const { data, error } = await supabase.storage.from(BUCKETS.media).createSignedUrl(entry.audio_path, INLINE_URL_SECONDS);
        if (error) throw error;
        audio = new Audio(data.signedUrl);
      }
      audio.currentTime = 0;
      await audio.play();
    } catch (err) {
      audio = null;
      button.title = describeError(err);
    } finally {
      button.disabled = false;
    }
  });
  return button;
}

function vocabularySection(entries, lessonId) {
  return el('section', {
    className: 'section',
    children: [
      el('div', {
        className: 'section__head',
        children: [
          el('h2', { className: 'section__title', text: 'Từ vựng' }),
          el('a', { className: 'section__link', text: 'Thẻ ghi nhớ', attrs: { href: `${ROUTES.vocabulary}?lesson=${lessonId}` } }),
        ],
      }),
      el('ul', {
        className: 'stack stack--tight plain-list',
        attrs: { role: 'list' },
        children: entries.map((entry) =>
          el('li', {
            className: 'word',
            attrs: { id: `word-${entry.id}`, tabindex: '-1' },
            children: [
              el('div', {
                className: 'word__head',
                children: [
                  el('div', {
                    className: 'word__heading',
                    children: [
                      el('span', { className: 'word__term', text: entry.term, attrs: { lang: 'en' } }),
                      entry.phonetic ? el('span', { className: 'word__phonetic', text: entry.phonetic, attrs: { lang: 'en' } }) : null,
                      entry.part_of_speech ? el('span', { className: 'word__pos', text: entry.part_of_speech }) : null,
                    ],
                  }),
                  pronunciationButton(entry),
                ],
              }),
              entry.definition_en ? el('p', { className: 'word__definition', text: entry.definition_en, attrs: { lang: 'en' } }) : null,
              entry.meaning_vi ? el('p', { className: 'word__meaning', text: entry.meaning_vi, attrs: { lang: 'vi' } }) : null,
              entry.example ? el('p', { className: 'word__example', text: entry.example, attrs: { lang: 'en' } }) : null,
              entry.example_vi ? el('p', { className: 'word__example-vi', text: entry.example_vi, attrs: { lang: 'vi' } }) : null,
              collocationList(entry.collocations),
            ],
          }),
        ),
      }),
    ],
  });
}

/* Collocations are entered one per line (or comma separated) and shown as
 * a row of small chips. */
export function collocationList(text) {
  const items = String(text ?? '').split(/[\n,;]/).map((item) => item.trim()).filter(Boolean);
  if (!items.length) return null;
  return el('div', {
    className: 'collocations',
    children: [
      el('span', { className: 'collocations__label', text: 'Cụm từ thường đi cùng' }),
      el('ul', {
        className: 'collocations__list plain-list',
        attrs: { role: 'list' },
        children: items.map((item) => el('li', { className: 'collocations__item', text: item, attrs: { lang: 'en' } })),
      }),
    ],
  });
}

/* Marks the lesson's own vocabulary where it appears in the reading text.
 * Each mark links to the word's card below, so a student meeting "commute"
 * mid-paragraph can check it in one tap. Whole words only, case-insensitive,
 * longest terms first so "look after" wins over "look". Works on text nodes,
 * so authored text is never parsed as markup. */
function highlightVocabulary(prose, entries) {
  const terms = entries
    .filter((entry) => entry.term?.trim())
    .map((entry) => ({ id: entry.id, term: entry.term.trim() }))
    .sort((a, b) => b.term.length - a.term.length);
  if (!terms.length) return;

  const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(${terms.map((t) => escape(t.term)).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  const byTerm = new Map(terms.map((t) => [t.term.toLowerCase(), t.id]));
  const marked = new Set();

  for (const paragraph of prose.querySelectorAll('p')) {
    const text = paragraph.textContent;
    pattern.lastIndex = 0;
    if (!pattern.test(text)) continue;
    pattern.lastIndex = 0;
    const parts = [];
    let last = 0;
    for (const match of text.matchAll(pattern)) {
      const id = byTerm.get(match[0].toLowerCase());
      if (!id) continue;
      parts.push(text.slice(last, match.index));
      /* Only the first appearance of each word is linked; later ones are
       * just tinted, so a paragraph does not turn into a wall of links. */
      parts.push(
        marked.has(id)
          ? el('mark', { className: 'vocab-mark', text: match[0] })
          : el('a', { className: 'vocab-mark vocab-mark--link', text: match[0], attrs: { href: `#word-${id}` } }),
      );
      marked.add(id);
      last = match.index + match[0].length;
    }
    parts.push(text.slice(last));
    paragraph.replaceChildren(...parts);
  }
}

/* --- Grammar ------------------------------------------------------------ */

function lines(text) {
  return String(text ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
}

function grammarSection(topics) {
  return el('section', {
    className: 'section',
    children: [
      sectionTitle('Ngữ pháp'),
      el('div', {
        className: 'stack',
        children: topics.map((topic) => {
          const explanation = el('div', { className: 'prose', attrs: { lang: 'en' } });
          renderParagraphs(explanation, topic.explanation);
          const rules = lines(topic.rules);
          const examples = lines(topic.examples);
          return el('article', {
            className: 'card stack grammar',
            children: [
              el('h3', { className: 'grammar__title', text: topic.title }),
              topic.explanation?.trim() ? explanation : null,
              rules.length
                ? el('div', {
                    children: [
                      el('h4', { className: 'grammar__label', text: 'Quy tắc' }),
                      el('ul', { className: 'grammar__list', children: rules.map((text) => el('li', { text })) }),
                    ],
                  })
                : null,
              examples.length
                ? el('div', {
                    children: [
                      el('h4', { className: 'grammar__label', text: 'Ví dụ' }),
                      el('ul', {
                        className: 'grammar__list grammar__list--examples',
                        children: examples.map((text) => el('li', { text })),
                      }),
                    ],
                  })
                : null,
            ],
          });
        }),
      }),
    ],
  });
}

/* --- Exercises ---------------------------------------------------------- */

function exercisesSection(exercises, best) {
  return el('section', {
    className: 'section',
    children: [
      sectionTitle('Luyện tập'),
      el('div', {
        className: 'list',
        children: exercises.map((exercise) => {
          const result = best.get(exercise.id);
          const sub = [
            exercise.kind === 'test' ? 'Bài kiểm tra' : 'Bài tập',
            exercise.duration_minutes ? formatDuration(exercise.duration_minutes) : null,
            exercise.passing_score ? `Điểm đạt ${exercise.passing_score}%` : null,
          ].filter(Boolean).join(' · ');
          return el('a', {
            className: 'row row--interactive',
            attrs: { href: `${ROUTES.exercise}?id=${exercise.id}` },
            children: [
              el('span', {
                className: `row__icon${result?.passed ? ' row__icon--done' : ''}`,
                children: [icon(result?.passed ? 'check' : 'pencil')],
              }),
              el('div', {
                className: 'row__body',
                children: [el('p', { className: 'row__title', text: exercise.title }), el('p', { className: 'row__sub', text: sub })],
              }),
              result
                ? el('span', {
                    className: `badge ${result.passed ? 'badge--success' : 'badge--warning'}`,
                    text: `Cao nhất ${result.pct}%`,
                  })
                : null,
              el('span', { className: 'row__chevron', text: '›', attrs: { 'aria-hidden': 'true' } }),
            ],
          });
        }),
      }),
    ],
  });
}

/* --- Student controls --------------------------------------------------- */

/* A header action, as in a reader app: the bookmark sits top right and
 * fills in when the lesson is saved. Errors still show in the page. */
function bookmarkToggle(studentId, lessonId, initiallySaved) {
  let saved = initiallySaved;
  const button = el('button', {
    className: 'app-header__action app-header__action--end bookmark-btn',
    attrs: { type: 'button', 'aria-label': 'Đánh dấu bài học này' },
    children: [icon('bookmark', 'app-header__icon')],
  });
  const message = el('p', { className: 'alert section', attrs: { hidden: true, role: 'status' } });

  const paint = () => {
    button.setAttribute('aria-pressed', String(saved));
    button.title = saved ? 'Đã đánh dấu' : 'Đánh dấu';
  };
  paint();

  button.addEventListener('click', async () => {
    setMessage(message, '');
    button.disabled = true;
    const { error } = saved
      ? await supabase.from('bookmarks').delete().eq('lesson_id', lessonId).eq('student_id', studentId)
      : await supabase.from('bookmarks').insert({ student_id: studentId, lesson_id: lessonId });
    button.disabled = false;
    if (error && error.code !== '23505') {
      setMessage(message, describeError(error));
      return;
    }
    saved = !saved;
    paint();
  });

  qs('.bookmark-btn')?.remove();
  qs('.app-header')?.append(button);
  return message;
}

function completeSection(studentId, lessonId, initiallyDone) {
  let done = initiallyDone;
  const button = el('button', { className: 'btn btn--block', attrs: { type: 'button' } });
  const status = el('p', { className: 'text-muted text-sm text-center', attrs: { role: 'status' } });
  const message = el('p', { className: 'alert', attrs: { hidden: true } });

  const paint = () => {
    button.className = `btn btn--block ${done ? 'btn--secondary' : 'btn--primary'}`;
    button.textContent = done ? 'Bỏ đánh dấu hoàn thành' : 'Đánh dấu hoàn thành bài học';
    status.textContent = done ? 'Bạn đã hoàn thành bài học này.' : '';
    status.hidden = !done;
  };
  paint();

  const section = el('section', { className: 'complete section', children: [status, message, button] });

  button.addEventListener('click', async () => {
    setMessage(message, '');
    setBusy(button, true, 'Đang lưu…');
    try {
      await setLessonComplete(studentId, lessonId, !done);
      done = !done;
      setBusy(button, false);
      paint();
      if (done) {
        haptic(15);
        section.classList.remove('complete--celebrate');
        void section.offsetWidth; /* restart the animation */
        section.classList.add('complete--celebrate');
        checkRewards(studentId);
      }
    } catch (error) {
      setBusy(button, false);
      setMessage(message, describeError(error));
    }
  });

  return section;
}

function pager(lessons, index, courseId) {
  const prev = index > 0 ? lessons[index - 1] : null;
  const next = index >= 0 && index < lessons.length - 1 ? lessons[index + 1] : null;

  const link = (lesson, direction) =>
    el('a', {
      className: `pager__link pager__link--${direction}`,
      attrs: { href: `${ROUTES.lesson}?id=${lesson.id}` },
      children: [
        el('span', { className: 'pager__label', text: direction === 'prev' ? '← Bài trước' : 'Bài sau →' }),
        el('span', { className: 'pager__title', text: lesson.title }),
      ],
    });

  return el('nav', {
    className: 'pager',
    attrs: { 'aria-label': 'Các bài học trong chương này' },
    children: [
      prev ? link(prev, 'prev') : el('span'),
      next
        ? link(next, 'next')
        : el('a', {
            className: 'pager__link pager__link--next',
            attrs: { href: `${ROUTES.course}?id=${courseId}` },
            children: [el('span', { className: 'pager__label', text: 'Đã học hết' }), el('span', { className: 'pager__title', text: 'Về trang chương' })],
          }),
    ],
  });
}
