/* Per-skill results for My Learning (js/skills.js). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skillScores } from '../js/skills.js';

const attempt = (exercise_id, skill, score, max_score) => ({ exercise_id, score, max_score, exercises: { lessons: { skill } } });

test('only the latest attempt of each exercise counts, newest first', () => {
  const scores = skillScores([attempt('e1', 'grammar', 9, 10), attempt('e1', 'grammar', 2, 10), attempt('e2', 'grammar', 5, 10)]);
  assert.deepEqual(scores.map((s) => [s.skill, s.pct, s.exercises]), [['grammar', 70, 2]]);
});

test('weakest skill first, flagged below 70%', () => {
  const scores = skillScores([attempt('a', 'vocabulary', 10, 10), attempt('b', 'grammar', 6, 10), attempt('c', 'reading', 7, 10)]);
  assert.deepEqual(scores.map((s) => [s.skill, s.pct, s.weak]), [['grammar', 60, true], ['reading', 70, false], ['vocabulary', 100, false]]);
});

test('attempts without a skill or a score to measure against are ignored', () => {
  assert.deepEqual(skillScores([attempt('a', null, 1, 1), attempt('b', 'grammar', 0, 0), { exercise_id: 'c', score: 1, max_score: 1 }]), []);
  assert.deepEqual(skillScores(null), []);
});
