/* ORBITA — bulk import panel for the admin editors
 *
 * Paste a table or choose a CSV file, check the preview, import. Nothing is
 * written until the admin confirms, and every row that cannot be used is
 * listed by line number first. Parsing and validation live in js/csv.js;
 * this file is the screen and the two database writes.
 */

import { supabase } from './supabase.js';
import { el, clear, setMessage } from './utils.js';
import {
  refresh, collapsible, expand, formMessage, field, textArea, smallButton, actions, onAction, invalid,
} from './admin-kit.js';
import { readVocabulary, readQuestions, VOCABULARY_SAMPLE, QUESTIONS_SAMPLE } from './csv.js';

const SHOWN_PROBLEMS = 12;

/* What the last import did, shown when the view comes back after refresh(). */
const outcomes = new Map();

function downloadSample(name, text) {
  /* The byte-order mark makes Excel open the file as UTF-8. */
  const url = URL.createObjectURL(new Blob(['\uFEFF', text], { type: 'text/csv;charset=utf-8' }));
  const link = el('a', { attrs: { href: url, download: name } });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function problemList(heading, problems) {
  if (!problems.length) return null;
  const shown = problems.slice(0, SHOWN_PROBLEMS);
  return el('div', {
    className: 'stack stack--tight',
    children: [
      el('p', { className: 'text-sm', text: heading }),
      el('ul', {
        className: 'text-sm text-muted',
        children: [
          ...shown.map((p) => el('li', { text: `Dòng ${p.line}: ${p.message}` })),
          problems.length > shown.length ? el('li', { text: `… và ${problems.length - shown.length} dòng khác` }) : null,
        ],
      }),
    ],
  });
}

/* `read(text)` → { error?, errors, skipped?, count, preview[] }
 * `commit()` writes what the last successful read produced. */
function importPanel({ key, label, lead, columns, sampleName, sample, noun, read, commit }) {
  const toggle = smallButton(label, 'secondary');
  const message = formMessage();
  const file = el('input', { className: 'file-input', attrs: { type: 'file', accept: '.csv,.tsv,.txt,text/csv,text/plain', 'aria-label': 'Tệp CSV' } });
  const paste = textArea('paste', '', 6);
  paste.setAttribute('aria-label', 'Nội dung dán vào');
  paste.setAttribute('spellcheck', 'false');
  const previewButton = smallButton('Xem trước', 'primary');
  const sampleButton = smallButton('Tải tệp mẫu', 'quiet');
  const preview = el('div', { className: 'stack stack--tight' });
  const confirm = smallButton('Nhập', 'primary', { hidden: true });
  let ready = null;

  const reset = () => { ready = null; confirm.hidden = true; clear(preview); setMessage(message, ''); };
  file.addEventListener('change', reset);
  paste.addEventListener('input', reset);
  sampleButton.addEventListener('click', () => downloadSample(sampleName, sample));

  onAction(previewButton, message, 'Đang đọc…', async () => {
    reset();
    let text = paste.value;
    if (file.files[0]) {
      text = await file.files[0].text();
      if (text.includes('\uFFFD')) throw invalid('Tệp không phải mã hóa UTF-8. Trong Excel hãy lưu dưới dạng “CSV UTF-8”.');
    }
    const result = read(text);
    if (result.error) throw invalid(result.error);

    preview.append(
      el('p', { className: 'row__title', text: result.count ? `${result.count} ${noun} sẵn sàng để nhập` : `Không có ${noun} nào nhập được` }),
      result.preview.length
        ? el('p', { className: 'text-sm text-muted', text: `${result.preview.slice(0, 5).join(' · ')}${result.count > 5 ? ' …' : ''}` })
        : null,
      problemList(`${result.errors.length} dòng có lỗi và sẽ bị bỏ qua:`, result.errors),
      problemList(`${result.skipped?.length ?? 0} dòng bỏ qua vì đã có:`, result.skipped ?? []),
    );
    if (result.count) {
      ready = result;
      confirm.textContent = `Nhập ${result.count} ${noun}`;
      confirm.hidden = false;
    }
  });

  onAction(confirm, message, 'Đang nhập…', async () => {
    if (!ready) throw invalid('Hãy xem trước trước khi nhập.');
    const count = ready.count;
    await commit(ready);
    outcomes.set(key, `Đã nhập ${count} ${noun}.`);
    expand(key);
    await refresh();
  });

  const editor = el('div', {
    className: 'entry__editor stack',
    children: [
      el('p', { className: 'text-muted text-sm', text: lead }),
      el('p', { className: 'text-sm', children: [el('strong', { text: 'Cột: ' }), columns] }),
      field('Chọn tệp CSV', file, 'Lưu từ Excel hoặc Google Trang tính dưới dạng CSV UTF-8.'),
      field('Hoặc dán nội dung', paste, 'Dòng đầu là tên cột. Dán thẳng từ bảng tính cũng được.'),
      actions(previewButton, sampleButton),
      message,
      preview,
      actions(confirm),
    ],
  });
  collapsible(key, editor, toggle);

  const note = outcomes.get(key);
  if (note) {
    outcomes.delete(key);
    setMessage(message, note, 'success');
  }
  return el('div', { className: 'stack stack--tight', children: [actions(toggle), editor] });
}

/* --- Vocabulary into a lesson -------------------------------------------------- */

export function vocabularyImport(lesson, levelId, entries, curriculum) {
  let current = null;
  return importPanel({
    key: `import:vocab:${lesson.id}`,
    label: 'Nhập từ vựng từ CSV',
    lead: 'Thêm nhiều từ cùng lúc. Từ đã có trong bài học sẽ được bỏ qua, nên nhập lại cùng một tệp không tạo bản trùng.',
    columns: curriculum
      ? 'term (bắt buộc), phonetic, part_of_speech, definition_en, meaning_vi, example, example_vi, collocations (cách nhau bằng |)'
      : 'term (bắt buộc), phonetic, part_of_speech, definition_en, meaning_vi, example',
    sampleName: 'tu-vung-mau.csv',
    sample: VOCABULARY_SAMPLE,
    noun: 'từ',
    read: (text) => {
      const result = readVocabulary(text, { existing: entries.map((e) => e.term), curriculum });
      if (result.error) return result;
      current = result.entries;
      return { count: current.length, preview: current.map((e) => e.term), errors: result.errors, skipped: result.skipped };
    },
    commit: async () => {
      const rows = current.map((entry, index) => ({
        ...entry, lesson_id: lesson.id, level_id: levelId, sort_order: entries.length + index,
      }));
      const { error } = await supabase.from('vocabulary').insert(rows);
      if (error) throw error;
    },
  });
}

/* --- Questions into an exercise --------------------------------------------------- */

export function questionsImport(exercise, questions) {
  let current = null;
  return importPanel({
    key: `import:questions:${exercise.id}`,
    label: 'Nhập câu hỏi từ CSV',
    lead: 'Thêm nhiều câu hỏi cùng lúc, mọi loại. Mỗi câu được kiểm tra đủ đáp án trước khi nhập.',
    columns: 'type, prompt (bắt buộc), answer, options, explanation, points. Các giá trị trong answer và options cách nhau bằng |; nối cặp viết dạng trái=phải.',
    sampleName: 'cau-hoi-mau.csv',
    sample: QUESTIONS_SAMPLE,
    noun: 'câu hỏi',
    read: (text) => {
      const result = readQuestions(text);
      if (result.error) return result;
      current = result.questions;
      return { count: current.length, preview: current.map((q) => q.prompt), errors: result.errors };
    },
    commit: async () => {
      const rows = current.map((q, index) => ({
        exercise_id: exercise.id,
        type: q.type,
        prompt: q.prompt,
        explanation: q.explanation,
        points: q.points,
        correct_answer: q.correct_answer,
        sort_order: questions.length + index,
      }));
      const { data, error } = await supabase.from('questions').insert(rows).select('id, sort_order');
      if (error) throw error;

      const idAt = new Map(data.map((row) => [row.sort_order, row.id]));
      const options = current.flatMap((q, index) => q.options.map((option, order) => ({
        question_id: idAt.get(questions.length + index),
        label: option.label,
        match_target: option.match_target,
        is_correct: option.is_correct,
        sort_order: order,
      })));
      if (!options.length) return;

      const { error: optionError } = await supabase.from('question_options').insert(options);
      if (optionError) {
        /* Do not leave questions that cannot be graded. */
        await supabase.from('questions').delete().in('id', data.map((row) => row.id));
        throw optionError;
      }
    },
  });
}
