/* ORBITA — exercises and tests
 *
 * exercise.html?id=<exercise>   intro, then the attempt, then the result
 * exercise.html?attempt=<id>    review of a submitted attempt
 *
 * The browser never sees an answer before submitting: questions arrive from
 * start_exercise_attempt without correct flags, grading happens in
 * submit_exercise_attempt, and the review comes back only after that
 * (sql/functions.sql). Answers in progress are kept in localStorage under the
 * attempt id, so a reload or a closed tab resumes where the student was.
 */

import { supabase, describeError } from './supabase.js';
import { ROUTES } from './config.js';
import { requireAuth } from './auth.js';
import { qs, el, clear, setMessage, setBusy, formatDate, formatDuration, param, chevron, scorePct } from './utils.js';
import { confirmDialog, haptic } from './ui.js';
import { loadStats, checkRewards, trackStudyTime, countUp, xpChip, reducedMotion } from './gamify.js';
import { points, questionCard, answerLines } from './question-ui.js';
import { startRetry } from './retry.js';

const STORE_PREFIX = 'orbita:attempt:';

let host;
let viewerId;

export async function initExercise() {
  const { session } = await requireAuth();

  host = qs('#exercise');
  viewerId = session.user.id;
  trackStudyTime();

  const attemptId = param('attempt');
  const exerciseId = param('id');

  try {
    if (attemptId) await showReview(attemptId);
    else if (exerciseId) await showIntro(exerciseId);
    else throw new Error('Không chỉ rõ bài tập nào.');
  } catch (error) {
    fail(error);
  }
}

function fail(error) {
  clear(host);
  host.append(el('p', { className: 'alert alert--error', text: describeError(error) }));
}

async function rpc(name, args) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data;
}

function setHeader(title) {
  document.title = `${title} · ORBITA`;
  qs('#exercise-title').textContent = title;
}

function kindLabel(kind) {
  return kind === 'test' ? 'Bài kiểm tra' : 'Bài tập';
}

/* --- Intro -------------------------------------------------------------- */

async function showIntro(exerciseId) {
  const overview = await rpc('exercise_overview', { p_exercise_id: exerciseId });
  setHeader(overview.title);

  const used = Number(overview.attempts_used);
  const max = overview.max_attempts;
  const exhausted = max !== null && used >= max && !overview.open_attempt;
  const empty = Number(overview.question_count) === 0;

  const facts = [
    ['Số câu hỏi', String(overview.question_count)],
    ['Tổng điểm', points(overview.total_points)],
    ['Thời gian', overview.duration_minutes ? formatDuration(overview.duration_minutes) : 'Không giới hạn'],
    ['Điểm đạt', `${overview.passing_score}%`],
    ['Lượt làm', max === null ? `đã dùng ${used} · không giới hạn` : `đã dùng ${used}/${max}`],
  ];

  const message = el('p', { className: 'alert', attrs: { hidden: true, role: 'status' } });
  const start = el('button', {
    className: 'btn btn--primary btn--block',
    text: overview.open_attempt ? 'Tiếp tục làm bài' : used ? 'Làm lại' : `Bắt đầu ${kindLabel(overview.kind).toLowerCase()}`,
    attrs: { type: 'button', disabled: exhausted || empty },
  });

  start.addEventListener('click', async () => {
    setMessage(message, '');
    setBusy(start, true, 'Đang mở…');
    try {
      const attempt = await rpc('start_exercise_attempt', { p_exercise_id: exerciseId });
      runAttempt(overview, attempt);
    } catch (error) {
      setBusy(start, false);
      setMessage(message, describeError(error));
    }
  });

  clear(host);
  host.append(
    el('div', {
      className: 'page-intro',
      children: [
        el('span', { className: 'page-intro__eyebrow', text: kindLabel(overview.kind) }),
        el('h1', { className: 'page-intro__title', text: overview.title }),
        overview.description ? el('p', { className: 'page-intro__lead pre-line', text: overview.description }) : null,
      ],
    }),
    el('dl', {
      className: 'facts section',
      children: facts.map(([term, value]) =>
        el('div', { className: 'facts__item', children: [el('dt', { text: term }), el('dd', { text: value })] }),
      ),
    }),
    el('section', {
      className: 'stack section',
      children: [
        overview.duration_minutes && !overview.open_attempt
          ? el('p', {
              className: 'alert alert--info',
              text: `Đồng hồ bắt đầu chạy khi bạn mở bài và vẫn chạy nếu bạn rời trang. Khi về 0, bài làm sẽ tự động được nộp.`,
            })
          : null,
        exhausted ? el('p', { className: 'alert alert--info', text: 'Bạn đã dùng hết số lượt làm của bài này.' }) : null,
        empty ? el('p', { className: 'alert alert--info', text: 'Bài này chưa có câu hỏi.' }) : null,
        message,
        start,
        el('a', {
          className: 'btn btn--quiet btn--block',
          text: 'Về bài học',
          attrs: { href: `${ROUTES.lesson}?id=${overview.lesson_id}` },
        }),
      ],
    }),
  );

  if (overview.attempts.length) {
    host.append(
      el('section', {
        className: 'section',
        children: [
          el('h2', { className: 'section__title section__title--spaced', text: 'Các lượt làm của bạn' }),
          el('div', {
            className: 'list',
            children: overview.attempts.map((attempt) =>
              el('a', {
                className: 'row row--interactive',
                attrs: { href: `${ROUTES.exercise}?attempt=${attempt.id}` },
                children: [
                  el('div', {
                    className: 'row__body',
                    children: [
                      el('p', { className: 'row__title', text: `${points(attempt.score)}/${points(attempt.max_score)} điểm` }),
                      el('p', { className: 'row__sub', text: formatDate(attempt.submitted_at) }),
                    ],
                  }),
                  el('span', {
                    className: `badge ${attempt.passed ? 'badge--success' : 'badge--danger'}`,
                    text: `${scorePct(attempt.score, attempt.max_score)}%`,
                  }),
                  chevron(),
                ],
              }),
            ),
          }),
        ],
      }),
    );
  }
}

/* --- Attempt ------------------------------------------------------------ */

function loadAnswers(attemptId) {
  try {
    const stored = JSON.parse(localStorage.getItem(STORE_PREFIX + attemptId) ?? '{}');
    return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  } catch {
    return {};
  }
}

function saveAnswers(attemptId, answers) {
  try {
    localStorage.setItem(STORE_PREFIX + attemptId, JSON.stringify(answers));
  } catch {
    /* Storage full or disabled: the attempt still works, it just will not
     * survive a reload. */
  }
}

function forgetAnswers(attemptId) {
  try {
    localStorage.removeItem(STORE_PREFIX + attemptId);
  } catch {
    /* nothing to clean up */
  }
}

function isAnswered(question, value) {
  if (value === undefined || value === null) return false;
  if (question.type === 'matching') return Object.values(value).some(Boolean);
  return String(value).trim() !== '';
}

function runAttempt(overview, attempt) {
  const answers = loadAnswers(attempt.attempt_id);
  const questions = attempt.questions;
  let submitting = false;
  let timer = null;
  /* XP when the attempt opened, to show what submitting earned. */
  const before = loadStats(viewerId);

  const counter = el('span', { className: 'quiz-bar__count' });
  const clock = el('span', { className: 'quiz-bar__clock', attrs: { role: 'timer', 'aria-live': 'off' } });
  const fill = el('span', { className: 'quiz-bar__fill' });
  const bar = el('div', {
    className: 'quiz-bar',
    children: [
      el('div', { className: 'quiz-bar__row', children: [counter, clock] }),
      el('span', { className: 'quiz-bar__track', attrs: { 'aria-hidden': 'true' }, children: [fill] }),
    ],
  });

  /* Each question card shows a tick once it has an answer. */
  const paintCount = () => {
    const done = questions.filter((q) => isAnswered(q, answers[q.id])).length;
    counter.textContent = `Đã trả lời ${done}/${questions.length}`;
    fill.style.transform = `scaleX(${questions.length ? done / questions.length : 0})`;
    questions.forEach((q, i) => {
      const answered = isAnswered(q, answers[q.id]);
      host.querySelector(`[data-question="${q.id}"]`)?.classList.toggle('question--answered', answered);
      const dot = dots.querySelector(`[data-step="${i}"]`);
      if (dot) {
        dot.classList.toggle('is-answered', answered);
        dot.classList.toggle('is-current', i === step);
        dot.setAttribute('aria-label', `Câu ${i + 1}${answered ? ', đã trả lời' : ''}`);
        if (i === step) dot.setAttribute('aria-current', 'step');
        else dot.removeAttribute('aria-current');
      }
    });
    return questions.length - done;
  };

  const message = el('p', { className: 'alert', attrs: { hidden: true, role: 'alert' } });
  const submit = el('button', { className: 'btn btn--primary btn--block', text: 'Nộp bài', attrs: { type: 'button' } });

  /* One question at a time. Every card stays in the page (hidden ones keep
   * their answers), the dots jump anywhere, and Submit waits on the last. */
  const back = el('button', { className: 'btn btn--secondary', text: 'Quay lại', attrs: { type: 'button' } });
  const next = el('button', { className: 'btn btn--primary', text: 'Tiếp', attrs: { type: 'button' } });
  const dots = el('ol', {
    className: 'steps plain-list',
    attrs: { role: 'list', 'aria-label': 'Các câu hỏi' },
    children: questions.map((q, i) => {
      const dot = el('button', {
        className: 'steps__dot',
        text: String(i + 1),
        attrs: { type: 'button', 'data-step': i, 'aria-label': `Câu ${i + 1}` },
      });
      dot.addEventListener('click', () => go(i));
      return el('li', { children: [dot] });
    }),
  });
  let step = Math.max(0, questions.findIndex((q) => !isAnswered(q, answers[q.id])));

  function go(to, { focus = true } = {}) {
    const from = step;
    step = Math.min(questions.length - 1, Math.max(0, to));
    const cards = [...host.querySelectorAll('[data-question]')];
    cards.forEach((card, i) => {
      card.hidden = i !== step;
      card.classList.remove('question--from-left', 'question--from-right');
    });
    const card = cards[step];
    if (card && from !== step && !reducedMotion()) {
      void card.offsetWidth;
      card.classList.add(step > from ? 'question--from-right' : 'question--from-left');
    }
    back.disabled = step === 0;
    const last = step === questions.length - 1;
    next.hidden = last;
    submit.hidden = !last;
    paintCount();
    if (focus && card) {
      card.querySelector('.question__prompt')?.focus({ preventScroll: true });
      bar.scrollIntoView({ block: 'nearest' });
    }
  }
  back.addEventListener('click', () => go(step - 1));
  next.addEventListener('click', () => { haptic(); go(step + 1); });

  /* Every answer is saved on this device as it changes, so a reload or a
   * lost connection never loses work. */
  const update = (questionId, value) => {
    answers[questionId] = value;
    saveAnswers(attempt.attempt_id, answers);
    paintCount();
  };

  async function send(auto) {
    if (submitting) return;
    submitting = true;
    clearInterval(timer);
    setMessage(message, '');
    setBusy(submit, true, auto ? 'Hết giờ — đang nộp bài…' : 'Đang nộp bài…');
    try {
      const review = await rpc('submit_exercise_attempt', { p_attempt_id: attempt.attempt_id, p_answers: answers });
      forgetAnswers(attempt.attempt_id);
      const url = new URL(window.location.href);
      url.searchParams.delete('id');
      url.searchParams.set('attempt', attempt.attempt_id);
      window.history.replaceState(null, '', url);
      renderReview(review, { fresh: true, before });
      window.scrollTo(0, 0);
    } catch (error) {
      submitting = false;
      setBusy(submit, false);
      setMessage(message, `${describeError(error)} Câu trả lời đã được lưu trên thiết bị này; hãy thử lại.`);
    }
  }

  /* Always asked first: submitting is final. Blank questions are named. */
  submit.addEventListener('click', async () => {
    if (submitting) return;
    const left = paintCount();
    const ok = await confirmDialog({
      title: left ? `Nộp bài khi còn ${left} câu chưa trả lời?` : 'Nộp bài làm của bạn?',
      body: left
        ? `${left} câu còn trống và sẽ bị 0 điểm. Bạn không thể đổi câu trả lời sau khi nộp.`
        : 'Bạn không thể đổi câu trả lời sau khi nộp.',
      confirmLabel: left ? 'Vẫn nộp' : 'Nộp bài',
      cancelLabel: 'Làm tiếp',
    });
    if (!ok) return;
    haptic(15);
    send(false);
  });

  clear(host);
  host.append(
    bar,
    el('h1', { className: 'visually-hidden', text: overview.title }),
    dots,
    el('ol', {
      className: 'quiz quiz--stepped plain-list',
      attrs: { role: 'list' },
      children: questions.map((question, i) => questionCard(question, i, answers[question.id], update, questions.length)),
    }),
    el('div', {
      className: 'stack section quiz__submit',
      children: [message, el('div', { className: 'quiz__nav', children: [back, next, submit] })],
    }),
  );
  /* Enter in a one-line answer moves on, as it would in a form. */
  host.querySelector('.quiz').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement && event.target.type === 'text') {
      event.preventDefault();
      if (step < questions.length - 1) go(step + 1);
      else submit.focus();
    }
  });
  go(step, { focus: false });

  if (attempt.deadline) {
    /* The server's clock decides; the offset corrects for a device clock that
     * is wrong. */
    const offset = Date.parse(attempt.server_now) - Date.now();
    const deadline = Date.parse(attempt.deadline);
    const tick = () => {
      const left = Math.max(0, deadline - (Date.now() + offset));
      const mins = Math.floor(left / 60000);
      const secs = Math.floor((left % 60000) / 1000);
      clock.textContent = `Còn ${mins}:${String(secs).padStart(2, '0')}`;
      clock.classList.toggle('quiz-bar__clock--low', left <= 60000);
      if (left <= 0) send(true);
    };
    tick();
    timer = setInterval(tick, 1000);
  } else {
    clock.textContent = 'Không giới hạn thời gian';
  }
}

/* --- Review ------------------------------------------------------------- */

const SVG_NS = 'http://www.w3.org/2000/svg';
const RING_RADIUS = 52;

/* The percentage inside a ring whose arc is the share of marks earned. */
function scoreRing(pct, { animate = false } = {}) {
  const length = 2 * Math.PI * RING_RADIUS;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 120 120');
  svg.setAttribute('aria-hidden', 'true');
  const circle = (className) => {
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('class', className);
    c.setAttribute('cx', '60');
    c.setAttribute('cy', '60');
    c.setAttribute('r', String(RING_RADIUS));
    return c;
  };
  const arc = circle('score-ring__arc');
  arc.setAttribute('stroke-dasharray', String(length));
  arc.setAttribute('stroke-dashoffset', String(length * (1 - Math.min(100, Math.max(0, pct)) / 100)));
  if (pct <= 0) arc.setAttribute('visibility', 'hidden');
  svg.append(circle('score-ring__track'), arc);
  const score = el('p', { className: 'result__score', text: `${pct}%` });
  /* The arc fills in CSS (ring-fill); the number counts up alongside it. */
  if (animate) countUp(score, pct, { suffix: '%', duration: 900 });
  return el('div', { className: 'score-ring', children: [svg, score] });
}

async function showReview(attemptId) {
  const review = await rpc('attempt_review', { p_attempt_id: attemptId });
  forgetAnswers(attemptId);
  renderReview(review);
}

/* fresh: the student has just submitted, so the score animates in and the
 * XP it earned is shown under it. */
function renderReview(review, { fresh = false, before = null } = {}) {
  const { attempt, exercise, questions } = review;
  setHeader(exercise.title);
  const pct = scorePct(attempt.score, attempt.max_score);
  const ownAttempt = attempt.student_id === viewerId;
  const xpHost = el('p', { className: 'result__xp', attrs: { 'aria-live': 'polite' } });

  clear(host);
  host.append(
    el('section', {
      className: `result section${attempt.passed ? ' result--passed' : ''}${fresh && attempt.passed ? ' result--celebrate' : ''}`,
      children: [
        el('p', { className: 'result__eyebrow', text: `Kết quả ${kindLabel(exercise.kind).toLowerCase()}` }),
        scoreRing(pct, { animate: fresh }),
        el('p', {
          className: 'result__detail',
          text: `${points(attempt.score)}/${points(attempt.max_score)} điểm · điểm đạt ${exercise.passing_score}%`,
        }),
        el('span', {
          className: `badge ${attempt.passed ? 'badge--success' : 'badge--danger'}`,
          text: attempt.passed ? 'Đạt' : 'Chưa đạt',
        }),
        el('p', { className: 'text-subtle text-sm', text: `Đã nộp ${formatDate(attempt.submitted_at)}` }),
        xpHost,
      ],
    }),
    el('div', {
      className: 'stack section',
      children: ownAttempt
        ? [
            el('a', { className: 'btn btn--primary btn--block', text: `Về ${kindLabel(exercise.kind).toLowerCase()}`, attrs: { href: `${ROUTES.exercise}?id=${exercise.id}` } }),
            el('a', { className: 'btn btn--secondary btn--block', text: 'Về bài học', attrs: { href: `${ROUTES.lesson}?id=${exercise.lesson_id}` } }),
            retryButton(review),
          ]
        : [el('a', { className: 'btn btn--secondary btn--block', text: 'Về trang quản trị', attrs: { href: `${ROUTES.admin}#exercise/${exercise.id}` } })],
    }),
    el('h2', { className: 'section__title section__title--spaced', text: 'Xem lại bài làm' }),
    el('ol', {
      className: 'quiz plain-list',
      attrs: { role: 'list' },
      children: questions.map(reviewCard),
    }),
  );

  if (fresh && ownAttempt) {
    if (attempt.passed) haptic(25);
    Promise.all([before, checkRewards(viewerId, { xpToast: false })]).then(([start, { stats, xp }]) => {
      const gained = start && stats ? Math.max(0, Number(stats.total_xp) - Number(start.total_xp)) : xp;
      if (gained > 0) xpHost.append(xpChip(gained, { done: true }));
    });
  }
}

/* Practise the wrong answers again, on the device (js/retry.js). */
function retryButton(review) {
  const wrong = review.questions.filter((question) => !question.is_correct);
  if (!wrong.length) return null;
  const button = el('button', { className: 'btn btn--secondary btn--block', text: `Luyện lại ${wrong.length} câu sai`, attrs: { type: 'button' } });
  button.addEventListener('click', () => startRetry({
    host,
    questions: wrong,
    onExit: () => { renderReview(review); window.scrollTo({ top: 0 }); },
  }));
  return button;
}

function reviewCard(question, index) {
  const awarded = Number(question.points_awarded ?? 0);
  const full = Number(question.points);
  const answered = question.response !== null || question.selected_option_id !== null;
  const state = question.is_correct ? 'correct' : awarded > 0 ? 'partial' : 'wrong';
  const badge = {
    correct: ['badge--success', 'Đúng'],
    partial: ['badge--warning', 'Đúng một phần'],
    wrong: ['badge--danger', answered ? 'Sai' : 'Chưa trả lời'],
  }[state];

  const card = el('li', {
    className: `card question question--${state} question--review`,
    children: [
      el('div', {
        className: 'question__head',
        children: [
          el('p', { className: 'question__meta', text: `Câu ${index + 1} · ${points(awarded)} / ${points(full)} điểm` }),
          el('span', { className: `badge ${badge[0]}`, text: badge[1] }),
        ],
      }),
      el('p', { className: 'question__prompt pre-line', text: question.prompt, attrs: { lang: 'en' } }),
      ...answerLines(question),
      question.explanation?.trim()
        ? el('div', {
            className: 'explanation',
            children: [el('p', { className: 'explanation__label', text: 'Giải thích' }), el('p', { className: 'pre-line', text: question.explanation })],
          })
        : null,
    ],
  });
  /* The review cards arrive one after another (capped so long tests don't
   * wait). */
  card.style.setProperty('--i', String(Math.min(index, 8)));
  return card;
}
