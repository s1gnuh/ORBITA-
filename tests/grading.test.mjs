/* Answer checking on the device (js/grading.js) agrees with the database's rules. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAnswer, isRight, hasAnswer } from '../js/grading.js';

test('normalizeAnswer matches normalize_answer() in sql/functions.sql', () => {
  assert.equal(normalizeAnswer('  It’s   DONE.  '), "it's done");
  assert.equal(normalizeAnswer('“Hello”!!'), '"hello"');
  assert.equal(normalizeAnswer('a;'), 'a');
  assert.equal(normalizeAnswer(null), '');
  assert.equal(normalizeAnswer('go. to'), 'go. to', 'only trailing punctuation is dropped');
});

test('multiple choice, true / false', () => {
  const mc = { type: 'multiple_choice', options: [{ id: 'a', is_correct: false }, { id: 'b', is_correct: true }] };
  assert.equal(isRight(mc, 'b'), true);
  assert.equal(isRight(mc, 'a'), false);
  assert.equal(isRight(mc, null), false);
  const tf = { type: 'true_false', correct_answer: ' False ' };
  assert.equal(isRight(tf, 'false'), true);
  assert.equal(isRight(tf, 'true'), false);
});

test('fill in the blank and short answer accept any listed answer, normalised', () => {
  const q = { type: 'fill_blank', correct_answer: 'go\nwalk to work.\n' };
  assert.equal(isRight(q, ' GO '), true);
  assert.equal(isRight(q, 'Walk  to work'), true);
  assert.equal(isRight(q, 'run'), false);
  assert.equal(isRight(q, ''), false);
  assert.equal(isRight({ type: 'short_answer', correct_answer: '' }, ''), false);
});

test('matching is right only when every pair is', () => {
  const q = { type: 'matching', options: [{ id: '1', match_target: 'x' }, { id: '2', match_target: 'y' }] };
  assert.equal(isRight(q, { 1: 'x', 2: 'y' }), true);
  assert.equal(isRight(q, { 1: 'x', 2: 'x' }), false);
  assert.equal(isRight(q, { 1: 'x' }), false);
  assert.equal(hasAnswer(q, { 1: 'x' }), false);
  assert.equal(hasAnswer(q, { 1: 'x', 2: 'x' }), true);
  assert.equal(hasAnswer({ type: 'fill_blank' }, '  '), false);
});
