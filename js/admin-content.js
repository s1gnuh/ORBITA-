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

/* The stored value stays English (flashcards show it as written); the
 * select adds the Vietnamese term for the admin. */
const PARTS_OF_SPEECH = [
  ['noun', 'danh từ'], ['verb', 'động từ'], ['adjective', 'tính từ'], ['adverb', 'trạng từ'],
  ['pronoun', 'đại từ'], ['preposition', 'giới từ'], ['conjunction', 'liên từ'],
  ['determiner', 'từ hạn định'], ['interjection', 'thán từ'], ['phrasal verb', 'cụm động từ'],
  ['idiom', 'thành ngữ'], ['phrase', 'cụm từ'],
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
    list.append(el('p', { className: 'text-muted text-sm', text: 'Bài học này chưa có từ vựng.' }));
  }
  entries.forEach((entry, index) => list.append(vocabularyCard(entry, index, entries, message, curriculum)));

  const add = inlineCreate('Từ hoặc cụm từ mới', 'Thêm từ', async (term) => {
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
      sectionHead('Từ vựng'),
      el('p', {
        className: 'text-muted text-sm',
        text: 'Các từ học viên ôn bằng thẻ ghi nhớ. Âm thanh phát âm là tùy chọn.',
      }),
      message,
      list,
      add,
    ],
  });
}

function vocabularyCard(entry, index, entries, message, curriculum) {
  const edit = smallButton('Sửa');
  const remove = deleteButton();
  const editor = vocabularyEditor(entry, curriculum);
  collapsible(`vocab:${entry.id}`, editor, edit);

  onAction(remove, message, '…', async () => {
    if (!(await confirmDelete(`Xóa “${entry.term}”?`, 'Từ và âm thanh phát âm sẽ bị xóa, cùng tiến độ thẻ ghi nhớ của học viên với từ này.'))) return;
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
              el('p', { className: 'row__sub', text: summary || 'Chưa có chi tiết' }),
            ],
          }),
          ...orderButtons('vocabulary', entries, index, message, 'từ'),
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
    [{ value: '', label: 'Chưa đặt' }, ...PARTS_OF_SPEECH.map(([value, vi]) => ({ value, label: `${value} (${vi})` }))],
    entry.part_of_speech,
  );
  const definition = textArea('definition', entry.definition_en, 2);
  const meaning = textInput('meaning', entry.meaning_vi, { maxlength: 240, lang: 'vi' });
  const example = textArea('example', entry.example, 2);
  const exampleVi = curriculum ? textArea('example_vi', entry.example_vi, 2) : null;
  if (exampleVi) exampleVi.lang = 'vi';
  const collocations = curriculum ? textArea('collocations', entry.collocations, 3) : null;
  const save = smallButton('Lưu từ', 'primary', { type: 'submit' });

  const form = el('form', {
    className: 'entry__editor stack',
    attrs: { novalidate: true },
    children: [
      message,
      field('Từ hoặc cụm từ', term),
      field('Phiên âm', phonetic),
      field('Từ loại', pos),
      field('Định nghĩa tiếng Anh', definition),
      field('Nghĩa tiếng Việt', meaning),
      field('Câu ví dụ', example),
      exampleVi ? field('Ví dụ bằng tiếng Việt', exampleVi, 'Bản dịch của câu ví dụ.') : null,
      collocations ? field('Cụm từ thường đi cùng', collocations, 'Mỗi dòng một cụm, ví dụ “make a decision”.') : null,
      actions(save),
      pronunciationControl(entry),
    ],
  });

  onSubmit(form, save, message, 'Đang lưu…', async () => {
    if (!term.value.trim()) throw invalid('Cần nhập từ hoặc cụm từ.');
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
    return 'Đã lưu.';
  });
  return form;
}

function pronunciationControl(entry) {
  const message = formMessage();
  const file = el('input', {
    className: 'file-input',
    attrs: {
      type: 'file',
      'aria-label': 'Âm thanh phát âm',
      accept: [...UPLOAD_LIMITS.audio.mime, '.mp3', '.m4a', '.wav'].join(','),
    },
  });
  const upload = smallButton(entry.audio_path ? 'Thay âm thanh' : 'Tải âm thanh lên', 'secondary');
  const play = smallButton('Phát', 'quiet', { hidden: !entry.audio_path });
  const remove = deleteButton('Gỡ âm thanh');
  remove.hidden = !entry.audio_path;

  onAction(play, message, '…', async () => {
    const { data, error } = await supabase.storage.from(BUCKETS.media).createSignedUrl(entry.audio_path, 300);
    if (error) throw error;
    await new Audio(data.signedUrl).play();
  });

  onAction(upload, message, 'Đang tải lên…', async () => {
    const chosen = file.files[0];
    if (!chosen) throw invalid('Hãy chọn tệp âm thanh trước.');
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
      el('p', { className: 'field__label', text: 'Phát âm' }),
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
    list.append(el('p', { className: 'text-muted text-sm', text: 'Bài học này chưa có chủ điểm ngữ pháp.' }));
  }
  topics.forEach((topic, index) => list.append(grammarCard(topic, index, topics, message)));

  const add = inlineCreate('Chủ điểm ngữ pháp mới', 'Thêm chủ điểm', async (title) => {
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
    children: [sectionHead('Ngữ pháp'), message, list, add],
  });
}

function grammarCard(topic, index, topics, message) {
  const edit = smallButton('Sửa');
  const remove = deleteButton();
  const editor = grammarEditor(topic);
  collapsible(`grammar:${topic.id}`, editor, edit);

  onAction(remove, message, '…', async () => {
    if (!(await confirmDelete(`Xóa “${topic.title}”?`, 'Chủ điểm ngữ pháp này sẽ bị gỡ khỏi bài học.'))) return;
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
              el('p', { className: 'row__sub', text: snippet || 'Chưa có giải thích' }),
            ],
          }),
          ...orderButtons('grammar_topics', topics, index, message, 'chủ điểm'),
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
  const save = smallButton('Lưu chủ điểm', 'primary', { type: 'submit' });

  const form = el('form', {
    className: 'entry__editor stack',
    attrs: { novalidate: true },
    children: [
      message,
      field('Tiêu đề', title),
      field('Giải thích', explanation, 'Văn bản thuần. Cách nhau một dòng trống giữa các đoạn.'),
      field('Quy tắc', rules, 'Mỗi dòng một quy tắc. Hiển thị dạng danh sách.'),
      field('Ví dụ', examples, 'Mỗi dòng một ví dụ.'),
      actions(save),
    ],
  });

  onSubmit(form, save, message, 'Đang lưu…', async () => {
    if (!title.value.trim()) throw invalid('Chủ điểm ngữ pháp cần có tiêu đề.');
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
    return 'Đã lưu.';
  });
  return form;
}

/* --- Speaking and writing tasks ----------------------------------------------
 * Prompts with a model answer (practice_tasks, migration 004). Students
 * practise and rate themselves; their recordings and writing never reach
 * the server, so there is nothing here to review.
 */

const TASK_KINDS = [
  { value: 'repeat', label: 'Nghe và nhắc lại', hint: 'Tải âm thanh mẫu lên; đề bài là câu cần nhắc lại.' },
  { value: 'speaking', label: 'Đề nói', hint: 'Một câu hỏi hoặc tình huống để trả lời thành tiếng.' },
  { value: 'writing', label: 'Đề viết', hint: 'Một câu, một email hoặc bài viết dài hơn.' },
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
    list.append(el('p', { className: 'text-muted text-sm', text: 'Bài học này chưa có bài tập nói hay viết.' }));
  }
  tasks.forEach((task, index) => list.append(taskCard(lesson, task, index, tasks, message)));

  const kind = selectInput('new-task-kind', TASK_KINDS.map((k) => ({ value: k.value, label: k.label })), 'speaking');
  kind.setAttribute('aria-label', 'Loại bài tập');
  const add = inlineCreate('Đề bài, ví dụ “Describe your family.”', 'Thêm bài tập', async (prompt) => {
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
      sectionHead('Nói và viết'),
      el('p', {
        className: 'text-muted text-sm',
        text: 'Học viên trả lời, so với đáp án mẫu của bạn và tự đánh giá. Bản ghi âm và bài viết của họ chỉ nằm trên thiết bị của họ.',
      }),
      message,
      list,
      field('Loại bài tập mới', kind),
      add,
    ],
  });
}

function taskCard(lesson, task, index, tasks, message) {
  const edit = smallButton('Sửa');
  const remove = deleteButton();
  const editor = taskEditor(lesson, task);
  collapsible(`task:${task.id}`, editor, edit);

  onAction(remove, message, '…', async () => {
    if (!(await confirmDelete('Xóa bài tập này?', 'Đề bài, đáp án mẫu và âm thanh mẫu (nếu có) sẽ bị xóa.'))) return;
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
          ...orderButtons('practice_tasks', tasks, index, message, 'bài tập'),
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
  const save = smallButton('Lưu bài tập', 'primary', { type: 'submit' });
  const hint = () => TASK_KINDS.find((k) => k.value === kind.value)?.hint ?? '';
  const kindField = field('Loại', kind, hint());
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
      field('Đề bài', prompt, 'Văn bản thuần. Cách nhau một dòng trống giữa các đoạn.'),
      field('Đáp án mẫu', model, 'Hiển thị sau khi học viên đã thử. Với bài nghe và nhắc lại, đây là văn bản của âm thanh.'),
      actions(save),
      taskAudioControl(lesson, task),
    ],
  });

  onSubmit(form, save, message, 'Đang lưu…', async () => {
    if (!prompt.value.trim()) throw invalid('Bài tập cần có đề bài.');
    const { error } = await supabase
      .from('practice_tasks')
      .update({ kind: kind.value, prompt: prompt.value.trim(), model_answer: model.value.trim() || null })
      .eq('id', task.id);
    if (error) throw error;
    await refresh();
    return 'Đã lưu.';
  });
  return form;
}

function taskAudioControl(lesson, task) {
  const message = formMessage();
  const file = el('input', {
    className: 'file-input',
    attrs: { type: 'file', 'aria-label': 'Âm thanh mẫu', accept: [...UPLOAD_LIMITS.audio.mime, '.mp3', '.m4a', '.wav'].join(',') },
  });
  const upload = smallButton(task.audio_path ? 'Thay âm thanh' : 'Tải âm thanh lên', 'secondary');
  const play = smallButton('Phát', 'quiet', { hidden: !task.audio_path });
  const remove = deleteButton('Gỡ âm thanh');
  remove.hidden = !task.audio_path;

  onAction(play, message, '…', async () => {
    const { data, error } = await supabase.storage.from(BUCKETS.media).createSignedUrl(task.audio_path, 300);
    if (error) throw error;
    await new Audio(data.signedUrl).play();
  });

  onAction(upload, message, 'Đang tải lên…', async () => {
    const chosen = file.files[0];
    if (!chosen) throw invalid('Hãy chọn tệp âm thanh trước.');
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
      el('p', { className: 'field__label', text: 'Âm thanh mẫu (tùy chọn)' }),
      message,
      file,
      actions(upload, play, remove),
    ],
  });
}
