/* ORBITA — exercise and test authoring
 *
 * An exercise belongs to a lesson and holds ordered questions of five types.
 * Correct answers live in questions.correct_answer and question_options, both
 * admin-only under RLS; students only ever see them through the review
 * function after submitting (sql/functions.sql).
 *
 * Answer storage per type:
 *   multiple_choice  options, exactly one with is_correct
 *   true_false       correct_answer = 'true' | 'false'
 *   fill_blank       correct_answer = accepted answers, one per line
 *   short_answer     correct_answer = accepted answers, one per line
 *   matching         options: label (left) + match_target (right)
 */

import { supabase } from './supabase.js';
import { el, formatDate, scorePct } from './utils.js';
import {
  refresh, paint, setTitle, collapsible, expand, formMessage, sectionHead, backLink, field,
  textInput, textArea, selectInput, checkbox, button, smallButton, deleteButton, iconButton,
  actions, inlineCreate, dangerZone, onSubmit, onAction, invalid, orderButtons, confirmDelete,
} from './admin-kit.js';
import { questionsImport } from './admin-import.js';

export const QUESTION_TYPES = {
  multiple_choice: 'Trắc nghiệm',
  true_false: 'Đúng / Sai',
  fill_blank: 'Điền vào chỗ trống',
  matching: 'Nối cặp',
  short_answer: 'Trả lời ngắn',
};

const KIND_LABEL = { exercise: 'Bài tập', test: 'Bài kiểm tra' };

/* --- Inside the lesson editor ------------------------------------------- */

export async function loadLessonExercises(lessonId) {
  const { data, error } = await supabase
    .from('exercises')
    .select('id, title, kind, is_published, sort_order, questions(count)')
    .eq('lesson_id', lessonId)
    .order('sort_order')
    .order('created_at');
  if (error) throw error;
  return data;
}

export function exercisesSection(lesson, exercises) {
  const message = formMessage();
  const list = el('div', { className: 'stack stack--tight' });

  if (!exercises.length) {
    list.append(
      el('p', {
        className: 'text-muted text-sm',
        text: 'Chưa có bài tập hay bài kiểm tra. Câu hỏi đọc hiểu và nghe hiểu cũng đặt ở đây.',
      }),
    );
  }

  exercises.forEach((exercise, index) => {
    const count = exercise.questions?.[0]?.count ?? 0;
    list.append(
      el('div', {
        className: 'row',
        children: [
          el('a', {
            className: 'row__body',
            attrs: { href: `#exercise/${exercise.id}` },
            children: [
              el('p', { className: 'row__title', text: exercise.title }),
              el('p', {
                className: 'row__sub',
                text: `${KIND_LABEL[exercise.kind]} · ${count} câu hỏi`,
              }),
            ],
          }),
          exercise.is_published ? null : el('span', { className: 'badge badge--warning', text: 'Bản nháp' }),
          ...orderButtons('exercises', exercises, index, message, 'bài tập'),
        ],
      }),
    );
  });

  const add = inlineCreate('Tên bài mới', 'Thêm bài tập', async (title) => {
    const { data, error } = await supabase
      .from('exercises')
      .insert({ lesson_id: lesson.id, title, sort_order: exercises.length, is_published: false })
      .select('id')
      .single();
    if (error) throw error;
    window.location.hash = `#exercise/${data.id}`;
  });

  return el('section', {
    className: 'card stack section',
    children: [sectionHead('Bài tập và bài kiểm tra'), message, list, add],
  });
}

/* --- Exercise editor view ----------------------------------------------- */

export async function viewExercise(ctx, id) {
  const [exerciseResult, questionsResult, attemptsResult] = await Promise.all([
    supabase
      .from('exercises')
      .select('id, lesson_id, title, description, kind, duration_minutes, passing_score, max_attempts, is_published, lessons(id, title)')
      .eq('id', id)
      .single(),
    supabase
      .from('questions')
      .select('id, type, prompt, explanation, points, correct_answer, sort_order, question_options(id, label, match_target, is_correct, sort_order)')
      .eq('exercise_id', id)
      .order('sort_order')
      .order('created_at'),
    supabase
      .from('exercise_attempts')
      .select('id, submitted_at, score, max_score, passed, profiles(full_name, email)')
      .eq('exercise_id', id)
      .not('submitted_at', 'is', null)
      .order('submitted_at', { ascending: false })
      .limit(50),
  ]);
  if (exerciseResult.error) throw exerciseResult.error;
  if (questionsResult.error) throw questionsResult.error;
  if (attemptsResult.error) throw attemptsResult.error;

  const exercise = exerciseResult.data;
  const questions = questionsResult.data.map((question) => ({
    ...question,
    options: [...question.question_options].sort((a, b) => a.sort_order - b.sort_order),
  }));
  setTitle(exercise.title);

  paint(
    ctx,
    backLink(`#lesson/${exercise.lesson_id}`, exercise.lessons?.title ?? 'Bài học'),
    exerciseForm(exercise, questions),
    questionsSection(exercise, questions),
    resultsSection(attemptsResult.data),
    dangerZone(
      `Xóa ${KIND_LABEL[exercise.kind].toLowerCase()}`,
      'Thao tác này xóa mọi câu hỏi cùng mọi lượt làm bài và điểm của học viên. Không thể hoàn tác.',
      async () => {
        const { error } = await supabase.from('exercises').delete().eq('id', exercise.id);
        if (error) throw error;
        window.location.hash = `#lesson/${exercise.lesson_id}`;
      },
    ),
  );
}

function exerciseForm(exercise, questions) {
  const message = formMessage();
  const title = textInput('title', exercise.title, { maxlength: 160 });
  const description = textArea('description', exercise.description, 2);
  const kind = selectInput(
    'kind',
    [{ value: 'exercise', label: 'Bài tập — luyện tập' }, { value: 'test', label: 'Bài kiểm tra — có chấm điểm' }],
    exercise.kind,
  );
  const duration = textInput('duration', exercise.duration_minutes, { type: 'number', min: 1, step: 1, inputmode: 'numeric' });
  const passing = textInput('passing', exercise.passing_score, { type: 'number', min: 0, max: 100, step: 1, inputmode: 'numeric' });
  const attempts = textInput('attempts', exercise.max_attempts, { type: 'number', min: 1, step: 1, inputmode: 'numeric' });
  const published = checkbox('Đã xuất bản — học viên đã đăng ký làm được', exercise.is_published);
  const save = button('Lưu', 'primary', { type: 'submit' });

  const form = el('form', {
    className: 'card stack section',
    attrs: { novalidate: true },
    children: [
      el('h2', { className: 'section__title', text: 'Cài đặt' }),
      message,
      field('Tiêu đề', title),
      field('Hướng dẫn', description),
      field('Loại', kind),
      el('div', {
        className: 'field-grid',
        children: [
          field('Thời gian (phút)', duration, 'Để trống nếu không giới hạn.'),
          field('Điểm đạt (%)', passing),
          field('Số lượt làm tối đa', attempts, 'Để trống nếu không giới hạn.'),
        ],
      }),
      published.node,
      actions(save),
    ],
  });

  onSubmit(form, save, message, 'Đang lưu…', async () => {
    const whole = (input, { min, max, optional }) => {
      const raw = input.value.trim();
      if (!raw) {
        if (optional) return null;
        throw invalid('Hãy điền đủ các số bắt buộc.');
      }
      const value = Number(raw);
      if (!Number.isInteger(value) || value < min || (max !== undefined && value > max)) {
        throw invalid(`Hãy dùng số nguyên${max !== undefined ? ` từ ${min} đến ${max}` : ` tối thiểu ${min}`}.`);
      }
      return value;
    };

    if (!title.value.trim()) throw invalid('Hãy đặt tiêu đề.');
    const payload = {
      title: title.value.trim(),
      description: description.value.trim() || null,
      kind: kind.value,
      duration_minutes: whole(duration, { min: 1, optional: true }),
      passing_score: whole(passing, { min: 0, max: 100 }),
      max_attempts: whole(attempts, { min: 1, optional: true }),
      is_published: published.input.checked,
    };

    if (payload.is_published) {
      if (!questions.length) throw invalid('Hãy thêm ít nhất một câu hỏi trước khi xuất bản.');
      if (questions.some(questionProblem)) {
        throw invalid('Hãy sửa các câu hỏi được đánh dấu “Chưa hoàn chỉnh” trước khi xuất bản.');
      }
    }

    const { error } = await supabase.from('exercises').update(payload).eq('id', exercise.id);
    if (error) throw error;
    setTitle(payload.title);
    return 'Đã lưu.';
  });
  return form;
}

/* --- Questions ---------------------------------------------------------- */

/* Why a question cannot be graded yet, or null if it can. */
function questionProblem(question) {
  const options = question.options ?? [];
  const answers = (question.correct_answer ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
  if (!question.prompt?.trim()) return 'Chưa có nội dung câu hỏi.';
  switch (question.type) {
    case 'multiple_choice':
      if (options.length < 2) return 'Cần ít nhất hai lựa chọn.';
      if (options.filter((o) => o.is_correct).length !== 1) return 'Hãy đánh dấu đúng một lựa chọn đúng.';
      return null;
    case 'true_false':
      return ['true', 'false'].includes(question.correct_answer) ? null : 'Hãy chọn đáp án đúng.';
    case 'fill_blank':
    case 'short_answer':
      return answers.length ? null : 'Hãy thêm ít nhất một đáp án được chấp nhận.';
    case 'matching':
      if (options.length < 2) return 'Cần ít nhất hai cặp.';
      if (options.some((o) => !o.match_target)) return 'Mỗi cặp cần đủ hai vế.';
      return null;
    default:
      return 'Loại câu hỏi không xác định.';
  }
}

function questionsSection(exercise, questions) {
  const message = formMessage();
  const list = el('div', { className: 'stack' });

  if (!questions.length) {
    list.append(el('p', { className: 'text-muted text-sm', text: 'Chưa có câu hỏi nào.' }));
  }
  questions.forEach((question, index) => list.append(questionCard(question, index, questions, message)));

  const type = selectInput(
    'type',
    Object.entries(QUESTION_TYPES).map(([value, label]) => ({ value, label })),
    'multiple_choice',
  );
  type.setAttribute('aria-label', 'Loại câu hỏi');
  const add = button('Thêm câu hỏi', 'secondary');
  const addMessage = formMessage();

  onAction(add, addMessage, 'Đang thêm…', async () => {
    const { data, error } = await supabase
      .from('questions')
      .insert({
        exercise_id: exercise.id,
        type: type.value,
        prompt: 'Câu hỏi mới',
        points: 1,
        correct_answer: type.value === 'true_false' ? 'true' : null,
        sort_order: questions.length,
      })
      .select('id')
      .single();
    if (error) throw error;
    expand(`question:${data.id}`);
    await refresh();
  });

  const total = questions.reduce((sum, q) => sum + Number(q.points), 0);

  return el('section', {
    className: 'section stack',
    children: [
      sectionHead(`Câu hỏi · ${total} điểm`),
      message,
      list,
      addMessage,
      el('div', { className: 'inline-form', children: [type, add] }),
      questionsImport(exercise, questions),
      el('p', {
        className: 'field__hint',
        text: 'Loại câu hỏi không đổi được sau khi tạo. Muốn đổi, hãy xóa câu hỏi và thêm câu mới.',
      }),
    ],
  });
}

function questionCard(question, index, questions, message) {
  const edit = smallButton('Sửa');
  const remove = deleteButton();
  const editor = questionEditor(question);
  collapsible(`question:${question.id}`, editor, edit);

  onAction(remove, message, '…', async () => {
    if (!(await confirmDelete(`Xóa câu hỏi ${index + 1}?`, 'Các câu trả lời của học viên cho câu này cũng bị xóa.'))) return;
    const { error } = await supabase.from('questions').delete().eq('id', question.id);
    if (error) throw error;
    await refresh();
  });

  const problem = questionProblem(question);
  const points = Number(question.points);

  return el('article', {
    className: 'card entry',
    children: [
      el('div', {
        className: 'entry__head',
        children: [
          el('div', {
            className: 'row__body',
            children: [
              el('p', {
                className: 'module__eyebrow',
                text: `Câu ${index + 1} · ${QUESTION_TYPES[question.type]} · ${points} điểm`,
              }),
              el('p', { className: 'entry__prompt', text: question.prompt }),
            ],
          }),
          ...orderButtons('questions', questions, index, message, 'câu hỏi'),
        ],
      }),
      problem
        ? el('p', { className: 'badge badge--warning badge--block', text: `Chưa hoàn chỉnh — ${problem}` })
        : null,
      actions(edit, remove),
      editor,
    ],
  });
}

function questionEditor(question) {
  const message = formMessage();
  const prompt = textArea('prompt', question.prompt, 3);
  const points = textInput('points', question.points, { type: 'number', min: 0.5, step: 0.5, inputmode: 'decimal' });
  const explanation = textArea('explanation', question.explanation, 2);
  const save = smallButton('Lưu câu hỏi', 'primary', { type: 'submit' });
  const answer = answerEditor(question);

  const promptHint = {
    fill_blank: 'Đánh dấu chỗ trống bằng ___ (ba dấu gạch dưới).',
    matching: 'Ví dụ: “Match each word with its meaning.”',
  }[question.type];

  const form = el('form', {
    className: 'entry__editor stack',
    attrs: { novalidate: true },
    children: [
      message,
      field('Câu hỏi', prompt, promptHint),
      answer.node,
      field('Điểm', points),
      field('Giải thích', explanation, 'Tùy chọn. Hiển thị cho học viên khi họ xem lại bài làm.'),
      actions(save),
    ],
  });

  onSubmit(form, save, message, 'Đang lưu…', async () => {
    if (!prompt.value.trim()) throw invalid('Hãy viết câu hỏi trước.');
    const value = Number(points.value);
    if (!(value > 0)) throw invalid('Điểm phải lớn hơn 0.');

    const { correctAnswer, options } = answer.read();
    const { error } = await supabase
      .from('questions')
      .update({
        prompt: prompt.value.trim(),
        points: value,
        explanation: explanation.value.trim() || null,
        correct_answer: correctAnswer,
      })
      .eq('id', question.id);
    if (error) throw error;

    if (options) await syncOptions(question.id, question.options, options);
    await refresh();
    return 'Đã lưu.';
  });
  return form;
}

/* Returns { node, read } where read() validates the inputs and yields the
 * correct_answer value plus, for option-based types, the desired options. */
function answerEditor(question) {
  switch (question.type) {
    case 'multiple_choice':
      return choiceEditor(question);
    case 'matching':
      return matchingEditor(question);
    case 'true_false': {
      const select = selectInput(
        'correct',
        [{ value: 'true', label: 'Đúng' }, { value: 'false', label: 'Sai' }],
        question.correct_answer ?? 'true',
      );
      return {
        node: field('Đáp án đúng', select),
        read: () => ({ correctAnswer: select.value, options: null }),
      };
    }
    default: {
      const accepted = textArea('accepted', question.correct_answer, 3);
      return {
        node: field(
          'Các đáp án được chấp nhận',
          accepted,
          'Mỗi dòng một đáp án. Khi chấm, hệ thống bỏ qua chữ hoa, khoảng trắng thừa và dấu câu cuối.',
        ),
        read: () => {
          const lines = accepted.value.split('\n').map((s) => s.trim()).filter(Boolean);
          if (!lines.length) throw invalid('Hãy thêm ít nhất một đáp án được chấp nhận.');
          return { correctAnswer: lines.join('\n'), options: null };
        },
      };
    }
  }
}

function choiceEditor(question) {
  const group = `correct-${question.id}`;
  const rows = el('div', { className: 'stack stack--tight' });

  const addRow = (option = {}) => {
    const radio = el('input', { attrs: { type: 'radio', name: group, 'aria-label': 'Lựa chọn đúng' } });
    radio.checked = Boolean(option.is_correct);
    const label = textInput('option', option.label, { maxlength: 300, placeholder: 'Nội dung lựa chọn' });
    const remove = iconButton('×', 'Xóa lựa chọn');
    const row = el('div', {
      className: 'option-row',
      attrs: { 'data-option-id': option.id ?? '' },
      children: [radio, label, remove],
    });
    remove.addEventListener('click', () => row.remove());
    rows.append(row);
  };

  for (const option of question.options) addRow(option);
  if (question.options.length === 0) {
    addRow();
    addRow();
  }

  const more = smallButton('Thêm lựa chọn', 'quiet');
  more.addEventListener('click', () => addRow());

  return {
    node: el('div', {
      className: 'field',
      children: [
        el('p', { className: 'field__label', text: 'Các lựa chọn — chọn đáp án đúng' }),
        rows,
        actions(more),
      ],
    }),
    read: () => {
      const options = [...rows.children]
        .map((row) => ({
          id: row.dataset.optionId || null,
          label: row.querySelector('.input').value.trim(),
          match_target: null,
          is_correct: row.querySelector('input[type="radio"]').checked,
        }))
        .filter((option) => option.label);
      if (options.length < 2) throw invalid('Hãy nhập ít nhất hai lựa chọn.');
      if (options.filter((option) => option.is_correct).length !== 1) {
        throw invalid('Hãy chọn một lựa chọn đúng.');
      }
      return { correctAnswer: null, options };
    },
  };
}

function matchingEditor(question) {
  const rows = el('div', { className: 'stack stack--tight' });

  const addRow = (option = {}) => {
    const left = textInput('left', option.label, { maxlength: 200, placeholder: 'Vế trái', 'aria-label': 'Vế trái' });
    const right = textInput('right', option.match_target, { maxlength: 200, placeholder: 'Vế phải', 'aria-label': 'Vế phải' });
    const remove = iconButton('×', 'Xóa cặp');
    const row = el('div', {
      className: 'pair-row',
      attrs: { 'data-option-id': option.id ?? '' },
      children: [left, el('span', { className: 'pair-row__arrow', text: '→', attrs: { 'aria-hidden': 'true' } }), right, remove],
    });
    remove.addEventListener('click', () => row.remove());
    rows.append(row);
  };

  for (const option of question.options) addRow(option);
  if (question.options.length === 0) {
    addRow();
    addRow();
  }

  const more = smallButton('Thêm cặp', 'quiet');
  more.addEventListener('click', () => addRow());

  return {
    node: el('div', {
      className: 'field',
      children: [
        el('p', { className: 'field__label', text: 'Các cặp' }),
        el('p', { className: 'field__hint', text: 'Học viên sẽ thấy vế phải được xáo trộn.' }),
        rows,
        actions(more),
      ],
    }),
    read: () => {
      const options = [];
      for (const row of rows.children) {
        const [left, right] = row.querySelectorAll('.input');
        const label = left.value.trim();
        const target = right.value.trim();
        if (!label && !target) continue;
        if (!label || !target) throw invalid('Mỗi cặp cần có cả vế trái và vế phải.');
        options.push({ id: row.dataset.optionId || null, label, match_target: target, is_correct: false });
      }
      if (options.length < 2) throw invalid('Hãy nhập ít nhất hai cặp.');
      return { correctAnswer: null, options };
    },
  };
}

/* Updates options in place rather than replacing them, so ids referenced by
 * earlier answers (exercise_answers.selected_option_id) survive an edit. */
async function syncOptions(questionId, existing, desired) {
  const keep = new Set(desired.filter((option) => option.id).map((option) => option.id));
  const removed = existing.filter((option) => !keep.has(option.id)).map((option) => option.id);

  if (removed.length) {
    const { error } = await supabase.from('question_options').delete().in('id', removed);
    if (error) throw error;
  }

  const writes = desired.map((option, index) => {
    const values = {
      label: option.label,
      match_target: option.match_target,
      is_correct: option.is_correct,
      sort_order: index,
    };
    return option.id
      ? supabase.from('question_options').update(values).eq('id', option.id)
      : supabase.from('question_options').insert({ ...values, question_id: questionId });
  });
  const results = await Promise.all(writes);
  const failed = results.find((result) => result.error);
  if (failed) throw failed.error;
}

/* --- Results ------------------------------------------------------------ */

function resultsSection(attempts) {
  const list = el('div', { className: 'stack stack--tight' });

  if (!attempts.length) {
    list.append(el('p', { className: 'text-muted text-sm', text: 'Chưa có lượt làm bài nào được nộp.' }));
  }

  for (const attempt of attempts) {
    const pct = scorePct(attempt.score, attempt.max_score);
    list.append(
      el('a', {
        className: 'row row--interactive',
        attrs: { href: `exercise.html?attempt=${attempt.id}`, target: '_blank', rel: 'noopener' },
        children: [
          el('div', {
            className: 'row__body',
            children: [
              el('p', { className: 'row__title', text: attempt.profiles?.full_name || attempt.profiles?.email || 'Học viên' }),
              el('p', {
                className: 'row__sub',
                text: `${formatDate(attempt.submitted_at)} · ${Number(attempt.score)} / ${Number(attempt.max_score)}`,
              }),
            ],
          }),
          el('span', {
            className: `badge ${attempt.passed ? 'badge--success' : 'badge--danger'}`,
            text: `${pct}%`,
          }),
        ],
      }),
    );
  }

  return el('section', {
    className: 'section stack',
    children: [sectionHead('Kết quả'), list],
  });
}
