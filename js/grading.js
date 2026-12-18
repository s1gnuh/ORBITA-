/* ORBITA — checking an answer on the device
 *
 * Only for practising wrong answers again after an attempt has been
 * submitted and reviewed (js/retry.js). The student already holds the correct
 * answers at that point, so nothing is revealed that the review did not show.
 * It never produces a score: real grading happens in the database
 * (submit_exercise_attempt in sql/functions.sql), and normalizeAnswer mirrors
 * that function's normalize_answer() so practice agrees with the real thing.
 */

/* Lower-case, trimmed, single-spaced, typographic quotes straightened and
 * trailing punctuation dropped, so "It's done." matches "it’s done". */
export function normalizeAnswer(value) {
  return String(value ?? '')
    .replace(/[\u2019\u2018]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.!?;:,]+$/, '')
    .trim();
}

export const acceptedAnswers = (question) =>
  String(question.correct_answer ?? '').split('\n').map((s) => s.trim()).filter(Boolean);

/* Has the student given an answer worth checking? */
export function hasAnswer(question, value) {
  if (question.type === 'matching') {
    return value && typeof value === 'object' && question.options.every((option) => value[option.id]);
  }
  return typeof value === 'string' && value.trim() !== '';
}

/* `question` is a reviewed question (options carry is_correct / match_target,
 * correct_answer is present); `value` is what questionCard produced:
 * an option id, 'true' / 'false', text, or { optionId: target }. */
export function isRight(question, value) {
  switch (question.type) {
    case 'multiple_choice':
      return Boolean(question.options.find((option) => option.id === value)?.is_correct);
    case 'true_false':
      return typeof value === 'string' && value === String(question.correct_answer ?? '').trim().toLowerCase();
    case 'fill_blank':
    case 'short_answer': {
      const given = normalizeAnswer(value);
      return given !== '' && acceptedAnswers(question).some((accepted) => normalizeAnswer(accepted) === given);
    }
    case 'matching':
      return Boolean(value) && question.options.length > 0 && question.options.every((option) => value[option.id] === option.match_target);
    default:
      return false;
  }
}
