/* ORBITA — spaced-repetition scheduler for vocabulary flashcards
 *
 * Anki's SM-2 scheduler with Anki's default settings. Pure functions: no DOM,
 * no network, so the rules can be read and tested on their own.
 *
 *   new / learning   steps of 1 min and 10 min, then graduate to 1 day
 *                    (Easy graduates straight to 4 days)
 *   review           interval grows by the card's ease (starts at 250%);
 *                    Hard x1.2 and ease -15%, Easy x ease x1.3 and ease +15%
 *   lapse (Again)    relearn with a 10 min step, ease -20%, interval reset
 *                    to 1 day
 *
 * Learning cards are due to the minute. Review cards are due by the day: one
 * due tomorrow can be studied any time tomorrow.
 */

export const SRS = {
  newPerDay: 20,
  learningSteps: [1, 10],   // minutes
  relearningSteps: [10],    // minutes
  graduatingInterval: 1,    // days
  easyInterval: 4,          // days
  startingEase: 2.5,
  minimumEase: 1.3,
  hardFactor: 1.2,
  easyBonus: 1.3,
  maximumInterval: 36500,   // days
  learnAheadMinutes: 20,
};

export const RATINGS = [
  { value: 1, key: 'again', label: 'Học lại' },
  { value: 2, key: 'hard', label: 'Khó' },
  { value: 3, key: 'good', label: 'Tốt' },
  { value: 4, key: 'easy', label: 'Dễ' },
];

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

/* A word with no progress row yet. */
export function newCard() {
  return {
    state: 'new',
    step: 0,
    ease: SRS.startingEase,
    interval_days: 0,
    due_at: null,
    reps: 0,
    lapses: 0,
    last_reviewed_at: null,
  };
}

export function endOfToday(now = new Date()) {
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  return end;
}

export function startOfToday(now = new Date()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  return start;
}

const round2 = (n) => Math.round(n * 100) / 100;
const clampInterval = (days) => Math.min(SRS.maximumInterval, Math.max(1, Math.round(days)));
const plusMinutes = (now, minutes) => new Date(now.getTime() + minutes * MINUTE);
const plusDays = (now, days) => new Date(now.getTime() + days * DAY);

/* Anki's Hard on the first learning step waits halfway between the first two
 * steps; on any other step it repeats that step. */
function hardDelay(steps, step) {
  if (step === 0 && steps.length > 1) return (steps[0] + steps[1]) / 2;
  return steps[Math.min(step, steps.length - 1)] * (steps.length === 1 ? 1.5 : 1);
}

/* Returns the card's next state after a rating (1 Again, 2 Hard, 3 Good,
 * 4 Easy). The input is not modified. */
export function schedule(card, rating, now = new Date()) {
  const next = { ...card, reps: card.reps + 1, last_reviewed_at: now.toISOString() };
  const ease = Number(card.ease) || SRS.startingEase;

  const graduate = (days) => {
    next.state = 'review';
    next.step = 0;
    next.interval_days = clampInterval(days);
    next.due_at = plusDays(now, next.interval_days).toISOString();
  };
  const stepTo = (minutes, step) => {
    next.step = step;
    next.due_at = plusMinutes(now, minutes).toISOString();
  };

  if (card.state === 'new' || card.state === 'learning') {
    const steps = SRS.learningSteps;
    const step = card.state === 'new' ? 0 : card.step;
    next.state = 'learning';
    if (rating === 1) stepTo(steps[0], 0);
    else if (rating === 2) stepTo(hardDelay(steps, step), step);
    else if (rating === 3) {
      if (step + 1 >= steps.length) graduate(SRS.graduatingInterval);
      else stepTo(steps[step + 1], step + 1);
    } else graduate(SRS.easyInterval);
    return next;
  }

  if (card.state === 'relearning') {
    const steps = SRS.relearningSteps;
    if (rating === 1) stepTo(steps[0], 0);
    else if (rating === 2) stepTo(hardDelay(steps, card.step), card.step);
    else if (rating === 3) {
      if (card.step + 1 >= steps.length) graduate(card.interval_days);
      else stepTo(steps[card.step + 1], card.step + 1);
    } else graduate(card.interval_days + 1);
    return next;
  }

  /* review */
  const interval = Math.max(1, card.interval_days);
  if (rating === 1) {
    next.state = 'relearning';
    next.lapses = card.lapses + 1;
    next.ease = round2(Math.max(SRS.minimumEase, ease - 0.2));
    next.interval_days = 1;
    stepTo(SRS.relearningSteps[0], 0);
    return next;
  }

  /* A review done late counts part of the delay as proven memory, as Anki
   * does: half of it for Good, all of it for Easy, none for Hard. */
  const late = card.due_at ? Math.max(0, (now.getTime() - new Date(card.due_at).getTime()) / DAY) : 0;
  const hard = clampInterval(Math.max(interval + 1, interval * SRS.hardFactor));
  const good = clampInterval(Math.max(hard + 1, (interval + late / 2) * ease));
  const easy = clampInterval(Math.max(good + 1, (interval + late) * ease * SRS.easyBonus));

  if (rating === 2) {
    next.ease = round2(Math.max(SRS.minimumEase, ease - 0.15));
    graduate(hard);
  } else if (rating === 3) {
    graduate(good);
  } else {
    next.ease = round2(ease + 0.15);
    graduate(easy);
  }
  return next;
}

/* "<1 ph", "10 ph", "1 ng", "3,5 th" — what Anki prints above each answer button. */
const num = (value) => String(value).replace('.', ',');
export function formatDelay(card, now = new Date()) {
  const ms = new Date(card.due_at).getTime() - now.getTime();
  if (card.state === 'learning' || card.state === 'relearning') {
    const minutes = Math.round(ms / MINUTE);
    if (minutes < 1) return '<1 ph';
    if (minutes < 60) return `${minutes} ph`;
    return `${num(Math.round(minutes / 6) / 10)} giờ`;
  }
  const days = card.interval_days;
  if (days < 30) return `${days} ng`;
  if (days < 365) return `${num(Math.round(days / 3) / 10)} th`;
  return `${num(Math.round(days / 36.5) / 10)} năm`;
}

export function previewIntervals(card, now = new Date()) {
  return Object.fromEntries(RATINGS.map((r) => [r.value, formatDelay(schedule(card, r.value, now), now)]));
}

export function isDue(card, now = new Date(), { learnAhead = false } = {}) {
  if (card.state === 'new' || !card.due_at) return false;
  const due = new Date(card.due_at).getTime();
  if (card.state === 'review') return due <= endOfToday(now).getTime();
  const horizon = now.getTime() + (learnAhead ? SRS.learnAheadMinutes * MINUTE : 0);
  return due <= horizon;
}

/* Counts for a deck, as Anki shows them: new cards still available today,
 * learning cards (due now or later today), and reviews due today. */
export function deckCounts(cards, newLeftToday, now = new Date()) {
  const end = endOfToday(now).getTime();
  let fresh = 0, learning = 0, review = 0;
  for (const card of cards) {
    if (card.state === 'new') fresh += 1;
    else if (card.state === 'review') review += isDue(card, now) ? 1 : 0;
    else if (new Date(card.due_at).getTime() <= end) learning += 1;
  }
  return { new: Math.min(fresh, Math.max(0, newLeftToday)), learning, review };
}

/* The next card to show, or null. Learning cards that are due come first,
 * then reviews and new cards interleaved, then learning cards due within the
 * learn-ahead window so a short session does not stall on a 1-minute step.
 * `cards` must be in deck order. */
export function nextCard(cards, newLeftToday, now = new Date(), { reviewsDone = 0 } = {}) {
  const byDue = (a, b) => new Date(a.due_at) - new Date(b.due_at);
  const learningDue = cards
    .filter((c) => (c.state === 'learning' || c.state === 'relearning') && isDue(c, now))
    .sort(byDue);
  if (learningDue.length) return learningDue[0];

  const reviews = cards.filter((c) => c.state === 'review' && isDue(c, now)).sort(byDue);
  const fresh = newLeftToday > 0 ? cards.filter((c) => c.state === 'new') : [];

  /* One new card after every few reviews keeps new material from piling up
   * at the end of a long review session. */
  if (reviews.length && fresh.length) return reviewsDone % 4 === 3 ? fresh[0] : reviews[0];
  if (reviews.length) return reviews[0];
  if (fresh.length) return fresh[0];

  const ahead = cards
    .filter((c) => (c.state === 'learning' || c.state === 'relearning') && isDue(c, now, { learnAhead: true }))
    .sort(byDue);
  return ahead[0] ?? null;
}

/* When the deck will next have something to study, for the "finished for
 * now" screen. */
export function nextDueAt(cards) {
  const dates = cards.filter((c) => c.state !== 'new' && c.due_at).map((c) => new Date(c.due_at).getTime());
  return dates.length ? new Date(Math.min(...dates)) : null;
}
