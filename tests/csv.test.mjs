/* CSV import: parsing and validation (js/csv.js). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, readVocabulary, readQuestions, VOCABULARY_SAMPLE, QUESTIONS_SAMPLE } from '../js/csv.js';

const cells = (text) => parseCsv(text).map((r) => r.cells);

test('parseCsv: quotes, doubled quotes, line breaks inside cells, BOM, CRLF', () => {
  assert.deepEqual(cells('\uFEFFa,b\r\n"x, y","say ""hi"""\r\n"two\nlines",z'), [['a', 'b'], ['x, y', 'say "hi"'], ['two\nlines', 'z']]);
});

test('parseCsv: picks semicolon or tab delimiters, skips blank lines, reports line numbers', () => {
  assert.deepEqual(cells('a;b;c\n\n1;2;3'), [['a', 'b', 'c'], ['1', '2', '3']]);
  assert.deepEqual(cells('a\tb\n1\t2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv('a,b\n\n1,2').map((r) => r.line), [1, 3]);
});

test('vocabulary: the sample file reads cleanly', () => {
  const result = readVocabulary(VOCABULARY_SAMPLE, { curriculum: true });
  assert.deepEqual(result.errors, []);
  assert.equal(result.entries.length, 2);
  assert.equal(result.entries[0].part_of_speech, 'verb');
  assert.equal(result.entries[0].collocations, 'daily commute\nlong commute');
  assert.equal(result.entries[1].collocations, 'busy schedule\ntight schedule');
});

test('vocabulary: Vietnamese headers and part-of-speech terms, any column order', () => {
  const result = readVocabulary('Nghĩa tiếng Việt;Từ;Từ loại\nđi lại;commute;động từ');
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.entries[0], { term: 'commute', phonetic: null, part_of_speech: 'verb', definition_en: null, meaning_vi: 'đi lại', example: null });
});

test('vocabulary: without migration 004 the extra columns are dropped', () => {
  const [entry] = readVocabulary(VOCABULARY_SAMPLE).entries;
  assert.ok(!('example_vi' in entry) && !('collocations' in entry));
});

test('vocabulary: bad rows are named by line, duplicates skipped', () => {
  const result = readVocabulary('term,pos\ncommute,verb\n,noun\nCommute,verb\nrun,flying\nwalk,', { existing: ['walk'] });
  assert.deepEqual(result.entries.map((e) => e.term), ['commute']);
  assert.deepEqual(result.errors.map((e) => e.line), [3, 5]);
  assert.deepEqual(result.skipped.map((e) => e.line), [4, 6]);
});

test('vocabulary: unusable files explain themselves', () => {
  assert.match(readVocabulary('').error, /Chưa có dữ liệu/);
  assert.match(readVocabulary('foo,bar\n1,2').error, /tên các cột/);
  assert.match(readVocabulary('phonetic\n/x/').error, /term/);
  assert.match(readVocabulary('term,word\na,b').error, /hai lần/);
  assert.match(readVocabulary('term').error, /chưa có dòng dữ liệu/);
});

test('questions: the sample file reads cleanly, every type', () => {
  const { questions, errors } = readQuestions(QUESTIONS_SAMPLE);
  assert.deepEqual(errors, []);
  assert.deepEqual(questions.map((q) => q.type), ['multiple_choice', 'true_false', 'fill_blank', 'short_answer', 'matching']);
  const [mc, tf, fill, , match] = questions;
  assert.equal(mc.prompt, 'Which word means "travel to work"?');
  assert.deepEqual(mc.options.map((o) => o.is_correct), [true, false, false]);
  assert.equal(tf.correct_answer, 'false');
  assert.equal(fill.correct_answer, 'go\nwalk');
  assert.deepEqual(match.options.map((o) => [o.label, o.match_target]), [['cat', 'con mèo'], ['dog', 'con chó'], ['bird', 'con chim']]);
  assert.equal(match.points, 2);
});

test('questions: the answer may be the option text or its number; Vietnamese type names work', () => {
  const byNumber = readQuestions('loại,câu hỏi,đáp án,lựa chọn\ntrắc nghiệm,Q?,2,a|b|c');
  assert.deepEqual(byNumber.questions[0].options.map((o) => o.is_correct), [false, true, false]);
  assert.equal(readQuestions('type,prompt,answer\nđúng sai,Q?,Đúng').questions[0].correct_answer, 'true');
});

test('questions: each broken row is named, the good ones still come through', () => {
  const { questions, errors } = readQuestions([
    'type,prompt,answer,options,points',
    'multiple_choice,Q1,zzz,a|b,1',
    'multiple_choice,Q2,a,a,1',
    'multiple_choice,Q3,a,a|a,1',
    'true_false,Q4,maybe,,1',
    'fill_blank,Q5,,,1',
    'matching,Q6,,a=1,1',
    'essay,Q7,x,,1',
    'short_answer,,x,,1',
    'short_answer,Q9,x,,-2',
    'short_answer,Q10,x,,2,5',
    'short_answer,Q11,x,,1.5',
  ].join('\n'));
  assert.deepEqual(errors.map((e) => e.line), [2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(questions.map((q) => [q.prompt, q.points]), [['Q10', 2], ['Q11', 1.5]]);
});
