/* Shared test support: a static server that sends the production CSP, a
 * network-level Supabase mock with fixtures, and a mobile-sized browser.
 *
 * Nothing here touches a real Supabase project. Every request to the project
 * URL is answered from the fixtures below, so the tests run offline and the
 * app code under test is the real code, unchanged.
 */
import http from 'node:http';
import fs from 'node:fs';
import nodePath from 'node:path';
import { fileURLToPath } from 'node:url';
import handler from 'serve-handler';
import { chromium } from 'playwright-core';

export const ROOT = nodePath.resolve(nodePath.dirname(fileURLToPath(import.meta.url)), '..');
const SB = 'https://vltbhkerasdfocpuhfoc.supabase.co';
const vercel = JSON.parse(fs.readFileSync(nodePath.join(ROOT, 'vercel.json'), 'utf8'));
const CSP = vercel.headers[0].headers.find((h) => h.key === 'Content-Security-Policy').value;

export async function startServer() {
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Security-Policy', CSP);
    return handler(req, res, { public: ROOT, cleanUrls: false, rewrites: [], headers: [] });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

/* Chrome or Edge. Set BROWSER_PATH, or BROWSER_CHANNEL (chrome, msedge). */
export async function launchBrowser() {
  const candidates = [
    process.env.BROWSER_PATH,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
  const executablePath = candidates.find((p) => fs.existsSync(p));
  if (executablePath) return chromium.launch({ executablePath, headless: true });
  return chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
}

/* ---------- fixtures ---------- */
const now = new Date().toISOString();
const today = now.slice(0, 10);
const ids = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const LV = ['Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((code, i) => ({ id: ids(100 + i), code, name: ['Nền tảng', 'Sơ cấp', 'Cơ bản', 'Trung cấp', 'Trung cao cấp', 'Cao cấp', 'Thành thạo'][i], description: 'Mô tả cấp độ', sort_order: i + 1 }));
const profile = { id: ids(1), email: 'hung@example.com', full_name: 'Nguyễn Văn Hùng', role: 'admin', status: 'active', avatar_path: null, current_level_id: LV[2].id, daily_goal_xp: 20, created_at: now };
const lesson = (n, skill, title) => ({ id: ids(300 + n), title, description: 'A short description', content: 'Every morning I commute to work by bus.\n\nThe commute takes thirty minutes.', is_published: true, sort_order: n, created_at: now, skill, module_id: ids(200), course_modules: { id: ids(200), title: 'Daily routines', subject: 'Routines', course_id: ids(50), courses: { id: ids(50), title: 'Everyday English', level_id: LV[2].id, levels: { code: 'A2' } } } });
const lessons = [lesson(1, 'vocabulary', 'Vocabulary introduction'), lesson(2, 'grammar', 'Grammar in context'), lesson(3, 'review', 'Review')];
const course = { id: ids(50), title: 'Everyday English', description: 'Talk about daily life.', objectives: 'Describe a routine\nAsk about plans', cover_path: null, estimated_minutes: 90, is_published: true, sort_order: 0, level_id: LV[2].id, levels: { code: 'A2', name: 'Cơ bản', sort_order: 3 }, course_modules: [{ id: ids(200), title: 'Daily routines', description: 'Routines', subject: 'Routines', assessment_exercise_id: ids(400), sort_order: 0, created_at: now, lessons: lessons.map((l) => ({ id: l.id, title: l.title, sort_order: l.sort_order, created_at: now, is_published: true, skill: l.skill, exercises: [{ id: ids(400), title: 'Routine quiz', kind: 'test' }] })) }] };
const vocab = [{ id: ids(500), lesson_id: lessons[0].id, term: 'commute', phonetic: '/kəˈmjuːt/', audio_path: null, part_of_speech: 'verb', definition_en: 'to travel regularly to work', meaning_vi: 'đi lại hằng ngày', example: 'I commute by bus.', example_vi: 'Tôi đi làm bằng xe buýt.', collocations: 'daily commute\nlong commute', sort_order: 0, created_at: now }];
const stats = { total_xp: 135, today, today_xp: 10, daily_goal: 20, streak: 3, best_streak: 5, active_today: true, time_zone: 'Asia/Ho_Chi_Minh', cards_learned: 12, lessons_completed: 2, exercises_passed: 1, perfect_scores: 0, goal_days: 2, minutes_total: 45, missions: [{ key: 'lesson', target: 1, value: 0, done: false, xp: 15 }, { key: 'cards', target: 10, value: 10, done: true, xp: 10 }, { key: 'new_words', target: 5, value: 2, done: false, xp: 10 }, { key: 'minutes', target: 10, value: 4, done: false, xp: 10 }], week: ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', today, '2026-12-19', '2026-12-20'].map((d, i) => ({ date: d, xp: [20, 0, 25, 30, 10, 0, 0][i] })) };
const path = { current_level_id: LV[2].id, level: LV[2], skills: [{ skill: 'vocabulary', done: 1, total: 2 }, { skill: 'grammar', done: 0, total: 2 }, { skill: 'review', done: 0, total: 1 }], chapters: [{ id: ids(50), title: 'Everyday English', unlocked: true, completed: false, topics: [{ id: ids(200), title: 'Daily routines', subject: 'Routines', description: 'About routines', unlocked: true, completed: false, empty: false, lessons_total: 3, lessons_done: 1, lessons: lessons.map((l, i) => ({ id: l.id, title: l.title, skill: l.skill, done: i === 0 })), assessment: { exercise_id: ids(400), title: 'Routine quiz', passed: false, best_pct: 60 } }, { id: ids(201), title: 'Hobbies', subject: 'Free time', unlocked: false, completed: false, empty: false, lessons_total: 2, lessons_done: 0, lessons: [], assessment: null }] }] };
const overview = { id: ids(400), title: 'Routine quiz', description: 'Check what you learned.', kind: 'test', lesson_id: lessons[2].id, question_count: 3, total_points: 3, duration_minutes: 10, passing_score: 70, max_attempts: 3, attempts_used: 1, open_attempt: false, attempts: [{ id: ids(600), score: 2, max_score: 3, passed: false, submitted_at: now }] };
const attemptStart = { attempt_id: ids(601), deadline: null, server_now: now, questions: [{ id: ids(700), type: 'multiple_choice', prompt: 'Which word means "travel to work"?', points: 1, options: [{ id: ids(701), label: 'commute' }, { id: ids(702), label: 'cook' }] }, { id: ids(703), type: 'true_false', prompt: 'A commute is a holiday.', points: 1, options: [] }, { id: ids(704), type: 'fill_blank', prompt: 'I ___ by bus.', points: 1, options: [] }] };
const review = { attempt: { id: ids(600), student_id: profile.id, score: 2, max_score: 3, passed: false, submitted_at: now }, exercise: { id: ids(400), title: 'Routine quiz', kind: 'test', passing_score: 70, lesson_id: lessons[2].id }, questions: [{ id: ids(700), type: 'multiple_choice', prompt: 'Which word means "travel to work"?', points: 1, points_awarded: 1, is_correct: true, selected_option_id: ids(701), response: null, explanation: 'Commute means to travel regularly.', options: [{ id: ids(701), label: 'commute', is_correct: true }, { id: ids(702), label: 'cook', is_correct: false }] }, { id: ids(703), type: 'true_false', prompt: 'A commute is a holiday.', points: 1, points_awarded: 0, is_correct: false, selected_option_id: null, response: 'true', correct_answer: 'false', options: [] }] };

const progressRows = lessons.map((l, i) => ({ lesson_id: l.id, student_id: profile.id, status: i === 0 ? 'completed' : 'in_progress', last_viewed_at: now, completed_at: i === 0 ? now : null, lessons: { title: l.title, course_modules: { courses: { title: 'Everyday English' } } } }));
const attemptRows = [{ id: ids(600), submitted_at: now, started_at: now, score: 2, max_score: 3, passed: false, exercise_id: ids(400), exercises: { title: 'Routine quiz', kind: 'test', lessons: { skill: 'grammar' } }, profiles: { full_name: 'Nguyễn Văn Hùng', email: 'hung@example.com' } }];
const enrol = [{ enrolled_at: now, completed_at: null, student_id: profile.id, course_id: course.id, courses: course }];
const vp = [{ vocabulary_id: vocab[0].id, state: 'review', step: 0, ease: 2.5, interval_days: 3, due_at: now, reps: 3, lapses: 0, last_reviewed_at: now, vocabulary: vocab[0] }];

const TABLES = {
  profiles: [profile], levels: LV, courses: [course], course_enrollments: enrol, lesson_progress: progressRows,
  lessons, lesson_attachments: [], vocabulary: vocab, grammar_topics: [{ id: ids(800), title: 'Present simple', explanation: 'We use it for routines.', rules: 'Add -s for he/she/it', examples: 'She works here.', sort_order: 0, created_at: now }],
  exercises: [{ id: ids(400), title: 'Routine quiz', kind: 'test', duration_minutes: 10, passing_score: 70, sort_order: 0, created_at: now, is_published: true, lesson_id: lessons[2].id, max_attempts: 3, questions: [{ count: 3 }], lessons: { id: lessons[2].id, title: 'Review' } }],
  exercise_attempts: attemptRows, bookmarks: [{ lesson_id: lessons[1].id, created_at: now, lessons: { title: lessons[1].title, course_modules: { courses: { title: 'Everyday English' } } } }],
  vocabulary_progress: vp, practice_tasks: [{ id: ids(900), kind: 'speaking', prompt: 'Describe your morning.', model_answer: 'I get up at six.', audio_path: null, sort_order: 0, created_at: now }, { id: ids(901), kind: 'writing', prompt: 'Write about your commute.', model_answer: 'I commute by bus.', audio_path: null, sort_order: 1, created_at: now }],
  course_modules: course.course_modules.map((m) => ({ ...m, courses: { id: course.id } })), questions: [], question_options: [],
};
const RPCS = {
  learning_stats: stats, curriculum_path: path, course_outline: [{ module_id: ids(200), module_title: 'Daily routines', lesson_id: lessons[0].id, lesson_title: lessons[0].title }, { module_id: ids(200), module_title: 'Daily routines', lesson_id: lessons[1].id, lesson_title: lessons[1].title }],
  course_lesson_counts: [{ course_id: course.id, lessons: 3 }], exercise_overview: overview, start_exercise_attempt: attemptStart, submit_exercise_attempt: review, attempt_review: review, log_study_time: null,
};

const jwtPayload = Buffer.from(JSON.stringify({ sub: profile.id, role: 'authenticated', exp: 4102444800 })).toString('base64url');
const token = `eyJhbGciOiJIUzI1NiJ9.${jwtPayload}.sig`;
const session = { access_token: token, refresh_token: 'r', token_type: 'bearer', expires_in: 99999999, expires_at: 4102444800, user: { id: profile.id, aud: 'authenticated', role: 'authenticated', email: profile.email, app_metadata: {}, user_metadata: {}, created_at: now } };

const json = (route, body, status = 200, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

export const missing = new Set();
export const calls = [];
/* network.down = true makes every Supabase request fail the way a lost connection does. */
export const network = { down: false };
export async function mockSupabase(context) {
  await context.route(`${SB}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    if (network.down) return route.abort('connectionfailed');
    if (req.method() !== 'OPTIONS') calls.push({ method: req.method(), path: p, query: url.search, body: req.postData() });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p.startsWith('/auth/v1/user')) return json(route, session.user);
    if (p.startsWith('/auth/v1')) return json(route, session);
    if (p.startsWith('/storage/v1/object/sign')) return json(route, []);
    if (p.startsWith('/storage/v1')) return route.fulfill({ status: 404, body: '' });
    if (p.startsWith('/rest/v1/rpc/')) {
      const name = p.split('/').pop();
      if (!(name in RPCS)) { missing.add('rpc ' + name); return json(route, null); }
      return json(route, RPCS[name]);
    }
    if (p.startsWith('/rest/v1/')) {
      const table = p.split('/').pop();
      let rows = TABLES[table];
      if (!rows) { missing.add('table ' + table); rows = []; }
      const accept = req.headers()['accept'] ?? '';
      if (req.method() === 'HEAD') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', 'content-range': `0-${Math.max(0, rows.length - 1)}/${rows.length}` } });
      if (req.method() !== 'GET') {
        /* An insert answers with what was sent, plus ids, like PostgREST's return=representation. */
        let sent = [];
        try { sent = [].concat(JSON.parse(req.postData() || '[]')); } catch { /* not JSON */ }
        const echoed = sent.length ? sent.map((row, i) => ({ id: ids(9000 + i), ...row })) : rows.slice(0, 1);
        return json(route, accept.includes('vnd.pgrst.object') ? echoed[0] : echoed, 201, { 'access-control-expose-headers': 'content-range' });
      }
      if (accept.includes('vnd.pgrst.object')) {
        // honour ?id=eq.<uuid> and ?lesson_id=eq.
        let pick = rows;
        for (const [k, v] of url.searchParams) if (v.startsWith('eq.') && rows.some((r) => k in r)) pick = pick.filter((r) => String(r[k]) === v.slice(3));
        return pick.length ? json(route, pick[0]) : json(route, { code: 'PGRST116', message: 'no rows' }, 406);
      }
      let pick = rows;
      for (const [k, v] of url.searchParams) if (v.startsWith('eq.') && rows.some((r) => k in r)) pick = pick.filter((r) => String(r[k]) === v.slice(3));
      return json(route, pick, 200, { 'access-control-expose-headers': 'content-range', 'content-range': `0-${Math.max(0, pick.length - 1)}/${pick.length}` });
    }
    return route.fulfill({ status: 404, body: '' });
  });
}

export const fixtures = { ids, LV, profile, lessons, course, vocab, session, TABLES, RPCS, overview, review, path, stats, SB };

export const AUTH_KEY = 'sb-vltbhkerasdfocpuhfoc-auth-token';
const IGNORED_CONSOLE = /favicon|ERR_FAILED|Failed to load resource|ervice [Ww]orker/;

/* A new mobile-sized page, signed in (or not), with problems collected on
 * page.problems: console errors and warnings, uncaught errors, CSP
 * violations, failed requests. */
export async function openPage(browser, base, route, { anon = false, viewport = { width: 390, height: 844 }, settle = 800 } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  await mockSupabase(context);
  if (!anon) await context.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch { /* storage off */ } }, [AUTH_KEY, JSON.stringify(session)]);
  /* Lets a test say "the browser knows it is offline" (navigator.onLine) across reloads. */
  await context.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'onLine', {
      configurable: true,
      get() { try { return sessionStorage.getItem('__offline') !== '1'; } catch { return true; } },
    });
  });
  const page = await context.newPage();
  page.problems = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !IGNORED_CONSOLE.test(m.text())) page.problems.push(`console.${m.type()}: ${m.text().slice(0, 200)}`); });
  page.on('pageerror', (e) => page.problems.push(`pageerror: ${e.message.slice(0, 200)}`));
  page.on('requestfailed', (r) => {
    const url = r.url();
    if (/fonts|supabase\.co\/storage/.test(url) || (network.down && url.includes('supabase.co'))) return;
    page.problems.push(`requestfailed: ${url.slice(0, 120)}`);
  });
  await page.goto(base + route, { waitUntil: 'load' });
  await page.waitForSelector('body[data-auth="ready"]', { timeout: 8000 }).catch(() => page.problems.push('auth never became ready'));
  await page.waitForTimeout(settle);
  return page;
}
