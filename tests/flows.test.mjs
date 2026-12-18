/* Student and admin flows, clicked through in a real browser. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser, openPage, fixtures, calls } from './support.mjs';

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
