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
import { qs, el, clear, setMessage, setBusy, formatDate, formatDuration, param } from './utils.js';
import { confirmDialog, haptic } from './ui.js';
import { loadStats, checkRewards, trackStudyTime, countUp, xpChip, reducedMotion } from './gamify.js';

const STORE_PREFIX = 'orbita:attempt:';
const TYPE_LABELS = {
  multiple_choice: 'Multiple choice',
  true_false: 'True or false',
  fill_blank: 'Fill in the blank',
  matching: 'Matching',
  short_answer: 'Short answer',
};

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
    else throw new Error('No exercise was specified.');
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

function points(value) {
  const n = Math.round(Number(value) * 100) / 100;
  return Number.isFinite(n) ? String(n) : '0';
}

function scorePct(score, max) {
  return Number(max) > 0 ? Math.round((Number(score) / Number(max)) * 100) : 0;
}

function kindLabel(kind) {
  return kind === 'test' ? 'Test' : 'Exercise';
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
    ['Questions', String(overview.question_count)],
    ['Points', points(overview.total_points)],
    ['Time limit', overview.duration_minutes ? formatDuration(overview.duration_minutes) : 'None'],
    ['Pass mark', `${overview.passing_score}%`],
    ['Attempts', max === null ? `${used} used · unlimited` : `${used} of ${max} used`],
  ];

  const message = el('p', { className: 'alert', attrs: { hidden: true, role: 'status' } });
  const start = el('button', {
    className: 'btn btn--primary btn--block',
    text: overview.open_attempt ? 'Resume attempt' : used ? 'Try again' : `Start ${kindLabel(overview.kind).toLowerCase()}`,
    attrs: { type: 'button', disabled: exhausted || empty },
  });

  start.addEventListener('click', async () => {
    setMessage(message, '');
    setBusy(start, true, 'Opening…');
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
              text: `The timer starts when you press Start and keeps running if you leave the page. At zero your answers are submitted automatically.`,
            })
          : null,
        exhausted ? el('p', { className: 'alert alert--info', text: 'You have used every attempt for this one.' }) : null,
        empty ? el('p', { className: 'alert alert--info', text: 'This has no questions yet.' }) : null,
        message,
        start,
        el('a', {
          className: 'btn btn--quiet btn--block',
          text: 'Back to the lesson',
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
          el('h2', { className: 'section__title section__title--spaced', text: 'Your attempts' }),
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
                      el('p', { className: 'row__title', text: `${points(attempt.score)} of ${points(attempt.max_score)} points` }),
                      el('p', { className: 'row__sub', text: formatDate(attempt.submitted_at) }),
                    ],
                  }),
                  el('span', {
                    className: `badge ${attempt.passed ? 'badge--success' : 'badge--danger'}`,
                    text: `${scorePct(attempt.score, attempt.max_score)}%`,
                  }),
                  el('span', { className: 'row__chevron', text: '›', attrs: { 'aria-hidden': 'true' } }),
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
    counter.textContent = `${done} of ${questions.length} answered`;
    fill.style.transform = `scaleX(${questions.length ? done / questions.length : 0})`;
    questions.forEach((q, i) => {
      const answered = isAnswered(q, answers[q.id]);
      host.querySelector(`[data-question="${q.id}"]`)?.classList.toggle('question--answered', answered);
      const dot = dots.querySelector(`[data-step="${i}"]`);
      if (dot) {
        dot.classList.toggle('is-answered', answered);
        dot.classList.toggle('is-current', i === step);
        dot.setAttribute('aria-label', `Question ${i + 1}${answered ? ', answered' : ''}`);
        if (i === step) dot.setAttribute('aria-current', 'step');
        else dot.removeAttribute('aria-current');
      }
    });
    return questions.length - done;
  };

  const message = el('p', { className: 'alert', attrs: { hidden: true, role: 'alert' } });
  const submit = el('button', { className: 'btn btn--primary btn--block', text: 'Submit answers', attrs: { type: 'button' } });

  /* One question at a time. Every card stays in the page (hidden ones keep
   * their answers), the dots jump anywhere, and Submit waits on the last. */
  const back = el('button', { className: 'btn btn--secondary', text: 'Back', attrs: { type: 'button' } });
  const next = el('button', { className: 'btn btn--primary', text: 'Next', attrs: { type: 'button' } });
  const dots = el('ol', {
    className: 'steps plain-list',
    attrs: { role: 'list', 'aria-label': 'Questions' },
    children: questions.map((q, i) => {
      const dot = el('button', {
        className: 'steps__dot',
        text: String(i + 1),
        attrs: { type: 'button', 'data-step': i, 'aria-label': `Question ${i + 1}` },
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
    setBusy(submit, true, auto ? 'Time is up — submitting…' : 'Submitting…');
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
      setMessage(message, `${describeError(error)} Your answers are saved on this device; try again.`);
    }
  }

  /* Always asked first: submitting is final. Blank questions are named. */
  submit.addEventListener('click', async () => {
    if (submitting) return;
    const left = paintCount();
    const ok = await confirmDialog({
      title: left ? `Submit with ${left} unanswered?` : 'Submit your answers?',
      body: left
        ? `${left} question${left === 1 ? ' is' : 's are'} still blank and will score zero. You cannot change answers after submitting.`
        : 'You cannot change your answers after submitting.',
      confirmLabel: left ? 'Submit anyway' : 'Submit',
      cancelLabel: 'Keep working',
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
      clock.textContent = `${mins}:${String(secs).padStart(2, '0')} left`;
      clock.classList.toggle('quiz-bar__clock--low', left <= 60000);
      if (left <= 0) send(true);
    };
    tick();
    timer = setInterval(tick, 1000);
  } else {
    clock.textContent = 'No time limit';
  }
}

function questionCard(question, index, value, update, total) {
  const legendId = `q-${question.id}`;
  let input;

  if (question.type === 'multiple_choice' || question.type === 'true_false') {
    const choices = question.type === 'true_false'
      ? [{ id: 'true', label: 'True' }, { id: 'false', label: 'False' }]
      : question.options;
    input = el('div', {
      className: 'choices',
      attrs: { role: 'radiogroup', 'aria-labelledby': legendId },
      children: choices.map((choice) => {
        const radio = el('input', {
          attrs: { type: 'radio', name: `answer-${question.id}`, value: choice.id, checked: value === choice.id },
        });
        radio.addEventListener('change', () => update(question.id, choice.id));
        return el('label', { className: 'choice', children: [radio, el('span', { text: choice.label })] });
      }),
    });
  } else if (question.type === 'matching') {
    const current = value && typeof value === 'object' ? { ...value } : {};
    input = el('div', {
      className: 'stack stack--tight',
      children: question.options.map((option) => {
        const select = el('select', {
          className: 'select',
          attrs: { 'aria-label': `Match for ${option.label}` },
          children: [
            el('option', { text: 'Choose…', attrs: { value: '' } }),
            ...question.targets.map((target) =>
              el('option', { text: target, attrs: { value: target, selected: current[option.id] === target } }),
            ),
          ],
        });
        select.addEventListener('change', () => {
          if (select.value) current[option.id] = select.value;
          else delete current[option.id];
          update(question.id, { ...current });
        });
        return el('div', {
          className: 'match-row',
          children: [el('span', { className: 'match-row__label', text: option.label }), select],
        });
      }),
    });
  } else {
    const multiline = question.type === 'short_answer';
    input = el(multiline ? 'textarea' : 'input', {
      className: multiline ? 'textarea textarea--short' : 'input',
      attrs: {
        'aria-labelledby': legendId,
        autocomplete: 'off',
        autocapitalize: 'off',
        spellcheck: 'false',
        maxlength: 2000,
        placeholder: multiline ? 'Your answer' : 'Type the missing word or words',
        ...(multiline ? { rows: 3 } : { type: 'text' }),
      },
    });
    input.value = typeof value === 'string' ? value : '';
    input.addEventListener('input', () => update(question.id, input.value));
  }

  return el('li', {
    className: 'card question',
    attrs: { 'data-question': question.id },
    children: [
      el('div', {
        className: 'question__head',
        children: [
          el('p', {
            className: 'question__meta',
            text: `Question ${index + 1} of ${total} · ${TYPE_LABELS[question.type] ?? ''} · ${points(question.points)} pt${Number(question.points) === 1 ? '' : 's'}`,
          }),
          el('span', { className: 'question__done', text: 'Answered' }),
        ],
      }),
      el('p', { className: 'question__prompt pre-line', text: question.prompt, attrs: { id: legendId, tabindex: '-1' } }),
      input,
    ],
  });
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
        el('p', { className: 'result__eyebrow', text: `${kindLabel(exercise.kind)} result` }),
        scoreRing(pct, { animate: fresh }),
        el('p', {
          className: 'result__detail',
          text: `${points(attempt.score)} of ${points(attempt.max_score)} points · pass mark ${exercise.passing_score}%`,
        }),
        el('span', {
          className: `badge ${attempt.passed ? 'badge--success' : 'badge--danger'}`,
          text: attempt.passed ? 'Passed' : 'Not passed yet',
        }),
        el('p', { className: 'text-subtle text-sm', text: `Submitted ${formatDate(attempt.submitted_at)}` }),
        xpHost,
      ],
    }),
    el('div', {
      className: 'stack section',
      children: ownAttempt
        ? [
            el('a', { className: 'btn btn--primary btn--block', text: `Back to the ${kindLabel(exercise.kind).toLowerCase()}`, attrs: { href: `${ROUTES.exercise}?id=${exercise.id}` } }),
            el('a', { className: 'btn btn--secondary btn--block', text: 'Back to the lesson', attrs: { href: `${ROUTES.lesson}?id=${exercise.lesson_id}` } }),
          ]
        : [el('a', { className: 'btn btn--secondary btn--block', text: 'Back to administration', attrs: { href: `${ROUTES.admin}#exercise/${exercise.id}` } })],
    }),
    el('h2', { className: 'section__title section__title--spaced', text: 'Review' }),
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

function reviewCard(question, index) {
  const awarded = Number(question.points_awarded ?? 0);
  const full = Number(question.points);
  const answered = question.response !== null || question.selected_option_id !== null;
  const state = question.is_correct ? 'correct' : awarded > 0 ? 'partial' : 'wrong';
  const badge = {
    correct: ['badge--success', 'Correct'],
    partial: ['badge--warning', 'Partly correct'],
    wrong: ['badge--danger', answered ? 'Incorrect' : 'Not answered'],
  }[state];

  const card = el('li', {
    className: `card question question--${state} question--review`,
    children: [
      el('div', {
        className: 'question__head',
        children: [
          el('p', { className: 'question__meta', text: `Question ${index + 1} · ${points(awarded)} / ${points(full)} pt${full === 1 ? '' : 's'}` }),
          el('span', { className: `badge ${badge[0]}`, text: badge[1] }),
        ],
      }),
      el('p', { className: 'question__prompt pre-line', text: question.prompt }),
      ...answerLines(question),
      question.explanation?.trim()
        ? el('div', {
            className: 'explanation',
            children: [el('p', { className: 'explanation__label', text: 'Why' }), el('p', { className: 'pre-line', text: question.explanation })],
          })
        : null,
    ],
  });
  /* The review cards arrive one after another (capped so long tests don't
   * wait). */
  card.style.setProperty('--i', String(Math.min(index, 8)));
  return card;
}

function answerLine(label, value, variant) {
  return el('p', {
    className: `answer${variant ? ` answer--${variant}` : ''}`,
    children: [el('span', { className: 'answer__label', text: `${label}: ` }), el('span', { text: value })],
  });
}

function answerLines(question) {
  const options = question.options ?? [];
  const none = 'No answer';

  if (question.type === 'multiple_choice') {
    const chosen = options.find((option) => option.id === question.selected_option_id);
    const correct = options.filter((option) => option.is_correct).map((option) => option.label);
    return [
      answerLine('Your answer', chosen?.label ?? question.response ?? none, question.is_correct ? 'right' : 'wrong'),
      question.is_correct ? null : answerLine('Correct answer', correct.join(' / ') || '—'),
    ];
  }

  if (question.type === 'true_false') {
    const word = (v) => (v === 'true' ? 'True' : v === 'false' ? 'False' : null);
    return [
      answerLine('Your answer', word(question.response) ?? none, question.is_correct ? 'right' : 'wrong'),
      question.is_correct ? null : answerLine('Correct answer', word(String(question.correct_answer ?? '').trim().toLowerCase()) ?? '—'),
    ];
  }

  if (question.type === 'matching') {
    let chosen = {};
    try {
      chosen = question.response ? JSON.parse(question.response) : {};
    } catch {
      chosen = {};
    }
    return [
      el('ul', {
        className: 'match-review plain-list',
        attrs: { role: 'list' },
        children: options.map((option) => {
          const pick = chosen[option.id];
          const right = pick === option.match_target;
          return el('li', {
            className: `match-review__row${right ? ' match-review__row--right' : ''}`,
            children: [
              el('span', { className: 'match-review__label', text: option.label }),
              el('span', { className: 'match-review__arrow', text: '→', attrs: { 'aria-hidden': 'true' } }),
              el('span', {
                className: 'match-review__answer',
                children: [
                  el('span', { className: right ? 'answer--right' : 'answer--wrong', text: pick ?? none }),
                  right ? null : el('span', { className: 'match-review__correct', text: ` (correct: ${option.match_target ?? '—'})` }),
                ],
              }),
            ],
          });
        }),
      }),
    ];
  }

  const accepted = String(question.correct_answer ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
  return [
    answerLine('Your answer', question.response?.trim() ? question.response : none, question.is_correct ? 'right' : 'wrong'),
    question.is_correct || !accepted.length
      ? null
      : answerLine(accepted.length > 1 ? 'Accepted answers' : 'Correct answer', accepted.join(' / ')),
  ];
}
