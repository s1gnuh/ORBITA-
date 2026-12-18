/* ORBITA — how the student is doing in each skill
 *
 * Averages the student's own exercise results by the skill of the lesson each
 * exercise belongs to. Only the latest attempt of each exercise counts, so a
 * low first try does not weigh forever once it has been redone. No DOM here.
 */

import { scorePct } from './utils.js';
import { SKILLS } from './config.js';

/* Below this average a skill is suggested for more practice. */
export const WEAK_BELOW = 70;

/* `attempts` are submitted attempts, newest first, each with
 * exercises(lessons(skill)). → [{ skill, label, pct, exercises, weak }],
 * weakest first. */
export function skillScores(attempts) {
  const latest = new Map();
  for (const attempt of attempts ?? []) {
    const skill = attempt.exercises?.lessons?.skill;
    if (!skill || !(Number(attempt.max_score) > 0) || latest.has(attempt.exercise_id)) continue;
    latest.set(attempt.exercise_id, { skill, pct: scorePct(attempt.score, attempt.max_score) });
  }

  const bySkill = new Map();
  for (const { skill, pct } of latest.values()) {
    const entry = bySkill.get(skill) ?? { total: 0, exercises: 0 };
    entry.total += pct;
    entry.exercises += 1;
    bySkill.set(skill, entry);
  }

  return SKILLS.filter((s) => bySkill.has(s.key))
    .map((s) => {
      const { total, exercises } = bySkill.get(s.key);
      const pct = Math.round(total / exercises);
      return { skill: s.key, label: s.label, icon: s.icon, pct, exercises, weak: pct < WEAK_BELOW };
    })
    .sort((a, b) => a.pct - b.pct);
}
