/* Every screen loads without errors: no console errors, uncaught errors,
 * CSP violations or failed requests, and nothing wider than the phone. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser, openPage, fixtures, missing } from './support.mjs';

const { ids, lessons, course } = fixtures;
const SCREENS = [
  ['home', '/pages/dashboard.html'], ['explore', '/pages/explore.html'], ['my-learning', '/pages/my-learning.html'], ['profile', '/pages/profile.html'],
  ['course', `/pages/course.html?id=${course.id}`], ['lesson', `/pages/lesson.html?id=${lessons[0].id}`], ['lesson-grammar', `/pages/lesson.html?id=${lessons[1].id}`],
  ['vocabulary', `/pages/vocabulary.html?lesson=${lessons[0].id}`], ['exercise-intro', `/pages/exercise.html?id=${ids(400)}`], ['exercise-review', `/pages/exercise.html?attempt=${ids(600)}`],
  ['admin-overview', '/pages/admin.html#overview'], ['admin-courses', '/pages/admin.html#courses'], ['admin-course', `/pages/admin.html#course/${course.id}`], ['admin-lesson', `/pages/admin.html#lesson/${lessons[0].id}`], ['admin-levels', '/pages/admin.html#levels'], ['admin-students', '/pages/admin.html#students'],
  ['login', '/pages/login.html', true], ['register', '/pages/register.html', true], ['forgot', '/pages/forgot-password.html', true], ['landing', '/index.html', true],
];

let env;
let browser;
before(async () => { env = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); env?.server.close(); });

for (const [name, route, anon] of SCREENS) {
  test(`screen: ${name}`, async () => {
    const page = await openPage(browser, env.base, route, { anon: !!anon });
    try {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.deepEqual(page.problems, [], 'console, CSP or request problems');
      assert.equal(overflow, 0, 'horizontal overflow');
      assert.equal(await page.evaluate(() => document.documentElement.lang), 'vi');
    } finally { await page.context().close(); }
  });
}

test('every request to Supabase had a fixture', () => {
  assert.deepEqual([...missing], []);
});
