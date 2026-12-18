/* ORBITA — CSV import: parsing and validation, no DOM, no network
 *
 * An admin pastes or uploads a table, one row per word or question. This file
 * turns the text into rows the database accepts and names, line by line,
 * every row it cannot use. The screen that shows the result and writes it is
 * js/admin-import.js; keeping this part pure lets tests run it without a
 * browser.
 *
 * Headers may be English or Vietnamese, with or without accents, in any order.
 */

/* Stored value stays English (flashcards show it as written); the second
 * entry is the Vietnamese term the admin sees and may type in a CSV. */
export const PARTS_OF_SPEECH = [
  ['noun', 'danh từ'], ['verb', 'động từ'], ['adjective', 'tính từ'], ['adverb', 'trạng từ'],
  ['pronoun', 'đại từ'], ['preposition', 'giới từ'], ['conjunction', 'liên từ'],
  ['determiner', 'từ hạn định'], ['interjection', 'thán từ'], ['phrasal verb', 'cụm động từ'],
  ['idiom', 'thành ngữ'], ['phrase', 'cụm từ'],
];

const LIST_SEPARATOR = '|';
const MAX_ROWS = 500;

/* "Ví dụ" → "vidu", "Part of speech" → "partofspeech". */
const key = (text) => String(text ?? '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd')
  .toLowerCase().replace(/[^a-z0-9]+/g, '');

/* --- Reading the text ------------------------------------------------------ */

/* The delimiter Excel, Google Sheets and hand-written files use: comma,
 * semicolon (Vietnamese and European locales) or tab (a paste from a sheet).
 * Chosen by what the first line contains outside quotes. */
function detectDelimiter(text) {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  for (const ch of firstLine) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch in counts) counts[ch] += 1;
  }
  const [best, count] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return count ? best : ',';
}

/* Rows of cells. Quoted cells may hold delimiters, line breaks and "" for a
 * quote. Blank lines are skipped. */
export function parseCsv(input) {
  const text = String(input ?? '').replace(/^﻿/, '');
  const delimiter = detectDelimiter(text);
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  const endCell = () => { row.push(cell); cell = ''; };
  const endRow = () => {
    endCell();
    if (row.some((c) => c.trim() !== '')) rows.push({ line: rowLine, cells: row });
    row = [];
  };

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
      } else {
        if (ch === '\n') line += 1;
        cell += ch;
      }
    } else if (ch === '"' && cell === '') {
      quoted = true;
    } else if (ch === delimiter) {
      endCell();
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      endRow();
      line += 1;
      rowLine = line;
    } else {
      cell += ch;
    }
  }
  endRow();
  return rows;
}

/* The header row decides which cell is which field. `columns` maps a field
 * name to the header spellings that mean it. */
function readTable(input, columns) {
  const rows = parseCsv(input);
  if (!rows.length) return { error: 'Chưa có dữ liệu để nhập.' };

  const lookup = new Map();
  for (const [field, names] of Object.entries(columns)) for (const name of names) lookup.set(key(name), field);

  const header = rows[0].cells.map((cell) => lookup.get(key(cell)) ?? null);
  const known = header.filter(Boolean);
  if (!known.length) return { error: 'Dòng đầu tiên phải là tên các cột. Hãy tải tệp mẫu để xem cách đặt tên.' };
  const duplicate = known.find((name, index) => known.indexOf(name) !== index);
  if (duplicate) return { error: `Cột “${duplicate}” xuất hiện hai lần.` };

  const body = rows.slice(1);
  if (!body.length) return { error: 'Chỉ có dòng tên cột, chưa có dòng dữ liệu nào.' };
  if (body.length > MAX_ROWS) return { error: `Mỗi lần nhập tối đa ${MAX_ROWS} dòng. Hãy chia tệp ra.` };

  return {
    header,
    rows: body.map(({ line, cells }) => ({
      line,
      values: Object.fromEntries(header.map((field, index) => [field, (cells[index] ?? '').trim()]).filter(([field]) => field)),
    })),
  };
}

/* --- Vocabulary ------------------------------------------------------------- */

const VOCABULARY_COLUMNS = {
  term: ['term', 'word', 'từ', 'từ vựng', 'từ hoặc cụm từ'],
  phonetic: ['phonetic', 'ipa', 'phiên âm'],
  part_of_speech: ['part of speech', 'pos', 'từ loại'],
  definition_en: ['definition', 'definition en', 'định nghĩa', 'định nghĩa tiếng Anh'],
  meaning_vi: ['meaning', 'meaning vi', 'nghĩa', 'nghĩa tiếng Việt'],
  example: ['example', 'example sentence', 'ví dụ', 'câu ví dụ'],
  example_vi: ['example vi', 'ví dụ tiếng Việt', 'ví dụ bằng tiếng Việt', 'dịch ví dụ'],
  collocations: ['collocations', 'cụm từ thường đi cùng', 'cụm từ đi cùng'],
};

export const VOCABULARY_SAMPLE = [
  'term,phonetic,part_of_speech,definition_en,meaning_vi,example,example_vi,collocations',
  'commute,/kəˈmjuːt/,verb,to travel regularly to work,đi lại hằng ngày,I commute by bus.,Tôi đi làm bằng xe buýt.,daily commute|long commute',
  'schedule,/ˈskedʒuːl/,noun,a plan of things to do and when,lịch trình,My schedule is full today.,Hôm nay lịch của tôi kín.,"busy schedule|tight schedule"',
].join('\n');

function partOfSpeech(raw) {
  if (!raw) return { value: null };
  const wanted = key(raw);
  const match = PARTS_OF_SPEECH.find(([en, vi]) => key(en) === wanted || key(vi) === wanted);
  return match ? { value: match[0] } : { problem: `từ loại “${raw}” không có trong danh sách` };
}

/* → { entries, errors, skipped, error }. `existing` are the lesson's terms,
 * so a re-imported file does not double every word. */
export function readVocabulary(input, { existing = [], curriculum = false } = {}) {
  const table = readTable(input, VOCABULARY_COLUMNS);
  if (table.error) return { error: table.error, entries: [], errors: [], skipped: [] };
  if (!table.header.includes('term')) return { error: 'Thiếu cột “term” (từ hoặc cụm từ).', entries: [], errors: [], skipped: [] };

  const seen = new Set(existing.map(key));
  const entries = [];
  const errors = [];
  const skipped = [];

  for (const { line, values } of table.rows) {
    const term = values.term ?? '';
    if (!term) { errors.push({ line, message: 'thiếu từ hoặc cụm từ' }); continue; }
    if (term.length > 120) { errors.push({ line, message: `“${term.slice(0, 20)}…” dài quá 120 ký tự` }); continue; }
    if (seen.has(key(term))) { skipped.push({ line, message: `“${term}” đã có trong bài học (hoặc lặp trong tệp)` }); continue; }
    const pos = partOfSpeech(values.part_of_speech);
    if (pos.problem) { errors.push({ line, message: pos.problem }); continue; }

    seen.add(key(term));
    entries.push({
      term,
      phonetic: values.phonetic || null,
      part_of_speech: pos.value,
      definition_en: values.definition_en || null,
      meaning_vi: values.meaning_vi || null,
      example: values.example || null,
      ...(curriculum ? {
        example_vi: values.example_vi || null,
        collocations: values.collocations
          ? values.collocations.split(LIST_SEPARATOR).map((s) => s.trim()).filter(Boolean).join('\n') || null
          : null,
      } : {}),
    });
  }
  return { entries, errors, skipped };
}

/* --- Questions -------------------------------------------------------------- */

const QUESTION_COLUMNS = {
  type: ['type', 'loại', 'loại câu hỏi'],
  prompt: ['prompt', 'question', 'câu hỏi', 'nội dung'],
  answer: ['answer', 'answers', 'đáp án', 'đáp án đúng'],
  options: ['options', 'choices', 'lựa chọn', 'các lựa chọn'],
  explanation: ['explanation', 'giải thích'],
  points: ['points', 'điểm'],
};

const TYPE_NAMES = {
  multiple_choice: ['multiple_choice', 'mc', 'trắc nghiệm'],
  true_false: ['true_false', 'tf', 'đúng sai', 'đúng / sai'],
  fill_blank: ['fill_blank', 'fill', 'điền vào chỗ trống', 'điền từ'],
  matching: ['matching', 'nối cặp', 'nối'],
  short_answer: ['short_answer', 'short', 'trả lời ngắn'],
};

export const QUESTIONS_SAMPLE = [
  'type,prompt,answer,options,explanation,points',
  'multiple_choice,"Which word means ""travel to work""?",commute,commute|cook|sleep,Commute means to travel regularly.,1',
  'true_false,A commute is a holiday.,false,,A commute is a regular trip to work.,1',
  'fill_blank,I ___ to work by bus.,go|walk,,,1',
  'short_answer,What is the opposite of early?,late,,,1',
  'matching,Match each word with its meaning.,,"cat=con mèo|dog=con chó|bird=con chim",,2',
].join('\n');

const TRUE_WORDS = new Set(['true', 't', 'dung', 'yes', 'y', '1']);
const FALSE_WORDS = new Set(['false', 'f', 'sai', 'no', 'n', '0']);

function questionType(raw) {
  const wanted = key(raw);
  return Object.entries(TYPE_NAMES).find(([, names]) => names.some((name) => key(name) === wanted))?.[0] ?? null;
}

const list = (raw) => String(raw ?? '').split(LIST_SEPARATOR).map((s) => s.trim()).filter(Boolean);

/* One row → { question } or { problem }. The shape matches what the question
 * editor stores (js/admin-exercises.js). */
function buildQuestion(values) {
  const type = questionType(values.type);
  if (!type) return { problem: `loại câu hỏi “${values.type ?? ''}” không hợp lệ` };
  const prompt = values.prompt ?? '';
  if (!prompt) return { problem: 'thiếu nội dung câu hỏi' };

  let points = 1;
  if (values.points) {
    points = Number(values.points.replace(',', '.'));
    if (!Number.isFinite(points) || points <= 0 || points > 1000) return { problem: `điểm “${values.points}” không hợp lệ` };
  }
  const question = {
    type, prompt, points, explanation: values.explanation || null, correct_answer: null, options: [],
  };

  if (type === 'multiple_choice') {
    const labels = list(values.options);
    if (labels.length < 2) return { problem: 'trắc nghiệm cần ít nhất hai lựa chọn (cách nhau bằng |)' };
    if (new Set(labels.map(key)).size !== labels.length) return { problem: 'các lựa chọn bị trùng nhau' };
    if (labels.some((l) => l.length > 300)) return { problem: 'lựa chọn dài quá 300 ký tự' };
    const answer = values.answer ?? '';
    let correct = labels.findIndex((l) => key(l) === key(answer));
    if (correct < 0 && /^\d+$/.test(answer)) correct = Number(answer) - 1;
    if (!answer || correct < 0 || correct >= labels.length) return { problem: 'đáp án phải trùng với một lựa chọn (hoặc là số thứ tự của nó)' };
    question.options = labels.map((label, index) => ({ label, match_target: null, is_correct: index === correct }));
  } else if (type === 'true_false') {
    const word = key(values.answer);
    if (TRUE_WORDS.has(word)) question.correct_answer = 'true';
    else if (FALSE_WORDS.has(word)) question.correct_answer = 'false';
    else return { problem: 'đáp án phải là true hoặc false (đúng hoặc sai)' };
  } else if (type === 'fill_blank' || type === 'short_answer') {
    const accepted = list(values.answer);
    if (!accepted.length) return { problem: 'cần ít nhất một đáp án được chấp nhận (cách nhau bằng |)' };
    question.correct_answer = accepted.join('\n');
  } else {
    const pairs = list(values.options).map((pair) => {
      const at = pair.indexOf('=');
      return at < 0 ? null : { label: pair.slice(0, at).trim(), match_target: pair.slice(at + 1).trim() };
    });
    if (pairs.length < 2 || pairs.some((p) => !p || !p.label || !p.match_target)) {
      return { problem: 'nối cặp cần ít nhất hai cặp dạng trái=phải, cách nhau bằng |' };
    }
    question.options = pairs.map((p) => ({ ...p, is_correct: false }));
  }
  return { question };
}

export function readQuestions(input) {
  const table = readTable(input, QUESTION_COLUMNS);
  if (table.error) return { error: table.error, questions: [], errors: [] };
  for (const needed of ['type', 'prompt']) {
    if (!table.header.includes(needed)) return { error: `Thiếu cột “${needed}”.`, questions: [], errors: [] };
  }
  const questions = [];
  const errors = [];
  for (const { line, values } of table.rows) {
    const result = buildQuestion(values);
    if (result.problem) errors.push({ line, message: result.problem });
    else questions.push(result.question);
  }
  return { questions, errors };
}
