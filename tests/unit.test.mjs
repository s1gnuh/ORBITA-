/* Pure logic: spaced repetition and text helpers. No browser needed. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newCard, schedule, isDue } from '../js/srs.js';

const NOW = new Date('2026-01-10T08:00:00Z');
const minutes = (card) => Math.round((new Date(card.due_at) - NOW) / 60000);
const days = (card) => Math.round((new Date(card.due_at) - NOW) / 86400000);

test('a new card: Again → 1 min, Good → 1 min then 10 min, Easy → 4 days', () => {
  const again = schedule(newCard(), 1, NOW);
  assert.equal(again.state, 'learning');
  assert.equal(minutes(again), 1);
  const good = schedule(newCard(), 3, NOW);
  assert.equal(good.state, 'learning');
  assert.equal(minutes(good), 10);
  const graduated = schedule(good, 3, NOW);
  assert.equal(graduated.state, 'review');
  assert.equal(days(graduated), 1);
  assert.equal(days(schedule(newCard(), 4, NOW)), 4);
});

test('a review card grows with Good and Easy, shrinks ease on Hard and Again', () => {
  const card = { ...newCard(), state: 'review', interval_days: 10, ease: 2.5, due_at: NOW.toISOString(), reps: 5 };
  const good = schedule(card, 3, NOW);
  const easy = schedule(card, 4, NOW);
  const hard = schedule(card, 2, NOW);
  assert.equal(good.interval_days, 25);
  assert.ok(easy.interval_days > good.interval_days);
  assert.ok(hard.interval_days > card.interval_days && hard.interval_days < good.interval_days);
  assert.ok(hard.ease < card.ease && easy.ease > card.ease);
  const lapse = schedule(card, 1, NOW);
  assert.equal(lapse.state, 'relearning');
  assert.equal(lapse.lapses, 1);
  assert.equal(minutes(lapse), 10);
});

test('ease never drops below 1.3', () => {
  let card = { ...newCard(), state: 'review', interval_days: 5, ease: 1.35, due_at: NOW.toISOString() };
  for (let i = 0; i < 5; i += 1) card = schedule({ ...card, state: 'review' }, 1, NOW);
  assert.equal(card.ease, 1.3);
});

test('isDue: new cards never; reviews are due through the end of today, learning cards by the minute', () => {
  assert.equal(isDue(newCard(), NOW), false);
  const review = (due) => ({ ...newCard(), state: 'review', due_at: due.toISOString() });
  assert.equal(isDue(review(new Date(NOW.getTime() + 3600e3)), NOW), true, 'later today counts as due');
  assert.equal(isDue(review(new Date(NOW.getTime() + 3 * 86400e3)), NOW), false);
  const learning = { ...newCard(), state: 'learning', due_at: new Date(NOW.getTime() + 5 * 60e3).toISOString() };
  assert.equal(isDue(learning, NOW), false);
  assert.equal(isDue(learning, NOW, { learnAhead: true }), true);
});
