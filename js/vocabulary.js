/* ORBITA — vocabulary flashcards, Anki style
 *
 * A deck is the set of words in scope: ?lesson=<id>, ?course=<id>, or
 * nothing for every word the student can see. The deck screen shows what is
 * due; a study session shows the front, reveals the back, and the student
 * rates recall (Again / Hard / Good / Easy). js/srs.js turns the rating into
 * the next due date, stored per word in vocabulary_progress.
 */

import { supabase, describeError, isNetworkError } from './supabase.js';
import { ROUTES } from './config.js';
import { requireAuth } from './auth.js';
import { qs, el, clear, emptyState, setMessage, param, formatDate, byOrder } from './utils.js';
import { loadOutline, flattenLessons } from './courses.js';
import { pronunciationButton, collocationList } from './lessons.js';
import { curriculumReady } from './path.js';
import { getDailyNewCards } from './preferences.js';
import { haptic, debounce } from './ui.js';
import { loadStats, checkRewards, trackStudyTime, xpChip, cometIcon } from './gamify.js';
import {
  deckKey, saveDeck, loadDeck, recordAnswer, pendingCards, flushPending,
} from './offline.js';
import {
  RATINGS, newCard, schedule, previewIntervals, deckCounts, nextCard, nextDueAt, startOfToday,
} from './srs.js';

const WORD_FIELDS = 'id, lesson_id, term, phonetic, audio_path, part_of_speech, definition_en, meaning_vi, example, sort_order, created_at';
/* With migration 004, words also carry a Vietnamese example and collocations. */
const wordFields = async () => ((await curriculumReady()) ? `${WORD_FIELDS}, example_vi, collocations` : WORD_FIELDS);
const CARD_FIELDS = 'vocabulary_id, state, step, ease, interval_days, due_at, reps, lapses, last_reviewed_at';
const STATE_LABELS = { new: 'Mới', learning: 'Đang học', relearning: 'Học lại', review: 'Ôn tập' };

let host;
let studentId;
let deck = [];
let newLeft = 0;
let onKey = null;
/* Offline study: the deck came from this device, and answers that have not
 * reached the server yet (js/offline.js). */
let offline = false;
let pending = 0;
let overviewShown = false;

export async function initVocabulary() {
  const { session } = await requireAuth();
  host = qs('#flashcards');
  studentId = session.user.id;
  trackStudyTime();
  window.addEventListener('online', syncPending);

  /* Answers given offline earlier go out first, so the schedule read next is current. */
  await flushPending(studentId);
  const lessonId = param('lesson');
  const courseId = param('course');
  const id = deckKey(lessonId, courseId);

  try {
    const { words, scope } = await loadWords(lessonId, courseId);
    qs('#vocab-scope').textContent = scope;

    if (!words.length) {
      emptyState(host, {
        title: 'Chưa có từ nào để học',
        text: 'Từ vựng sẽ hiện ở đây khi các bài học của bạn có từ vựng.',
        action: { label: 'Học tập', href: ROUTES.myLearning },
      });
      return;
    }

    const [progress, introduced] = await Promise.all([
      supabase.from('vocabulary_progress').select(CARD_FIELDS).in('vocabulary_id', words.map((w) => w.id)),
      /* New cards started today, across every deck, so switching decks does
       * not get round the daily limit. */
      supabase
        .from('vocabulary_progress')
        .select('id', { count: 'exact', head: true })
        .gte('created_at', startOfToday().toISOString())
        .gt('reps', 0),
    ]);
    if (progress.error) throw progress.error;
    if (introduced.error) throw introduced.error;

    const queued = await pendingCards(studentId);
    pending = queued.size;
    const rows = new Map(progress.data.map((row) => [row.vocabulary_id, queued.get(row.vocabulary_id) ?? row]));
    offline = false;
    buildDeck(words, rows, introduced.count ?? 0);
    /* Keep it for the next time there is no connection. */
    saveDeck(studentId, id, { scope, words, cards: progress.data, introduced: introduced.count ?? 0 });

    showOverview();
  } catch (error) {
    if (isNetworkError(error) && (await openSaved(id))) return;
    clear(host);
    host.append(
      isNetworkError(error)
        ? el('p', {
            className: 'alert alert--info',
            text: 'Chưa có mạng, và bộ thẻ này chưa được lưu trên máy. Hãy mở nó một lần khi có mạng; sau đó bạn có thể học ngoại tuyến.',
          })
        : el('p', { className: 'alert alert--error', text: describeError(error) }),
    );
  }
}

function buildDeck(words, rows, introduced) {
  deck = words.map((word) => {
    const row = rows.get(word.id);
    const card = row && row.state !== 'new' ? { ...newCard(), ...row, ease: Number(row.ease) } : newCard();
    return { ...card, id: word.id, word };
  });
  newLeft = Math.max(0, getDailyNewCards() - introduced);
}

/* The copy of this deck kept on the device, when the server cannot be reached. */
async function openSaved(id) {
  const saved = await loadDeck(studentId, id);
  if (!saved?.words.length) return false;
  const queued = await pendingCards(studentId);
  pending = queued.size;
  offline = true;
  qs('#vocab-scope').textContent = saved.scope;
  const rows = new Map(saved.words.map((w) => [w.id, queued.get(w.id) ?? saved.cards.get(w.id)]).filter(([, row]) => row));
  buildDeck(saved.words, rows, saved.introduced);
  showOverview();
  return true;
}

/* Back online: send the waiting answers and refresh the note. */
async function syncPending() {
  const { kept } = await flushPending(studentId);
  pending = kept;
  if (overviewShown) showOverview();
}

/* What the student needs to know about the connection, or nothing. */
function connectionNote() {
  if (!offline && !pending) return null;
  const parts = [];
  if (offline) parts.push(`Bạn đang học bằng bộ thẻ đã lưu trên máy.${navigator.onLine ? ' Đã có mạng trở lại: hãy tải lại trang để cập nhật bộ thẻ.' : ''}`);
  if (pending) parts.push(`${pending} thẻ đã chấm đang chờ đồng bộ; chúng sẽ được gửi khi có mạng.`);
  return el('p', { className: 'alert alert--info section-gap', text: parts.join(' ') });
}

async function loadWords(lessonId, courseId) {
  const order = (rows) =>
    [...rows].sort(byOrder);

  if (lessonId) {
    const [words, lesson] = await Promise.all([
      supabase.from('vocabulary').select(await wordFields()).eq('lesson_id', lessonId),
      supabase.from('lessons').select('title').eq('id', lessonId).maybeSingle(),
    ]);
    if (words.error) throw words.error;
    if (lesson.error) throw lesson.error;
    return { words: order(words.data), scope: lesson.data ? `Bài học · ${lesson.data.title}` : 'Bài học' };
  }

  if (courseId) {
    const [modules, course] = await Promise.all([
      loadOutline(courseId),
      supabase.from('courses').select('title').eq('id', courseId).maybeSingle(),
    ]);
    if (course.error) throw course.error;
    const lessons = flattenLessons(modules);
    const position = new Map(lessons.map((lesson, i) => [lesson.id, i]));
    if (!lessons.length) return { words: [], scope: course.data?.title ?? 'Chương' };

    const { data, error } = await supabase.from('vocabulary').select(await wordFields()).in('lesson_id', lessons.map((l) => l.id));
    if (error) throw error;
    /* Course order first, then each lesson's own word order. */
    const words = order(data).sort((a, b) => (position.get(a.lesson_id) ?? 0) - (position.get(b.lesson_id) ?? 0));
    return { words, scope: course.data ? `Chương · ${course.data.title}` : 'Chương' };
  }

  const { data, error } = await supabase.from('vocabulary').select(await wordFields()).order('created_at');
  if (error) throw error;
  return { words: order(data), scope: 'Toàn bộ từ vựng của bạn' };
}

function setKeys(handler) {
  if (onKey) document.removeEventListener('keydown', onKey);
  onKey = handler;
  if (handler) document.addEventListener('keydown', handler);
}

/* --- Deck overview ------------------------------------------------------ */

function countBox(value, label, variant) {
  return el('div', {
    className: `deck-count deck-count--${variant}`,
    children: [el('span', { className: 'deck-count__value', text: String(value) }), el('span', { className: 'deck-count__label', text: label })],
  });
}

function dueText(card, now) {
  if (card.state === 'new') return 'Mới';
  const due = new Date(card.due_at);
  if (due <= now) return `${STATE_LABELS[card.state]} · đến hạn ngay`;
  const sameDay = due.toDateString() === now.toDateString();
  return `${STATE_LABELS[card.state]} · hạn ${sameDay ? due.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : formatDate(due)}`;
}

function showOverview() {
  setKeys(null);
  overviewShown = true;
  const now = new Date();
  const counts = deckCounts(deck, newLeft, now);
  const studyable = Boolean(nextCard(deck, newLeft, now));
  const graduated = deck.filter((card) => card.state === 'review').length;

  const study = el('button', {
    className: 'btn btn--primary btn--block',
    text: 'Học ngay',
    attrs: { type: 'button', disabled: !studyable },
  });
  study.addEventListener('click', () => startSession());

  const upcoming = nextDueAt(deck);
  const limitReached = deck.some((card) => card.state === 'new') && newLeft === 0;
  const finished = !studyable
    ? el('p', {
        className: 'alert alert--success',
        text: limitReached
          ? `Hôm nay bạn đã học xong bộ thẻ này. Đã đủ giới hạn ${getDailyNewCards()} thẻ mới mỗi ngày; ngày mai sẽ có thêm.`
          : `Bạn đã học xong bộ thẻ này lúc này.${upcoming ? ` Thẻ tiếp theo đến hạn ${upcoming.toDateString() === now.toDateString() ? 'vào cuối hôm nay' : formatDate(upcoming)}.` : ''}`,
      })
    : null;

  const list = el('ul', {
    className: 'list list--flush deck-browse__list',
    attrs: { role: 'list' },
    children: deck.map((card) =>
      el('li', {
        className: 'row',
        children: [
          el('div', {
            className: 'row__body',
            children: [
              el('p', { className: 'row__title', text: card.word.term }),
              el('p', { className: 'row__sub', text: [card.word.meaning_vi, card.word.definition_en].filter(Boolean).join(' · ') }),
            ],
          }),
          el('span', { className: `badge${card.state === 'review' ? ' badge--success' : ''}`, text: dueText(card, now) }),
        ],
      }),
    ),
  });

  clear(host);
  host.append(
    connectionNote(),
    el('div', {
      className: 'deck-counts section-gap',
      children: [countBox(counts.new, 'Mới', 'new'), countBox(counts.learning, 'Đang học', 'learning'), countBox(counts.review, 'Cần ôn', 'review')],
    }),
    el('div', { className: 'stack section-gap', children: [finished, study] }),
    el('p', {
      className: 'text-muted text-sm section-gap',
      text: `${deck.length} thẻ trong bộ này · ${graduated} thẻ đã thuộc · tối đa ${getDailyNewCards()} thẻ mới mỗi ngày.`,
    }),
    el('details', {
      className: 'card deck-browse',
      children: [el('summary', { text: `Xem tất cả thẻ (${deck.length})` }), list],
    }),
  );
}

/* --- Study session ------------------------------------------------------ */

function startSession() {
  overviewShown = false;
  let reviewsDone = 0;
  /* XP before the session, to report what it earned at the end. */
  const before = loadStats(studentId);
  /* Missions and badges are announced as they happen, a moment after the
   * last answer rather than on every card. */
  const announce = debounce(() => checkRewards(studentId, { xpToast: false }), 1500);

  const finish = () => (reviewsDone ? sessionSummary(reviewsDone, before) : showOverview());

  const show = () => {
    const now = new Date();
    const card = nextCard(deck, newLeft, now, { reviewsDone });
    if (!card) {
      finish();
      return;
    }
    render(card, now);
  };

  function render(card, now) {
    const counts = deckCounts(deck, newLeft, now);
    const word = card.word;
    const message = el('p', { className: 'alert', attrs: { hidden: true, role: 'alert' } });
    let revealed = false;
    let saving = false;

    const end = el('button', { className: 'btn btn--quiet btn--sm', text: 'Kết thúc', attrs: { type: 'button' } });
    end.addEventListener('click', () => finish());

    /* The queue the current card came from is underlined, as in Anki. */
    const current = card.state === 'new' ? 'new' : card.state === 'review' ? 'review' : 'learning';
    const count = (variant, value) =>
      el('span', { className: `study-count study-count--${variant}${current === variant ? ' is-current' : ''}`, text: String(value) });
    const left = counts.new + counts.learning + counts.review;
    const share = reviewsDone + left ? reviewsDone / (reviewsDone + left) : 0;
    const fill = el('span', { className: 'study-progress__fill' });
    fill.style.setProperty('--share', String(share));
    const bar = el('div', {
      className: 'study-bar',
      children: [
        el('p', {
          className: 'study-bar__counts',
          attrs: { 'aria-label': `${counts.new} mới, ${counts.learning} đang học, ${counts.review} cần ôn` },
          children: [count('new', counts.new), count('learning', counts.learning), count('review', counts.review)],
        }),
        end,
      ],
    });
    const progress = el('div', {
      className: 'study-progress',
      attrs: { role: 'progressbar', 'aria-label': 'Tiến độ buổi học', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(share * 100) },
      children: [fill],
    });

    const back = el('div', {
      className: 'flashcard__back',
      attrs: { hidden: true },
      children: [
        word.part_of_speech ? el('p', { className: 'word__pos', text: word.part_of_speech }) : null,
        word.meaning_vi ? el('p', { className: 'flashcard__meaning', text: word.meaning_vi, attrs: { lang: 'vi' } }) : null,
        word.definition_en ? el('p', { className: 'flashcard__definition', text: word.definition_en, attrs: { lang: 'en' } }) : null,
        word.example ? el('p', { className: 'word__example', text: word.example, attrs: { lang: 'en' } }) : null,
        word.example_vi ? el('p', { className: 'word__example-vi', text: word.example_vi, attrs: { lang: 'vi' } }) : null,
        collocationList(word.collocations),
      ],
    });

    const reveal = el('button', { className: 'btn btn--primary btn--block', text: 'Hiện đáp án', attrs: { type: 'button' } });

    const intervals = previewIntervals(card, now);
    const answers = el('div', {
      className: 'rate-buttons',
      attrs: { hidden: true, role: 'group', 'aria-label': 'Bạn nhớ tốt đến đâu?' },
      children: RATINGS.map((rating) => {
        const button = el('button', {
          className: `rate rate--${rating.key}`,
          attrs: { type: 'button' },
          children: [
            el('span', { className: 'rate__interval', text: intervals[rating.value] }),
            el('span', { className: 'rate__label', text: rating.label }),
          ],
        });
        button.addEventListener('click', () => { haptic(); answer(rating.value); });
        return button;
      }),
    });

    const tapHint = el('span', { className: 'flashcard__hint', text: 'Chạm vào thẻ để lật' });

    const doReveal = () => {
      if (revealed) return;
      revealed = true;
      back.hidden = false;
      reveal.hidden = true;
      tapHint.hidden = true;
      answers.hidden = false;
      cardNode.classList.remove('flashcard--tappable');
      cardNode.classList.add('flashcard--revealed');
      answers.querySelector('.rate--good')?.focus({ preventScroll: true });
    };
    reveal.addEventListener('click', doReveal);

    async function answer(rating) {
      if (!revealed || saving) return;
      saving = true;
      setMessage(message, '');
      for (const button of answers.querySelectorAll('button')) button.disabled = true;

      const wasNew = card.state === 'new';
      const updated = schedule(card, rating, new Date());
      const payload = {
        student_id: studentId,
        vocabulary_id: card.id,
        state: updated.state,
        step: updated.step,
        ease: updated.ease,
        interval_days: updated.interval_days,
        due_at: updated.due_at,
        reps: updated.reps,
        lapses: updated.lapses,
        last_reviewed_at: updated.last_reviewed_at,
        is_learned: updated.state === 'review',
      };
      const { error } = await supabase.from('vocabulary_progress').upsert(payload, { onConflict: 'student_id,vocabulary_id' });
      /* No connection is not a failure: the answer is kept on the device and
       * sent later, so studying on a train works. */
      const queued = Boolean(error) && isNetworkError(error);
      if (error && !queued) {
        saving = false;
        for (const button of answers.querySelectorAll('button')) button.disabled = false;
        setMessage(message, `${describeError(error)} Câu trả lời chưa được lưu; hãy thử lại.`);
        return;
      }

      await recordAnswer(studentId, payload, { wasNew, queued });
      if (queued) pending += 1;
      Object.assign(card, updated);
      if (wasNew) newLeft = Math.max(0, newLeft - 1);
      reviewsDone += 1;
      announce();
      show();
    }

    /* Space or Enter reveals, then means Good; 1–4 rate. A focused button
     * keeps its own Enter so keyboard users can pick any rating. */
    setKeys((event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input, textarea, select')) return;
      if (event.key === ' ' || (event.key === 'Enter' && !target?.closest('button'))) {
        event.preventDefault();
        if (!revealed) doReveal();
        else answer(3);
      } else if (revealed && ['1', '2', '3', '4'].includes(event.key)) {
        answer(Number(event.key));
      }
    });

    /* The whole card is a tap target until it is turned over; the Show
     * answer button stays for keyboard and switch users. */
    const cardNode = el('article', {
      className: 'flashcard flashcard--tappable flashcard--enter',
      children: [
          el('div', {
            className: 'flashcard__top',
            children: [el('span', { className: 'text-subtle text-sm', text: STATE_LABELS[card.state] }), pronunciationButton(word)],
          }),
          el('div', {
            className: 'flashcard__front',
            children: [
              el('span', { className: 'flashcard__term', text: word.term, attrs: { lang: 'en' } }),
              word.phonetic ? el('span', { className: 'flashcard__phonetic', text: word.phonetic, attrs: { lang: 'en' } }) : null,
              tapHint,
            ],
          }),
          back,
        ],
    });
    cardNode.addEventListener('click', (event) => {
      if (event.target instanceof Element && event.target.closest('button')) return;
      doReveal();
    });

    clear(host);
    host.append(
      bar,
      progress,
      cardNode,
      message,
      el('div', { className: 'study-actions', children: [reveal, answers] }),
      el('p', { className: 'text-subtle text-sm text-center study-hint', text: 'Bàn phím: Space để hiện đáp án, 1–4 để chọn mức nhớ.' }),
    );
  }

  show();
}

/* --- Session summary -------------------------------------------------------
 * How many cards were studied and the XP the session earned, read back from
 * the server (cards, plus any mission bonus they completed). */
async function sessionSummary(studied, beforePromise) {
  setKeys(null);
  overviewShown = false;
  const xpHost = el('p', { className: 'session-summary__xp', attrs: { 'aria-live': 'polite' } });
  const back = el('button', { className: 'btn btn--primary btn--block', text: 'Về bộ thẻ', attrs: { type: 'button' } });
  back.addEventListener('click', () => showOverview());

  clear(host);
  host.append(
    el('section', {
      className: 'session-summary card',
      attrs: { 'aria-labelledby': 'session-summary-title' },
      children: [
        el('span', { className: 'session-summary__mark', attrs: { 'aria-hidden': 'true' }, children: [cometIcon(true)] }),
        el('h2', { className: 'session-summary__title', text: 'Hoàn thành buổi học', attrs: { id: 'session-summary-title' } }),
        el('p', { className: 'session-summary__text', text: `Bạn đã học ${studied} thẻ.` }),
        pending ? el('p', { className: 'text-muted text-sm', text: 'Kết quả đang được lưu trên máy và sẽ đồng bộ khi có mạng; điểm XP sẽ được cộng lúc đó.' }) : null,
        xpHost,
        el('div', {
          className: 'stack',
          children: [back, el('a', { className: 'btn btn--quiet btn--block', text: 'Trang chủ', attrs: { href: ROUTES.home } })],
        }),
      ],
    }),
  );
  back.focus({ preventScroll: true });

  const [before, after] = await Promise.all([beforePromise, checkRewards(studentId, { xpToast: false }).then((r) => r.stats)]);
  if (before && after) {
    const gained = Math.max(0, Number(after.total_xp) - Number(before.total_xp));
    if (gained) xpHost.append(xpChip(gained, { done: true }), el('span', { className: 'text-muted', text: ' trong buổi học này' }));
  }
}
