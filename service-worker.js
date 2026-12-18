/* ORBITA — service worker
 *
 * Caches the app shell (pages, styles, scripts, icons) so ORBITA opens fast
 * and installs as an app. It never caches Supabase traffic: course content,
 * progress and results are always read live, and signed media URLs are not
 * touched at all.
 *
 *   pages, CSS, JS   network first, cached copy when offline
 *   /assets/         cache first (file names are versioned, see vercel.json)
 *   navigations      network first, then the cached page, then offline.html
 *
 * Bump VERSION whenever PRECACHE changes. A new worker waits until the page
 * asks it to take over (js/pwa.js), so nobody is reloaded mid-exercise.
 */

const VERSION = 'orbita-v14';

const PRECACHE = [
  '/',
  '/index.html',
  '/offline.html',
  '/manifest.json',

  '/pages/login.html',
  '/pages/register.html',
  '/pages/forgot-password.html',
  '/pages/reset-password.html',
  '/pages/dashboard.html',
  '/pages/explore.html',
  '/pages/my-learning.html',
  '/pages/profile.html',
  '/pages/course.html',
  '/pages/lesson.html',
  '/pages/vocabulary.html',
  '/pages/exercise.html',
  '/pages/admin.html',

  '/css/reset.css',
  '/css/variables.css',
  '/css/global.css',
  '/css/components.css',
  '/css/responsive.css',

  '/js/config.js',
  '/js/supabase.js',
  '/js/utils.js',
  '/js/auth.js',
  '/js/navigation.js',
  '/js/pwa.js',
  '/js/entry.js',
  '/js/app.js',
  '/js/progress.js',
  '/js/home.js',
  '/js/gamify.js',
  '/js/courses.js',
  '/js/path.js',
  '/js/practice.js',
  '/js/lessons.js',
  '/js/vocabulary.js',
  '/js/srs.js',
  '/js/head.js',
  '/js/ui.js',
  '/js/native.js',
  '/js/preferences.js',
  '/js/exercises.js',
  '/js/profile.js',
  '/js/admin.js',
  '/js/admin-kit.js',
  '/js/admin-content.js',
  '/js/admin-exercises.js',
  '/js/admin-import.js',
  '/js/admin-copy.js',
  '/js/offline.js',
  '/js/question-ui.js',
  '/js/grading.js',
  '/js/retry.js',
  '/js/skills.js',
  '/js/csv.js',

  '/assets/vendor/supabase-js-2.120.0.js',
  '/assets/fonts/inter-latin-wght-normal.woff2',
  '/assets/fonts/manrope-latin-wght-normal.woff2',
  '/assets/fonts/inter-vietnamese-wght-normal.woff2',
  '/assets/fonts/manrope-vietnamese-wght-normal.woff2',
  '/assets/brand/favicon.svg',
  '/assets/brand/icon-32.png',
  '/assets/brand/icon-192.png',
  '/assets/brand/icon-512.png',
  '/assets/brand/icon-maskable-512.png',
  '/assets/brand/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  /* `reload` bypasses the HTTP cache so a new version never precaches a
   * stale file. */
  event.waitUntil(
    caches.open(VERSION).then((cache) =>
      cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' }))),
    ),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  /* Supabase and anything else off-origin goes straight to the network. */
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(navigation(request));
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(request));
  } else {
    event.respondWith(networkFirst(request));
  }
});

/* key is the cache entry to write: a Request, or a URL string. */
async function store(key, response) {
  if (response.ok && response.type === 'basic') {
    const cache = await caches.open(VERSION);
    await cache.put(key, response.clone());
  }
  return response;
}

/* Pages carry their state in the query string (?id=…), so one copy per page
 * is kept, stored and matched without it: the page itself reads the id and
 * loads the data. */
async function navigation(request) {
  const url = new URL(request.url);
  try {
    return await store(url.origin + url.pathname, await fetch(request));
  } catch {
    const cached = (await caches.match(request, { ignoreSearch: true })) ?? (await caches.match('/offline.html'));
    return cached ?? Response.error();
  }
}

async function networkFirst(request) {
  try {
    return await store(request, await fetch(request));
  } catch {
    return (await caches.match(request, { ignoreSearch: true })) ?? Response.error();
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  return store(request, await fetch(request));
}
