/* Student and admin flows, clicked through in a real browser. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser, openPage, fixtures, calls, network } from './support.mjs';

const { ids, lessons, course } = fixtures;
let env;
let browser;
before(async () => { env = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); env?.server.close(); });

async function flow(route, run, options) {
  const page = await openPage(browser, env.base, route, options);
  try {
    await run(page);
    assert.deepEqual(page.problems, [], 'console, CSP or request problems');
  } finally { await page.context().close(); }
}

test('flashcards: reveal, grade, finish with the next intervals shown', () => flow(`/pages/vocabulary.html?lesson=${lessons[0].id}`, async (p) => {
  await p.click('text=Học ngay');
  await p.click('.flashcard');
  const labels = await p.$$eval('.rate', (els) => els.map((e) => e.innerText.replace(/\n/g, ' ')));
  assert.equal(labels.length, 4);
  assert.match(labels[0], /Học lại/);
  assert.match(labels[3], /Dễ/);
  await p.click('.rate--good');
  await p.waitForSelector('text=/Xong|hoàn thành|Kết thúc/i', { timeout: 4000 });
}));

test('exercise: answer, confirm, see the result', () => flow(`/pages/exercise.html?id=${ids(400)}`, async (p) => {
  await p.click('text=Làm lại');
  await p.click('.question:not([hidden]) .choice >> nth=0'); await p.click('text=Tiếp');
  await p.click('.question:not([hidden]) .choice >> nth=0'); await p.click('text=Tiếp');
  await p.fill('.question:not([hidden]) input[type=text]', 'take the bus');
  await p.click('text=Nộp bài');
  await p.click('dialog button[data-confirm]');
  await p.waitForSelector('text=Kết quả bài kiểm tra', { timeout: 4000 });
}));

test('lesson: mark complete writes progress', () => flow(`/pages/lesson.html?id=${lessons[1].id}`, async (p) => {
  const before = calls.length;
  await p.click('text=Đánh dấu hoàn thành bài học');
  await p.waitForSelector('text=Bạn đã hoàn thành bài học này.', { timeout: 4000 });
  assert.ok(calls.slice(before).some((c) => c.path.includes('lesson_progress') && c.method !== 'GET'), 'progress was saved');
}));

test('explore: topic sheet and level sheet open and close', () => flow('/pages/explore.html', async (p) => {
  await p.click('.path-node__stop >> nth=0');
  await p.waitForSelector('dialog[open]');
  await p.keyboard.press('Escape');
  await p.click('text=Đổi cấp độ');
  await p.waitForSelector('dialog[open]');
}));

test('profile: sign-out asks first', () => flow('/pages/profile.html', async (p) => {
  await p.click('#sign-out');
  await p.waitForSelector('dialog[open]');
}));

test('admin: lesson editors open', () => flow(`/pages/admin.html#lesson/${lessons[0].id}`, async (p) => {
  await p.click('#lesson-vocabulary >> text=Sửa >> nth=0');
  await p.click('#lesson-tasks >> text=Sửa >> nth=0');
}));

test('admin: deleting a chapter asks first', () => flow(`/pages/admin.html#course/${course.id}`, async (p) => {
  await p.getByRole('button', { name: 'Xóa chương', exact: true }).click();
  await p.waitForSelector('dialog[open]');
}));

const bodyOf = (call) => JSON.parse(call.body);

test('admin: importing vocabulary from CSV previews first, then writes only the good rows', () => flow(`/pages/admin.html#lesson/${lessons[0].id}`, async (p) => {
  await p.getByRole('button', { name: 'Nhập từ vựng từ CSV' }).click();
  await p.fill('#lesson-vocabulary textarea[aria-label="Nội dung dán vào"]', 'term,part_of_speech,meaning_vi\ncommute,verb,đã có trong bài\nschedule,noun,lịch trình\ncook,flying,nấu ăn\nwalk,verb,đi bộ');
  const before = calls.length;
  await p.getByRole('button', { name: 'Xem trước' }).click();
  await p.waitForSelector('text=2 từ sẵn sàng để nhập');
  await p.waitForSelector('text=/Dòng 4/');
  await p.waitForSelector('text=/Dòng 2/');
  assert.equal(calls.length, before, 'nothing is written by the preview');
  await p.getByRole('button', { name: 'Nhập 2 từ' }).click();
  await p.waitForSelector('text=Đã nhập 2 từ.');
  const write = calls.slice(before).find((c) => c.method === 'POST' && c.path.endsWith('/vocabulary'));
  assert.ok(write, 'vocabulary was inserted');
  const rows = bodyOf(write);
  assert.deepEqual(rows.map((r) => r.term), ['schedule', 'walk']);
  assert.deepEqual(rows.map((r) => r.sort_order), [1, 2], 'appended after the existing word');
}));

test('admin: importing questions writes the questions, then their options', () => flow(`/pages/admin.html#exercise/${ids(400)}`, async (p) => {
  await p.getByRole('button', { name: 'Nhập câu hỏi từ CSV' }).click();
  await p.fill('textarea[aria-label="Nội dung dán vào"]', [
    'type,prompt,answer,options',
    'multiple_choice,Pick one,b,a|b|c',
    'true_false,Is it?,true,',
    'matching,Match,,x=1|y=2',
  ].join('\n'));
  const before = calls.length;
  await p.getByRole('button', { name: 'Xem trước' }).click();
  await p.waitForSelector('text=3 câu hỏi sẵn sàng để nhập');
  await p.getByRole('button', { name: 'Nhập 3 câu hỏi' }).click();
  await p.waitForSelector('text=Đã nhập 3 câu hỏi.');
  const writes = calls.slice(before).filter((c) => c.method === 'POST');
  const questions = writes.find((c) => c.path.endsWith('/questions'));
  const options = writes.find((c) => c.path.endsWith('/question_options'));
  assert.deepEqual(bodyOf(questions).map((q) => q.type), ['multiple_choice', 'true_false', 'matching']);
  assert.equal(bodyOf(options).length, 5);
  assert.deepEqual(bodyOf(options).filter((o) => o.is_correct).map((o) => o.label), ['b']);
}));

test('admin: duplicating a lesson copies it as a draft with its content and exercises', async () => {
  const page = await openPage(browser, env.base, `/pages/admin.html#lesson/${lessons[0].id}`);
  try {
    /* The copy reads the exercises with their questions and options in one query. */
    await page.route(/\/rest\/v1\/exercises\?.*question_options/, (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify([{
        id: ids(400), lesson_id: lessons[0].id, title: 'Quiz', kind: 'exercise', is_published: true, sort_order: 0, passing_score: 50,
        questions: [
          { id: ids(700), exercise_id: ids(400), type: 'multiple_choice', prompt: 'Q?', points: 1, sort_order: 4, question_options: [{ id: ids(701), question_id: ids(700), label: 'a', is_correct: true, sort_order: 0 }, { id: ids(702), question_id: ids(700), label: 'b', is_correct: false, sort_order: 1 }] },
          { id: ids(703), exercise_id: ids(400), type: 'true_false', prompt: 'T?', correct_answer: 'true', points: 1, sort_order: 9, question_options: [] },
        ],
      }]),
    }));
    const before = calls.length;
    await page.getByRole('button', { name: 'Nhân đôi bài học' }).click();
    await page.getByRole('button', { name: 'Nhân đôi', exact: true }).click();
    await page.waitForFunction((was) => location.hash !== was, `#lesson/${lessons[0].id}`, { timeout: 8000 });
    const posts = calls.slice(before).filter((c) => c.method === 'POST').map((c) => [c.path.split('/').pop(), JSON.parse(c.body)]);
    const sent = Object.fromEntries(posts);
    assert.match(sent.lessons.title, /\(bản sao\)$/);
    assert.equal(sent.lessons.is_published, false);
    assert.ok(!('id' in sent.lessons) && !('created_at' in sent.lessons));
    assert.equal(sent.vocabulary[0].term, 'commute');
    assert.equal(sent.vocabulary[0].audio_path, undefined, 'audio is not shared');
    assert.equal(sent.exercises.is_published, false);
    assert.deepEqual(sent.questions.map((q) => q.sort_order), [0, 1], 'questions renumbered');
    assert.equal(sent.question_options.length, 2);
    assert.deepEqual(page.problems, []);
  } finally { await page.context().close(); }
});

const idbAll = (page, store) => page.evaluate((name) => new Promise((resolve) => {
  const open = indexedDB.open('orbita-offline');
  open.onsuccess = () => {
    const request = open.result.transaction(name).objectStore(name).getAll();
    request.onsuccess = () => resolve(request.result);
  };
}), store);

test('flashcards offline: opens from the saved deck, keeps the answer, sends it when the connection returns', async () => {
  const page = await openPage(browser, env.base, `/pages/vocabulary.html?lesson=${lessons[0].id}`);
  try {
    await page.waitForSelector('text=Học ngay');
    assert.equal((await idbAll(page, 'decks')).length, 1, 'the deck was saved on the device');

    const offlineFrom = calls.length;
    network.down = true;
    await page.evaluate(() => sessionStorage.setItem('__offline', '1'));
    await page.reload();
    await page.waitForSelector('text=Bạn đang học bằng bộ thẻ đã lưu trên máy');
    await page.click('text=Học ngay');
    await page.click('.flashcard');
    await page.click('.rate--good');
    await page.waitForSelector('text=Hoàn thành buổi học');
    await page.waitForSelector('text=/đang được lưu trên máy/');
    const queued = await idbAll(page, 'queue');
    assert.equal(queued.length, 1);
    assert.equal(queued[0].vocabulary_id, fixtures.vocab[0].id);
    assert.equal(calls.slice(offlineFrom).filter((c) => c.method === 'POST' && c.path.endsWith('/vocabulary_progress')).length, 0, 'nothing reached the server');

    network.down = false;
    await page.evaluate(() => sessionStorage.removeItem('__offline'));
    const before = calls.length;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForTimeout(800);
    const sent = calls.slice(before).find((c) => c.method === 'POST' && c.path.endsWith('/vocabulary_progress'));
    assert.ok(sent, 'the queued answer was sent');
    assert.equal(JSON.parse(sent.body)[0].vocabulary_id, fixtures.vocab[0].id);
    assert.equal((await idbAll(page, 'queue')).length, 0, 'the queue is empty again');
  } finally {
    network.down = false;
    await page.context().close();
  }
});

test('flashcards offline: a deck never opened online says so instead of failing', async () => {
  /* Opened online once (the profile is remembered), then the connection drops. */
  const page = await openPage(browser, env.base, '/pages/dashboard.html');
  try {
    network.down = true;
    await page.evaluate(() => sessionStorage.setItem('__offline', '1'));
    await page.goto(`${env.base}/pages/vocabulary.html?lesson=${lessons[1].id}`);
    await page.waitForSelector('text=/chưa được lưu trên máy/');
  } finally {
    network.down = false;
    await page.context().close();
  }
});

test('home offline: offers the saved flashcards instead of an error', async () => {
  const page = await openPage(browser, env.base, `/pages/vocabulary.html?lesson=${lessons[0].id}`);
  try {
    await page.waitForSelector('text=Học ngay');
    await page.goto(`${env.base}/pages/dashboard.html`);
    await page.waitForSelector('#dashboard');
    network.down = true;
    await page.evaluate(() => sessionStorage.setItem('__offline', '1'));
    await page.reload();
    await page.waitForSelector('text=Ôn thẻ ghi nhớ đã lưu');
  } finally {
    network.down = false;
    await page.context().close();
  }
});

test('review: practise the wrong answers again, on the device, without saving anything', () => flow(`/pages/exercise.html?attempt=${ids(600)}`, async (p) => {
  const before = calls.length;
  await p.getByRole('button', { name: 'Luyện lại 1 câu sai' }).click();
  await p.waitForSelector('text=Luyện lại · câu 1/1');
  /* Wrong first: the answer is shown and the question can be run again. */
  await p.getByLabel('Đúng', { exact: true }).check();
  await p.getByRole('button', { name: 'Kiểm tra' }).click();
  await p.waitForSelector('text=Chưa đúng');
  await p.getByRole('button', { name: 'Xem kết quả luyện tập' }).click();
  await p.waitForSelector('text=Bạn làm đúng 0/1 câu');
  await p.getByRole('button', { name: 'Làm lại 1 câu còn sai' }).click();
  await p.getByLabel('Sai', { exact: true }).check();
  await p.getByRole('button', { name: 'Kiểm tra' }).click();
  await p.waitForSelector('text=Đúng rồi');
  await p.getByRole('button', { name: 'Xem kết quả luyện tập' }).click();
  await p.waitForSelector('text=Bạn đã sửa được hết các câu sai');
  await p.getByRole('button', { name: 'Về kết quả' }).click();
  await p.waitForSelector('text=Xem lại bài làm');
  assert.equal(calls.slice(before).filter((c) => c.method !== 'GET' || c.path.includes('/rpc/')).length, 0, 'practice sends nothing to the server');
}));

test('my learning: shows results by skill and suggests the weak ones', () => flow('/pages/my-learning.html', async (p) => {
  await p.waitForSelector('text=Điểm bài tập theo kỹ năng');
  await p.waitForSelector('text=/Nên luyện thêm: Ngữ pháp \\(67%\\)/');
}));
