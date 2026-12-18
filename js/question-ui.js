/* ORBITA — how a question looks
 *
 * Shared by the exercise attempt, its review and the retry of wrong answers
 * (js/exercises.js, js/retry.js).
 */

import { el } from './utils.js';

export const TYPE_LABELS = {
  multiple_choice: 'Trắc nghiệm',
  true_false: 'Đúng hoặc sai',
  fill_blank: 'Điền vào chỗ trống',
  matching: 'Nối cặp',
  short_answer: 'Trả lời ngắn',
};

export function points(value) {
  const n = Math.round(Number(value) * 100) / 100;
  return Number.isFinite(n) ? String(n) : '0';
}

/* One question as an answerable card. `update(id, value)` receives each change. */
export function questionCard(question, index, value, update, total, { showPoints = true } = {}) {
  const legendId = `q-${question.id}`;
  let input;

  if (question.type === 'multiple_choice' || question.type === 'true_false') {
    const choices = question.type === 'true_false'
      ? [{ id: 'true', label: 'Đúng' }, { id: 'false', label: 'Sai' }]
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
          attrs: { 'aria-label': `Ghép với ${option.label}` },
          children: [
            el('option', { text: 'Chọn…', attrs: { value: '' } }),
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
        placeholder: multiline ? 'Câu trả lời của bạn' : 'Nhập từ hoặc cụm từ còn thiếu',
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
            text: `Câu ${index + 1}/${total} · ${TYPE_LABELS[question.type] ?? ''}${showPoints ? ` · ${points(question.points)} điểm` : ''}`,
          }),
          el('span', { className: 'question__done', text: 'Đã trả lời' }),
        ],
      }),
      el('p', { className: 'question__prompt pre-line', text: question.prompt, attrs: { id: legendId, tabindex: '-1', lang: 'en' } }),
      input,
    ],
  });
}

/* What the student answered and what was right, as lines under a question. */
function answerLine(label, value, variant) {
  return el('p', {
    className: `answer${variant ? ` answer--${variant}` : ''}`,
    children: [el('span', { className: 'answer__label', text: `${label}: ` }), el('span', { text: value })],
  });
}

export function answerLines(question) {
  const options = question.options ?? [];
  const none = 'Không có câu trả lời';

  if (question.type === 'multiple_choice') {
    const chosen = options.find((option) => option.id === question.selected_option_id);
    const correct = options.filter((option) => option.is_correct).map((option) => option.label);
    return [
      answerLine('Câu trả lời của bạn', chosen?.label ?? question.response ?? none, question.is_correct ? 'right' : 'wrong'),
      question.is_correct ? null : answerLine('Đáp án đúng', correct.join(' / ') || '—'),
    ];
  }

  if (question.type === 'true_false') {
    const word = (v) => (v === 'true' ? 'Đúng' : v === 'false' ? 'Sai' : null);
    return [
      answerLine('Câu trả lời của bạn', word(question.response) ?? none, question.is_correct ? 'right' : 'wrong'),
      question.is_correct ? null : answerLine('Đáp án đúng', word(String(question.correct_answer ?? '').trim().toLowerCase()) ?? '—'),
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
                  right ? null : el('span', { className: 'match-review__correct', text: ` (đúng: ${option.match_target ?? '—'})` }),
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
    answerLine('Câu trả lời của bạn', question.response?.trim() ? question.response : none, question.is_correct ? 'right' : 'wrong'),
    question.is_correct || !accepted.length
      ? null
      : answerLine(accepted.length > 1 ? 'Các đáp án được chấp nhận' : 'Đáp án đúng', accepted.join(' / ')),
  ];
}
