/* ORBITA — vocabulary, grammar, and speaking and writing task authoring
 *
 * Both live inside the lesson editor: every entry belongs to one lesson and
 * inherits its course's CEFR level, which keeps the content tree the single
 * place an admin looks for anything.
 */

import { supabase } from './supabase.js';
import { BUCKETS, STORAGE_PATH, UPLOAD_LIMITS } from './config.js';
import { el, validateFile } from './utils.js';
import {
  refresh, collapsible, expand, formMessage, sectionHead, field, textInput, textArea,
  selectInput, smallButton, deleteButton, actions, inlineCreate, onSubmit, onAction,
  invalid, orderButtons, normalizedMime, uploadBody, storageName, removeFiles, confirmDelete,
} from './admin-kit.js';

const PARTS_OF_SPEECH = [
  'noun', 'verb', 'adjective', 'adverb', 'pronoun', 'preposition', 'conjunction',
  'determiner', 'interjection', 'phrasal verb', 'idiom', 'phrase',
];

/* --- Vocabulary --------------------------------------------------------- */

export async function loadLessonVocabulary(lessonId, curriculum = false) {
  const { data, error } = await supabase
    .from('vocabulary')
    .select(`id, term, phonetic, audio_path, part_of_speech, definition_en, meaning_vi, example, ${curriculum ? 'example_vi, collocations, ' : ''}sort_order`)
    .eq('lesson_id', lessonId)
    .order('sort_order')
    .order('created_at');
  if (error) throw error;
  return data;
}

export function vocabularySection(lesson, levelId, entries, curriculum = false) {
  const message = formMessage();
  const list = el('div', { className: 'stack stack--tight' });

  if (!entries.length) {
    list.append(el('p', { className: 'text-muted text-sm', text: 'No vocabulary in this lesson yet.' }));
  }
  entries.forEach((entry, index) => list.append(vocabularyCard(entry, index, entries, message, curriculum)));

  const add = inlineCreate('New word or phrase', 'Add word', async (term) => {
    const { data, error } = await supabase
      .from('vocabulary')
      .insert({ lesson_id: lesson.id, level_id: levelId, term, sort_order: entries.length })
      .select('id')
      .single();
    if (error) throw error;
    expand(`vocab:${data.id}`);
    await refresh();
  });

  return el('section', {
    className: 'card stack section',
    children: [
      sectionHead('Vocabulary'),
      el('p', {
        className: 'text-muted text-sm',
        text: 'Words students review as flashcards. Pronunciation audio is optional.',
      }),
      message,
      list,
      add,
    ],
  });
}

function vocabularyCard(entry, index, entries, message, curriculum) {
  const edit = smallButton('Edit');
  const remove = deleteButton();
  const editor = vocabularyEditor(entry, curriculum);
  collapsible(`vocab:${entry.id}`, editor, edit);

  onAction(remove, message, '…', async () => {
    if (!(await confirmDelete(`Delete “${entry.term}”?`, 'The word and its pronunciation audio are removed, along with students’ flashcard progress for it.'))) return;
    const { error } = await supabase.from('vocabulary').delete().eq('id', entry.id);
    if (error) throw error;
    await removeFiles(BUCKETS.media, [entry.audio_path]);
    await refresh();
  });

  const summary = [entry.phonetic, entry.part_of_speech, entry.meaning_vi].filter(Boolean).join(' · ');

  return el('article', {
    className: 'entry',
    children: [
      el('div', {
        className: 'entry__head',
        children: [
          el('div', {
            className: 'row__body',
            children: [
              el('p', { className: 'row__title', text: entry.term }),
              el('p', { className: 'row__sub', text: summary || 'No details yet' }),
            ],
          }),
          ...orderButtons('vocabulary', entries, index, message, 'word'),
        ],
      }),
      actions(edit, remove),
      editor,
    ],
  });
}

function vocabularyEditor(entry, curriculum) {
  const message = formMessage();
  const term = textInput('term', entry.term, { maxlength: 120 });
  const phonetic = textInput('phonetic', entry.phonetic, { maxlength: 120, placeholder: '/ˈɔːrbɪt/' });
  const pos = selectInput(
    'pos',
    [{ value: '', label: 'Not set' }, ...PARTS_OF_SPEECH.map((p) => ({ value: p, label: p }))],
    entry.part_of_speech,
  );
  const definition = textArea('definition', entry.definition_en, 2);
  const meaning = textInput('meaning', entry.meaning_vi, { maxlength: 240, lang: 'vi' });
  const example = textArea('example', entry.example, 2);
  const exampleVi = curriculum ? textArea('example_vi', entry.example_vi, 2) : null;
  if (exampleVi) exampleVi.lang = 'vi';
  const collocations = curriculum ? textArea('collocations', entry.collocations, 3) : null;
  const save = smallButton('Save word', 'primary', { type: 'submit' });

  const form = el('form', {
    className: 'entry__editor stack',
    attrs: { novalidate: true },
    children: [
      message,
      field('Word or phrase', term),
      field('Phonetic transcription', phonetic),
      field('Part of speech', pos),
      field('English definition', definition),
      field('Vietnamese meaning', meaning),
      field('Example sentence', example),
      exampleVi ? field('Example in Vietnamese', exampleVi, 'The translation of the example sentence.') : null,
      collocations ? field('Collocations', collocations, 'One per line, e.g. “make a decision”.') : null,
      actions(save),
      pronunciationControl(entry),
    ],
  });

  onSubmit(form, save, message, 'Saving…', async () => {
    if (!term.value.trim()) throw invalid('A word or phrase is required.');
    const { error } = await supabase
      .from('vocabulary')
      .update({
        term: term.value.trim(),
        phonetic: phonetic.value.trim() || null,
        part_of_speech: pos.value || null,
        definition_en: definition.value.trim() || null,
        meaning_vi: meaning.value.trim() || null,
        example: example.value.trim() || null,
        ...(curriculum ? { example_vi: exampleVi.value.trim() || null, collocations: collocations.value.trim() || null } : {}),
      })
      .eq('id', entry.id);
    if (error) throw error;
    await refresh();
    return 'Saved.';
  });
  return form;
}

function pronunciationControl(entry) {
  const message = formMessage();
  const file = el('input', {
    className: 'file-input',
    attrs: {
      type: 'file',
      'aria-label': 'Pronunciation audio',
      accept: [...UPLOAD_LIMITS.audio.mime, '.mp3', '.m4a', '.wav'].join(','),
    },
  });
  const upload = smallButton(entry.audio_path ? 'Replace audio' : 'Upload audio', 'secondary');
  const play = smallButton('Play', 'quiet', { hidden: !entry.audio_path });
  const remove = deleteButton('Remove audio');
  remove.hidden = !entry.audio_path;

  onAction(play, message, '…', async () => {
    const { data, error } = await supabase.storage.from(BUCKETS.media).createSignedUrl(entry.audio_path, 300);
    if (error) throw error;
    await new Audio(data.signedUrl).play();
  });

  onAction(upload, message, 'Uploading…', async () => {
    const chosen = file.files[0];
    if (!chosen) throw invalid('Choose an audio file first.');
    const mime = normalizedMime(chosen);
    const problem = validateFile({ type: mime, size: chosen.size }, UPLOAD_LIMITS.audio);
    if (problem) throw invalid(problem);

    const path = STORAGE_PATH.vocabAudio(entry.id, storageName(chosen.name));
    const { error: uploadError } = await supabase.storage
      .from(BUCKETS.media)
      .upload(path, uploadBody(chosen, mime), { contentType: mime, upsert: false });
    if (uploadError) throw uploadError;

    const { error } = await supabase.from('vocabulary').update({ audio_path: path }).eq('id', entry.id);
    if (error) {
      await removeFiles(BUCKETS.media, [path]);
      throw error;
    }
    await removeFiles(BUCKETS.media, [entry.audio_path]);
    await refresh();
  });

  onAction(remove, message, '…', async () => {
    const { error } = await supabase.from('vocabulary').update({ audio_path: null }).eq('id', entry.id);
    if (error) throw error;
    await removeFiles(BUCKETS.media, [entry.audio_path]);
    await refresh();
  });

  return el('div', {
    className: 'upload-box stack stack--tight',
    children: [
      el('p', { className: 'field__label', text: 'Pronunciation' }),
      message,
      file,
      actions(upload, play, remove),
    ],
  });
}

/* --- Grammar ------------------------------------------------------------ */

export async function loadLessonGrammar(lessonId) {
  const { data, error } = await supabase
    .from('grammar_topics')
    .select('id, title, explanation, rules, examples, sort_order')
    .eq('lesson_id', lessonId)
    .order('sort_order')
    .order('created_at');
  if (error) throw error;
  return data;
}

export function grammarSection(lesson, levelId, topics) {
  const message = formMessage();
  const list = el('div', { className: 'stack stack--tight' });

  if (!topics.length) {
    list.append(el('p', { className: 'text-muted text-sm', text: 'No grammar topics in this lesson yet.' }));
  }
  topics.forEach((topic, index) => list.append(grammarCard(topic, index, topics, message)));

  const add = inlineCreate('New grammar topic', 'Add topic', async (title) => {
    const { data, error } = await supabase
      .from('grammar_topics')
      .insert({ lesson_id: lesson.id, level_id: levelId, title, sort_order: topics.length })
      .select('id')
      .single();
    if (error) throw error;
    expand(`grammar:${data.id}`);
    await refresh();
  });

  return el('section', {
    className: 'card stack section',
    children: [sectionHead('Grammar'), message, list, add],
  });
}

function grammarCard(topic, index, topics, message) {
  const edit = smallButton('Edit');
  const remove = deleteButton();
  const editor = grammarEditor(topic);
  collapsible(`grammar:${topic.id}`, editor, edit);

  onAction(remove, message, '…', async () => {
    if (!(await confirmDelete(`Delete “${topic.title}”?`, 'This grammar topic is removed from the lesson.'))) return;
    const { error } = await supabase.from('grammar_topics').delete().eq('id', topic.id);
    if (error) throw error;
    await refresh();
  });

  const snippet = (topic.explanation ?? '').split('\n')[0].slice(0, 120);

  return el('article', {
    className: 'entry',
    children: [
      el('div', {
        className: 'entry__head',
        children: [
          el('div', {
            className: 'row__body',
            children: [
              el('p', { className: 'row__title', text: topic.title }),
              el('p', { className: 'row__sub', text: snippet || 'No explanation yet' }),
            ],
          }),
          ...orderButtons('grammar_topics', topics, index, message, 'topic'),
        ],
      }),
      actions(edit, remove),
      editor,
    ],
  });
}

function grammarEditor(topic) {
  const message = formMessage();
  const title = textInput('title', topic.title, { maxlength: 160 });
  const explanation = textArea('explanation', topic.explanation, 6);
  const rules = textArea('rules', topic.rules, 4);
  const examples = textArea('examples', topic.examples, 4);
  const save = smallButton('Save topic', 'primary', { type: 'submit' });

  const form = el('form', {
    className: 'entry__editor stack',
    attrs: { novalidate: true },
    children: [
      message,
      field('Title', title),
      field('Explanation', explanation, 'Plain text. Leave a blank line between paragraphs.'),
      field('Rules', rules, 'One rule per line. Shown as a list.'),
      field('Examples', examples, 'One example per line.'),
      actions(save),
    ],
  });

  onSubmit(form, save, message, 'Saving…', async () => {
    if (!title.value.trim()) throw invalid('A grammar topic needs a title.');
    const { error } = await supabase
      .from('grammar_topics')
      .update({
        title: title.value.trim(),
        explanation: explanation.value.trim() || null,
        rules: rules.value.trim() || null,
        examples: examples.value.trim() || null,
      })
      .eq('id', topic.id);
    if (error) throw error;
    await refresh();
    return 'Saved.';
  });
  return form;
}

/* --- Speaking and writing tasks ----------------------------------------------
 * Prompts with a model answer (practice_tasks, migration 004). Students
 * practise and rate themselves; their recordings and writing never reach
 * the server, so there is nothing here to review.
 */

const TASK_KINDS = [
  { value: 'repeat', label: 'Listen and repeat', hint: 'Upload the model audio; the prompt is the line to repeat.' },
  { value: 'speaking', label: 'Speaking prompt', hint: 'A question or situation to answer aloud.' },
  { value: 'writing', label: 'Writing task', hint: 'A sentence, an email or a longer assignment.' },
];
const kindLabel = (value) => TASK_KINDS.find((k) => k.value === value)?.label ?? value;

export async function loadLessonTasks(lessonId) {
  const { data, error } = await supabase
    .from('practice_tasks')
    .select('id, kind, prompt, model_answer, audio_path, sort_order')
    .eq('lesson_id', lessonId)
    .order('sort_order')
    .order('created_at');
  if (error) throw error;
  return data;
}

export function tasksSection(lesson, tasks) {
  const message = formMessage();
  const list = el('div', { className: 'stack stack--tight' });
  if (!tasks.length) {
    list.append(el('p', { className: 'text-muted text-sm', text: 'No speaking or writing tasks in this lesson yet.' }));
  }
  tasks.forEach((task, index) => list.append(taskCard(lesson, task, index, tasks, message)));

  const kind = selectInput('new-task-kind', TASK_KINDS.map((k) => ({ value: k.value, label: k.label })), 'speaking');
  kind.setAttribute('aria-label', 'Task type');
  const add = inlineCreate('Prompt, e.g. “Describe your family.”', 'Add task', async (prompt) => {
    const { data, error } = await supabase
      .from('practice_tasks')
      .insert({ lesson_id: lesson.id, kind: kind.value, prompt, sort_order: tasks.length })
      .select('id')
      .single();
    if (error) throw error;
    expand(`task:${data.id}`);
    await refresh();
  });

  return el('section', {
    className: 'card stack section',
    children: [
      sectionHead('Speaking and writing'),
      el('p', {
        className: 'text-muted text-sm',
        text: 'Students answer, compare with your model answer and assess themselves. Their recordings and writing stay on their device.',
      }),
      message,
      list,
      field('New task type', kind),
      add,
    ],
  });
}

function taskCard(lesson, task, index, tasks, message) {
  const edit = smallButton('Edit');
  const remove = deleteButton();
  const editor = taskEditor(lesson, task);
  collapsible(`task:${task.id}`, editor, edit);

  onAction(remove, message, '…', async () => {
    if (!(await confirmDelete('Delete this task?', 'The prompt, model answer and any model audio are removed.'))) return;
    const { error } = await supabase.from('practice_tasks').delete().eq('id', task.id);
    if (error) throw error;
    await removeFiles(BUCKETS.media, [task.audio_path]);
    await refresh();
  });

  return el('article', {
    className: 'entry',
    children: [
      el('div', {
        className: 'entry__head',
        children: [
          el('div', {
            className: 'row__body',
            children: [
              el('p', { className: 'row__title', text: kindLabel(task.kind) }),
              el('p', { className: 'entry__prompt', text: task.prompt }),
            ],
          }),
          ...orderButtons('practice_tasks', tasks, index, message, 'task'),
        ],
      }),
      actions(edit, remove),
      editor,
    ],
  });
}

function taskEditor(lesson, task) {
  const message = formMessage();
  const kind = selectInput('kind', TASK_KINDS.map((k) => ({ value: k.value, label: k.label })), task.kind);
  const prompt = textArea('prompt', task.prompt, 3);
  const model = textArea('model', task.model_answer, 4);
  const save = smallButton('Save task', 'primary', { type: 'submit' });
  const hint = () => TASK_KINDS.find((k) => k.value === kind.value)?.hint ?? '';
  const kindField = field('Type', kind, hint());
  kind.addEventListener('change', () => {
    const help = kindField.querySelector('.field__hint');
    if (help) help.textContent = hint();
  });

  const form = el('form', {
    className: 'entry__editor stack',
    attrs: { novalidate: true },
    children: [
      message,
      kindField,
      field('Prompt', prompt, 'Plain text. Leave a blank line between paragraphs.'),
      field('Model answer', model, 'Shown after the student has tried. For listen-and-repeat, the text of the audio.'),
      actions(save),
      taskAudioControl(lesson, task),
    ],
  });

  onSubmit(form, save, message, 'Saving…', async () => {
    if (!prompt.value.trim()) throw invalid('A task needs a prompt.');
    const { error } = await supabase
      .from('practice_tasks')
      .update({ kind: kind.value, prompt: prompt.value.trim(), model_answer: model.value.trim() || null })
      .eq('id', task.id);
    if (error) throw error;
    await refresh();
    return 'Saved.';
  });
  return form;
}

function taskAudioControl(lesson, task) {
  const message = formMessage();
  const file = el('input', {
    className: 'file-input',
    attrs: { type: 'file', 'aria-label': 'Model audio', accept: [...UPLOAD_LIMITS.audio.mime, '.mp3', '.m4a', '.wav'].join(',') },
  });
  const upload = smallButton(task.audio_path ? 'Replace audio' : 'Upload audio', 'secondary');
  const play = smallButton('Play', 'quiet', { hidden: !task.audio_path });
  const remove = deleteButton('Remove audio');
  remove.hidden = !task.audio_path;

  onAction(play, message, '…', async () => {
    const { data, error } = await supabase.storage.from(BUCKETS.media).createSignedUrl(task.audio_path, 300);
    if (error) throw error;
    await new Audio(data.signedUrl).play();
  });

  onAction(upload, message, 'Uploading…', async () => {
    const chosen = file.files[0];
    if (!chosen) throw invalid('Choose an audio file first.');
    const mime = normalizedMime(chosen);
    const problem = validateFile({ type: mime, size: chosen.size }, UPLOAD_LIMITS.audio);
    if (problem) throw invalid(problem);

    const path = STORAGE_PATH.taskAudio(lesson.id, storageName(chosen.name));
    const { error: uploadError } = await supabase.storage
      .from(BUCKETS.media)
      .upload(path, uploadBody(chosen, mime), { contentType: mime, upsert: false });
    if (uploadError) throw uploadError;

    const { error } = await supabase.from('practice_tasks').update({ audio_path: path }).eq('id', task.id);
    if (error) {
      await removeFiles(BUCKETS.media, [path]);
      throw error;
    }
    await removeFiles(BUCKETS.media, [task.audio_path]);
    await refresh();
  });

  onAction(remove, message, '…', async () => {
    const { error } = await supabase.from('practice_tasks').update({ audio_path: null }).eq('id', task.id);
    if (error) throw error;
    await removeFiles(BUCKETS.media, [task.audio_path]);
    await refresh();
  });

  return el('div', {
    className: 'upload-box stack stack--tight',
    children: [
      el('p', { className: 'field__label', text: 'Model audio (optional)' }),
      message,
      file,
      actions(upload, play, remove),
    ],
  });
}
