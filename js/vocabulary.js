/* ORBITA — vocabulary flashcards
 *
 * Scope comes from the URL: ?lesson=<id> for one lesson, ?course=<id> for a
 * course, nothing for every word the student can see. Learned / still
 * learning is stored per word in vocabulary_progress.
 */

import { supabase, describeError } from './supabase.js';
import { ROUTES } from './config.js';
import { requireAuth } from './auth.js';
import { qs, el, clear, emptyState, setMessage, param, percent } from './utils.js';
import { progressBar } from './progress.js';
import { loadOutline, flattenLessons } from './courses.js';
import { pronunciationButton } from './lessons.js';

const FIELDS = 'id, lesson_id, term, phonetic, audio_path, part_of_speech, definition_en, meaning_vi, example, sort_order, created_at';

export async function initVocabulary() {
  const { session } = await requireAuth();

  const host = qs('#flashcards');
  const lessonId = param('lesson');
  const courseId = param('course');

  try {
    const { words, scope } = await loadWords(lessonId, courseId);
    qs('#vocab-scope').textContent = scope;

    if (!words.length) {
      emptyState(host, {
        title: 'No words to practise yet',
        text: 'Vocabulary appears here once your lessons include it.',
        action: { label: 'My Learning', href: ROUTES.myLearning },
      });
      return;
    }

    const { data, error } = await supabase
      .from('vocabulary_progress')
      .select('vocabulary_id, is_learned')
      .in('vocabulary_id', words.map((word) => word.id));
    if (error) throw error;
    const learned = new Set(data.filter((row) => row.is_learned).map((row) => row.vocabulary_id));

    runDeck(host, words, learned, session.user.id);
  } catch (error) {
    clear(host);
    host.append(el('p', { className: 'alert alert--error', text: describeError(error) }));
  }
}

async function loadWords(lessonId, courseId) {
  const order = (rows) =>
    [...rows].sort((a, b) => a.sort_order - b.sort_order || String(a.created_at).localeCompare(String(b.created_at)));

  if (lessonId) {
    const [words, lesson] = await Promise.all([
      supabase.from('vocabulary').select(FIELDS).eq('lesson_id', lessonId),
      supabase.from('lessons').select('title').eq('id', lessonId).maybeSingle(),
    ]);
    if (words.error) throw words.error;
    if (lesson.error) throw lesson.error;
    return { words: order(words.data), scope: lesson.data ? `Lesson · ${lesson.data.title}` : 'Lesson' };
  }

  if (courseId) {
    const [modules, course] = await Promise.all([
      loadOutline(courseId),
      supabase.from('courses').select('title').eq('id', courseId).maybeSingle(),
    ]);
    if (course.error) throw course.error;
    const lessons = flattenLessons(modules);
    const position = new Map(lessons.map((lesson, i) => [lesson.id, i]));
    if (!lessons.length) return { words: [], scope: course.data?.title ?? 'Course' };

    const { data, error } = await supabase.from('vocabulary').select(FIELDS).in('lesson_id', lessons.map((l) => l.id));
    if (error) throw error;
    /* Course order first, then each lesson's own word order. */
    const words = order(data).sort((a, b) => (position.get(a.lesson_id) ?? 0) - (position.get(b.lesson_id) ?? 0));
    return { words, scope: course.data ? `Course · ${course.data.title}` : 'Course' };
  }

  const { data, error } = await supabase.from('vocabulary').select(FIELDS).order('created_at');
  if (error) throw error;
  return { words: order(data), scope: 'All your vocabulary' };
}

function runDeck(host, words, learned, studentId) {
  let mode = words.some((word) => !learned.has(word.id)) ? 'learn' : 'all';
  let deck = [];
  let index = 0;
  let revealed = false;

  const filters = el('div', { className: 'chip-row', attrs: { role: 'group', 'aria-label': 'Which words' } });
  const summary = el('div', { className: 'flash-summary' });
  const stage = el('div', { className: 'flash-stage' });
  const message = el('p', { className: 'alert', attrs: { hidden: true, role: 'status' } });

  clear(host);
  host.append(summary, filters, message, stage);

  const chips = {
    learn: el('button', { className: 'chip', attrs: { type: 'button' } }),
    all: el('button', { className: 'chip', attrs: { type: 'button' } }),
  };
  for (const [value, chip] of Object.entries(chips)) {
    chip.addEventListener('click', () => {
      mode = value;
      buildDeck();
    });
    filters.append(chip);
  }

  function paintSummary() {
    const count = words.filter((word) => learned.has(word.id)).length;
    const pct = percent(count, words.length);
    clear(summary);
    summary.append(
      progressBar(pct, 'Words learned'),
      el('div', {
        className: 'progress-meta',
        children: [el('span', { text: `${count} of ${words.length} words learned` }), el('span', { text: `${pct}%` })],
      }),
    );
    chips.learn.textContent = `To learn · ${words.length - count}`;
    chips.all.textContent = `All · ${words.length}`;
    for (const [value, chip] of Object.entries(chips)) chip.setAttribute('aria-pressed', String(value === mode));
  }

  function buildDeck() {
    deck = mode === 'learn' ? words.filter((word) => !learned.has(word.id)) : [...words];
    index = 0;
    revealed = false;
    paintSummary();
    paintCard();
  }

  function paintCard() {
    clear(stage);
    if (!deck.length || index >= deck.length) {
      const done = el('div');
      emptyState(done, {
        title: mode === 'learn' && !deck.length ? 'Every word here is learned' : 'You reached the end of the deck',
        text: 'Go through all the words again whenever you want a refresher.',
      });
      const again = el('button', { className: 'btn btn--primary', text: 'Review all words', attrs: { type: 'button' } });
      again.addEventListener('click', () => {
        mode = 'all';
        buildDeck();
      });
      done.querySelector('.empty').append(el('div', { className: 'empty__action', children: [again] }));
      stage.append(done);
      return;
    }

    const word = deck[index];
    const isLearned = learned.has(word.id);

    const back = el('div', {
      className: 'flashcard__back',
      attrs: { hidden: !revealed },
      children: [
        word.part_of_speech ? el('p', { className: 'word__pos', text: word.part_of_speech }) : null,
        word.definition_en ? el('p', { className: 'flashcard__definition', text: word.definition_en }) : null,
        word.meaning_vi ? el('p', { className: 'flashcard__meaning', text: word.meaning_vi, attrs: { lang: 'vi' } }) : null,
        word.example ? el('p', { className: 'word__example', text: word.example }) : null,
      ],
    });

    const face = el('button', {
      className: 'flashcard__face',
      attrs: { type: 'button', 'aria-expanded': String(revealed) },
      children: [
        el('span', { className: 'flashcard__term', text: word.term }),
        word.phonetic ? el('span', { className: 'flashcard__phonetic', text: word.phonetic }) : null,
        el('span', { className: 'flashcard__hint', text: revealed ? 'Tap to hide the meaning' : 'Tap to show the meaning' }),
      ],
    });
    face.addEventListener('click', () => {
      revealed = !revealed;
      paintCard();
    });

    const audio = pronunciationButton(word);

    const stillLearning = el('button', { className: 'btn btn--secondary', text: 'Still learning', attrs: { type: 'button' } });
    const know = el('button', { className: 'btn btn--primary', text: 'I know this', attrs: { type: 'button' } });
    stillLearning.addEventListener('click', () => mark(word, false, [stillLearning, know]));
    know.addEventListener('click', () => mark(word, true, [stillLearning, know]));

    const prev = el('button', { className: 'icon-btn', text: '‹', attrs: { type: 'button', 'aria-label': 'Previous word', disabled: index === 0 } });
    const next = el('button', { className: 'icon-btn', text: '›', attrs: { type: 'button', 'aria-label': 'Next word' } });
    prev.addEventListener('click', () => move(-1));
    next.addEventListener('click', () => move(1));

    stage.append(
      el('article', {
        className: `flashcard${isLearned ? ' flashcard--learned' : ''}`,
        children: [
          el('div', {
            className: 'flashcard__top',
            children: [
              el('span', { className: 'text-subtle text-sm', text: `${index + 1} / ${deck.length}` }),
              isLearned ? el('span', { className: 'badge badge--success', text: 'Learned' }) : null,
              audio,
            ],
          }),
          face,
          back,
        ],
      }),
      el('div', { className: 'flash-actions', children: [stillLearning, know] }),
      el('div', { className: 'flash-nav', children: [prev, next] }),
    );
  }

  function move(step) {
    index = Math.min(deck.length, Math.max(0, index + step));
    revealed = false;
    paintCard();
  }

  async function mark(word, isLearned, buttons) {
    setMessage(message, '');
    for (const button of buttons) button.disabled = true;
    const { error } = await supabase
      .from('vocabulary_progress')
      .upsert({ student_id: studentId, vocabulary_id: word.id, is_learned: isLearned }, { onConflict: 'student_id,vocabulary_id' });
    if (error) {
      for (const button of buttons) button.disabled = false;
      setMessage(message, describeError(error));
      return;
    }
    if (isLearned) learned.add(word.id);
    else learned.delete(word.id);
    paintSummary();
    move(1);
  }

  /* Arrow keys page through the deck, for desk use. */
  document.addEventListener('keydown', (event) => {
    if (event.target instanceof Element && event.target.closest('input, textarea, select')) return;
    if (event.key === 'ArrowRight') move(1);
    else if (event.key === 'ArrowLeft' && index > 0) move(-1);
  });

  buildDeck();
}
