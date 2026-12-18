/* ORBITA — practise the questions you got wrong
 *
 * Offered on the result of the student's own attempt. The wrong questions
 * come back one at a time; each is checked on the device (js/grading.js) and
 * explained. Nothing is saved: no score, no attempt used, no XP. Questions
 * still wrong at the end can be run again, as many rounds as it takes.
 */

import { el, clear } from './utils.js';
import { questionCard, answerLines } from './question-ui.js';
import { isRight, hasAnswer } from './grading.js';

function shuffled(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/* The card shows no correctness: options keep only id and label. */
function asked(question) {
  return {
    ...question,
    options: question.options.map(({ id, label }) => ({ id, label })),
    targets: question.type === 'matching' ? shuffled([...new Set(question.options.map((o) => o.match_target).filter(Boolean))]) : undefined,
  };
}

export function startRetry({ host, questions, onExit }) {
  const results = [];
  let index = 0;
  let round = shuffled(questions);

  const top = (counter) => {
    const exit = el('button', { className: 'btn btn--quiet btn--sm', text: '← Về kết quả', attrs: { type: 'button' } });
    exit.addEventListener('click', onExit);
    return el('div', {
      className: 'section__head',
      children: [exit, el('p', { className: 'text-muted text-sm', text: counter })],
    });
  };

  function ask() {
    const question = round[index];
    let value = null;
    const check = el('button', { className: 'btn btn--primary btn--block', text: 'Kiểm tra', attrs: { type: 'button', disabled: true } });
    const feedback = el('div', { className: 'stack', attrs: { 'aria-live': 'polite' } });
    const card = questionCard(asked(question), index, null, (_id, next) => {
      value = next;
      check.disabled = !hasAnswer(question, value);
    }, round.length, { showPoints: false });
    card.querySelector('.question__done')?.remove();
    const list = el('ol', { className: 'quiz plain-list', attrs: { role: 'list' }, children: [card] });

    check.addEventListener('click', () => {
      const right = isRight(question, value);
      results.push({ id: question.id, right });
      list.inert = true;
      check.remove();

      const shown = {
        ...question,
        is_correct: right,
        selected_option_id: question.type === 'multiple_choice' ? value : null,
        response: typeof value === 'string' ? value : JSON.stringify(value),
      };
      const last = index === round.length - 1;
      const next = el('button', { className: 'btn btn--primary btn--block', text: last ? 'Xem kết quả luyện tập' : 'Câu tiếp', attrs: { type: 'button' } });
      next.addEventListener('click', () => { index += 1; if (last) summary(); else ask(); });
      feedback.append(
        el('div', {
          className: `card question question--${right ? 'correct' : 'wrong'} question--review stack`,
          children: [
            el('div', {
              className: 'question__head',
              children: [el('span', { className: `badge ${right ? 'badge--success' : 'badge--danger'}`, text: right ? 'Đúng rồi' : 'Chưa đúng' })],
            }),
            ...answerLines(shown),
            question.explanation?.trim()
              ? el('div', {
                  className: 'explanation',
                  children: [el('p', { className: 'explanation__label', text: 'Giải thích' }), el('p', { className: 'pre-line', text: question.explanation })],
                })
              : null,
          ],
        }),
        next,
      );
      next.focus({ preventScroll: false });
    });

    clear(host);
    host.append(top(`Luyện lại · câu ${index + 1}/${round.length}`), el('div', { className: 'stack', children: [list, check, feedback] }));
    window.scrollTo({ top: 0 });
  }

  function summary() {
    const stillWrong = round.filter((q) => !results.find((r) => r.id === q.id && r.right));
    const right = round.length - stillWrong.length;
    const again = el('button', { className: 'btn btn--primary btn--block', text: `Làm lại ${stillWrong.length} câu còn sai`, attrs: { type: 'button' } });
    again.addEventListener('click', () => { round = shuffled(stillWrong); index = 0; results.length = 0; ask(); });
    const back = el('button', { className: `btn btn--${stillWrong.length ? 'secondary' : 'primary'} btn--block`, text: 'Về kết quả', attrs: { type: 'button' } });
    back.addEventListener('click', onExit);

    clear(host);
    host.append(
      el('section', {
        className: 'result section',
        children: [
          el('p', { className: 'result__eyebrow', text: 'Luyện lại các câu sai' }),
          el('p', { className: 'result__detail', text: `Bạn làm đúng ${right}/${round.length} câu` }),
          el('p', {
            className: 'text-subtle text-sm',
            text: stillWrong.length ? 'Chỉ để luyện tập: không tính vào điểm hay XP.' : 'Bạn đã sửa được hết các câu sai. Chỉ để luyện tập: không tính vào điểm hay XP.',
          }),
        ],
      }),
      el('div', { className: 'stack', children: [stillWrong.length ? again : null, back] }),
    );
    back.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }

  ask();
}
