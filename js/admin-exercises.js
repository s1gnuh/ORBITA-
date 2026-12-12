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
import { el, formatDate } from './utils.js';
import {
  refresh, paint, setTitle, collapsible, expand, formMessage, sectionHead, backLink, field,
  textInput, textArea, selectInput, checkbox, button, smallButton, deleteButton, iconButton,
  actions, inlineCreate, dangerZone, onSubmit, onAction, invalid, orderButtons, confirmDelete,
} from './admin-kit.js';

export const QUESTION_TYPES = {
  multiple_choice: 'Multiple choice',
  true_false: 'True / False',
  fill_blank: 'Fill in the blank',
  matching: 'Matching',
  short_answer: 'Short answer',
};

const KIND_LABEL = { exercise: 'Exercise', test: 'Test' };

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
        text: 'No exercises or tests yet. Comprehension questions for reading and listening go here too.',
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
                text: `${KIND_LABEL[exercise.kind]} · ${count} question${count === 1 ? '' : 's'}`,
              }),
            ],
          }),
          exercise.is_published ? null : el('span', { className: 'badge badge--warning', text: 'Draft' }),
          ...orderButtons('exercises', exercises, index, message, 'exercise'),
        ],
      }),
    );
  });

  const add = inlineCreate('New exercise or test title', 'Add exercise', async (title) => {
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
    children: [sectionHead('Exercises and tests'), message, list, add],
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
    backLink(`#lesson/${exercise.lesson_id}`, exercise.lessons?.title ?? 'Lesson'),
    exerciseForm(exercise, questions),
    questionsSection(exercise, questions),
    resultsSection(attemptsResult.data),
    dangerZone(
      `Delete ${KIND_LABEL[exercise.kind].toLowerCase()}`,
      'This deletes every question and every student attempt and score recorded for it. It cannot be undone.',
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
    [{ value: 'exercise', label: 'Exercise — practice' }, { value: 'test', label: 'Test — assessed' }],
    exercise.kind,
  );
  const duration = textInput('duration', exercise.duration_minutes, { type: 'number', min: 1, step: 1, inputmode: 'numeric' });
  const passing = textInput('passing', exercise.passing_score, { type: 'number', min: 0, max: 100, step: 1, inputmode: 'numeric' });
  const attempts = textInput('attempts', exercise.max_attempts, { type: 'number', min: 1, step: 1, inputmode: 'numeric' });
  const published = checkbox('Published — available to enrolled students', exercise.is_published);
  const save = button('Save', 'primary', { type: 'submit' });

  const form = el('form', {
    className: 'card stack section',
    attrs: { novalidate: true },
    children: [
      el('h2', { className: 'section__title', text: 'Settings' }),
      message,
      field('Title', title),
      field('Instructions', description),
      field('Type', kind),
      el('div', {
        className: 'field-grid',
        children: [
          field('Time limit (minutes)', duration, 'Empty for untimed.'),
          field('Pass mark (%)', passing),
          field('Attempts allowed', attempts, 'Empty for unlimited.'),
        ],
      }),
      published.node,
      actions(save),
    ],
  });

  onSubmit(form, save, message, 'Saving…', async () => {
    const whole = (input, { min, max, optional }) => {
      const raw = input.value.trim();
      if (!raw) {
        if (optional) return null;
        throw invalid('Fill in every required number.');
      }
      const value = Number(raw);
      if (!Number.isInteger(value) || value < min || (max !== undefined && value > max)) {
        throw invalid(`Use a whole number${max !== undefined ? ` from ${min} to ${max}` : ` of at least ${min}`}.`);
      }
      return value;
    };

    if (!title.value.trim()) throw invalid('Give it a title.');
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
      if (!questions.length) throw invalid('Add at least one question before publishing.');
      if (questions.some(questionProblem)) {
        throw invalid('Fix the questions marked Incomplete before publishing.');
      }
    }

    const { error } = await supabase.from('exercises').update(payload).eq('id', exercise.id);
    if (error) throw error;
    setTitle(payload.title);
    return 'Saved.';
  });
  return form;
}

/* --- Questions ---------------------------------------------------------- */

/* Why a question cannot be graded yet, or null if it can. */
function questionProblem(question) {
  const options = question.options ?? [];
  const answers = (question.correct_answer ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
  if (!question.prompt?.trim()) return 'No question text.';
  switch (question.type) {
    case 'multiple_choice':
      if (options.length < 2) return 'Needs at least two options.';
      if (options.filter((o) => o.is_correct).length !== 1) return 'Mark exactly one correct option.';
      return null;
    case 'true_false':
      return ['true', 'false'].includes(question.correct_answer) ? null : 'Choose the correct answer.';
    case 'fill_blank':
    case 'short_answer':
      return answers.length ? null : 'Add at least one accepted answer.';
    case 'matching':
      if (options.length < 2) return 'Needs at least two pairs.';
      if (options.some((o) => !o.match_target)) return 'Every pair needs both sides.';
      return null;
    default:
      return 'Unknown question type.';
  }
}

function questionsSection(exercise, questions) {
  const message = formMessage();
  const list = el('div', { className: 'stack' });

  if (!questions.length) {
    list.append(el('p', { className: 'text-muted text-sm', text: 'No questions yet.' }));
  }
  questions.forEach((question, index) => list.append(questionCard(question, index, questions, message)));

  const type = selectInput(
    'type',
    Object.entries(QUESTION_TYPES).map(([value, label]) => ({ value, label })),
    'multiple_choice',
  );
  type.setAttribute('aria-label', 'Question type');
  const add = button('Add question', 'secondary');
  const addMessage = formMessage();

  onAction(add, addMessage, 'Adding…', async () => {
    const { data, error } = await supabase
      .from('questions')
      .insert({
        exercise_id: exercise.id,
        type: type.value,
        prompt: 'New question',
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
      sectionHead(`Questions · ${total} point${total === 1 ? '' : 's'}`),
      message,
      list,
      addMessage,
      el('div', { className: 'inline-form', children: [type, add] }),
      el('p', {
        className: 'field__hint',
        text: 'The type is fixed once a question exists. To change it, delete the question and add a new one.',
      }),
    ],
  });
}

function questionCard(question, index, questions, message) {
  const edit = smallButton('Edit');
  const remove = deleteButton();
  const editor = questionEditor(question);
  collapsible(`question:${question.id}`, editor, edit);

  onAction(remove, message, '…', async () => {
    if (!(await confirmDelete(`Delete question ${index + 1}?`, 'Answers students gave to it are deleted too.'))) return;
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
                text: `Question ${index + 1} · ${QUESTION_TYPES[question.type]} · ${points} pt${points === 1 ? '' : 's'}`,
              }),
              el('p', { className: 'entry__prompt', text: question.prompt }),
            ],
          }),
          ...orderButtons('questions', questions, index, message, 'question'),
        ],
      }),
      problem
        ? el('p', { className: 'badge badge--warning badge--block', text: `Incomplete — ${problem}` })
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
  const save = smallButton('Save question', 'primary', { type: 'submit' });
  const answer = answerEditor(question);

  const promptHint = {
    fill_blank: 'Mark the gap with ___ (three underscores).',
    matching: 'For example: “Match each word with its meaning.”',
  }[question.type];

  const form = el('form', {
    className: 'entry__editor stack',
    attrs: { novalidate: true },
    children: [
      message,
      field('Question', prompt, promptHint),
      answer.node,
      field('Points', points),
      field('Explanation', explanation, 'Optional. Shown to students when they review their answers.'),
      actions(save),
    ],
  });

  onSubmit(form, save, message, 'Saving…', async () => {
    if (!prompt.value.trim()) throw invalid('Write the question first.');
    const value = Number(points.value);
    if (!(value > 0)) throw invalid('Points must be more than zero.');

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
    return 'Saved.';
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
        [{ value: 'true', label: 'True' }, { value: 'false', label: 'False' }],
        question.correct_answer ?? 'true',
      );
      return {
        node: field('Correct answer', select),
        read: () => ({ correctAnswer: select.value, options: null }),
      };
    }
    default: {
      const accepted = textArea('accepted', question.correct_answer, 3);
      return {
        node: field(
          'Accepted answers',
          accepted,
          'One per line. Matching ignores capitals, extra spaces and final punctuation.',
        ),
        read: () => {
          const lines = accepted.value.split('\n').map((s) => s.trim()).filter(Boolean);
          if (!lines.length) throw invalid('Add at least one accepted answer.');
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
    const radio = el('input', { attrs: { type: 'radio', name: group, 'aria-label': 'Correct option' } });
    radio.checked = Boolean(option.is_correct);
    const label = textInput('option', option.label, { maxlength: 300, placeholder: 'Option text' });
    const remove = iconButton('×', 'Remove option');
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

  const more = smallButton('Add option', 'quiet');
  more.addEventListener('click', () => addRow());

  return {
    node: el('div', {
      className: 'field',
      children: [
        el('p', { className: 'field__label', text: 'Options — select the correct one' }),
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
      if (options.length < 2) throw invalid('Give at least two options.');
      if (options.filter((option) => option.is_correct).length !== 1) {
        throw invalid('Select the one correct option.');
      }
      return { correctAnswer: null, options };
    },
  };
}

function matchingEditor(question) {
  const rows = el('div', { className: 'stack stack--tight' });

  const addRow = (option = {}) => {
    const left = textInput('left', option.label, { maxlength: 200, placeholder: 'Item', 'aria-label': 'Item' });
    const right = textInput('right', option.match_target, { maxlength: 200, placeholder: 'Matches', 'aria-label': 'Match' });
    const remove = iconButton('×', 'Remove pair');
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

  const more = smallButton('Add pair', 'quiet');
  more.addEventListener('click', () => addRow());

  return {
    node: el('div', {
      className: 'field',
      children: [
        el('p', { className: 'field__label', text: 'Pairs' }),
        el('p', { className: 'field__hint', text: 'Students see the right-hand side shuffled.' }),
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
        if (!label || !target) throw invalid('Every pair needs both an item and its match.');
        options.push({ id: row.dataset.optionId || null, label, match_target: target, is_correct: false });
      }
      if (options.length < 2) throw invalid('Give at least two pairs.');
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
    list.append(el('p', { className: 'text-muted text-sm', text: 'No submitted attempts yet.' }));
  }

  for (const attempt of attempts) {
    const pct = attempt.max_score > 0 ? Math.round((attempt.score / attempt.max_score) * 100) : 0;
    list.append(
      el('a', {
        className: 'row row--interactive',
        attrs: { href: `exercise.html?attempt=${attempt.id}`, target: '_blank', rel: 'noopener' },
        children: [
          el('div', {
            className: 'row__body',
            children: [
              el('p', { className: 'row__title', text: attempt.profiles?.full_name || attempt.profiles?.email || 'Student' }),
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
    children: [sectionHead('Results'), list],
  });
}
