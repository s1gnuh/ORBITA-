<div align="center">

<img src="assets/brand/icon-192.png" width="88" height="88" alt="ORBITA logo">

# ORBITA

**Your knowledge. Your orbit.**

A mobile-first Progressive Web App for structured English learning, from CEFR Pre-A1 to C2.

**English** · [Tiếng Việt](README.vi.md)

[Live app](https://orbita-five-ecru.vercel.app) · [MIT License](LICENSE) · [Features](#features) · [Getting started](#getting-started) · [Architecture](#architecture) · [Security](#security-model)

</div>

---

## Overview

ORBITA is a personal English learning space. Administrators author the
curriculum (levels, courses, modules and lessons, with text, images, PDFs,
audio, vocabulary, grammar, exercises and tests). Students enrol, study,
practise vocabulary with spaced repetition, take auto-graded assessments and
track their progress.

It is built deliberately small and dependable:

- **No framework, no build step.** Plain HTML, CSS and ES modules, served as static files.
- **Supabase does the backend.** PostgreSQL, Auth, Storage, and Row Level Security on every table.
- **A phone app first.** Bottom tab bar, bottom sheets, pull to refresh, light haptics. On a tablet or computer the same app sits in a centred phone-width column instead of turning into a website.
- **Installable and fast.** A service worker caches the app shell. The app runs full-screen from the home screen on Android, iOS and desktop; Profile → *Get the app* offers the install.
- **Content first.** No AI features, social feeds or payments. The app delivers lessons and records real progress.
- **Motivation from real work.** XP, a daily goal, daily missions, streaks, Orbit levels and badges, all counted on the server from lessons, exercises and flashcards actually done.
- **A guided CEFR path.** Pick a level and follow a winding trail of topics, each opened by finishing the one before it. Lessons follow a skill sequence (vocabulary, grammar, listening, reading, speaking, writing, review); speaking and writing are self-assessed against a model answer, with nothing recorded or uploaded.

## Features

### For students

| Area | What it does |
|---|---|
| **Learning path** | Pick a CEFR level; Explore opens on a winding trail of that level's chapters and topics. A topic unlocks when the one before it is passed (its final assessment, or every lesson if it has none); finishing a chapter enrols you in the next one automatically. A topic sheet shows its lessons and assessment before you open it. |
| **Catalogue** | Published chapters grouped by CEFR level, with search, level filters, lesson counts, cover images and an *Enrolled* marker. |
| **Chapter page** | Description, learning objectives, estimated duration and the full topic and lesson outline, visible before enrolling. Shows progress and *Continue* after enrolling. |
| **Lesson reader** | Lesson text with the lesson's vocabulary highlighted in place, inline images, an audio player with expandable transcript, and PDFs opened through short-lived signed links. Vocabulary with pronunciation and, once a word has one, a Vietnamese example and collocations; grammar topics; related exercises; a skill pill; *Mark complete*, bookmarks and previous/next navigation. |
| **Speaking & writing practice** | A lesson's speaking and writing tasks: record yourself or write in a box that keeps your draft, then reveal the admin's model answer and rate yourself. Recordings and writing never leave the device. |
| **Flashcards** | Anki-style spaced repetition. Decks cover a lesson, a course or all vocabulary. Each deck shows *New · Learning · To review* counts; you reveal the answer, then rate recall *Again / Hard / Good / Easy*, and every rating shows its next interval. Tap the card to turn it; keyboard shortcuts are included. |
| **Exercises & tests** | Five question types: multiple choice, true/false, fill in the blank, matching, short answer. A progress bar tracks answered questions, submitting asks for confirmation, timed attempts auto-submit at zero, and answers survive a reload. Results come with a full answer review and explanations. |
| **Home** | Greeting, today's goal ring, continue learning, cards due and unfinished exercises, daily missions, the streak week, recently studied words, course progress, recent and completed lessons, latest results. Every figure comes from real records. |
| **My Learning** | Enrolled chapters, progress by skill, flashcards due today, bookmarked lessons. |
| **Account** | Sign in, register and password reset by email, with inline validation and a show-password toggle. Profile holds your name, light / dark / system theme and how many new flashcards to introduce a day. |

### For administrators

| Area | What it does |
|---|---|
| **Overview** | Student, course, lesson and attempt totals, plus recent activity. |
| **Curriculum** | Edit the seven CEFR levels. Full CRUD for chapters (with cover upload), topics (subject, a one-click standard 8-lesson sequence, a final assessment) and lessons (with a skill), with reordering and draft/published states. |
| **Lesson content** | Lesson text (plain paragraphs, never HTML), image / PDF / audio uploads straight to Supabase Storage, audio transcripts, vocabulary (pronunciation audio, a Vietnamese example and collocations) and grammar topics. |
| **Speaking & writing** | Add prompts with an optional model audio and a model answer; students self-assess, nothing comes back to admin. |
| **Assessment authoring** | Exercises and tests with duration, pass mark and attempt limit. Publishing is blocked while any question is incomplete. Per-exercise results, each with the full attempt review. |
| **Students** | Account list, suspend and reactivate, enrolments, per-course progress and exam results. |

## Tech stack

| Layer | Choice |
|---|---|
| Markup & style | HTML5, CSS3 (custom properties, Flexbox, Grid), mobile-first responsive layers |
| Logic | Vanilla JavaScript ES2020 modules, no framework, no bundler |
| Database | Supabase PostgreSQL |
| Auth | Supabase Auth (email + password) |
| Files | Supabase Storage: a public bucket for covers, a private bucket for lesson media |
| Authorization | Row Level Security on every table, plus `SECURITY DEFINER` functions for assessment |
| App shell | Web App Manifest, Service Worker, generated icons, offline fallback |
| Hosting | Vercel (static), auto-deployed from `main` |

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    P[pages/*.html] --> A[js/app.js<br/>router on body data-page]
    A --> M[Feature modules<br/>courses · lessons · vocabulary<br/>exercises · progress · admin]
    M --> S[js/supabase.js<br/>vendored supabase-js]
    SW[service-worker.js<br/>app shell cache]
  end
  S -- publishable key + user JWT --> SB[(Supabase)]
  SB --- DB[(PostgreSQL + RLS)]
  SB --- ST[(Storage)]
  SB --- RPC[Assessment RPCs<br/>sql/functions.sql]
```

- **Multi-page app.** Each screen is its own HTML file under `pages/`. Every page loads `js/app.js`, which reads `body[data-page]` and runs that page's initialiser. The admin interface is a single page whose views switch by URL hash (`#courses`, `#lesson/<id>`, …).
- **Server-trusted assessment.** Students never read questions or answers directly. They call RPCs that return answer-free questions, grade on the server and reveal the review only after submission.
- **Derived progress.** A course's percentage is the share of published lessons marked complete, computed on read and never stored as a number.
- **Client-side scheduling for flashcards.** `js/srs.js` implements Anki's SM-2 scheduler as pure functions. It is the student's own study schedule, so it runs in the browser and is stored per word.

### Project structure

```
index.html              landing page; signed-in visitors go straight to Home
offline.html            offline fallback page
manifest.json           Web App Manifest
service-worker.js       app shell cache and update flow
vercel.json             security headers, CSP, caching rules
assets/
  brand/                generated app icons and iOS launch screens (tools/make-icons.mjs)
  fonts/                Inter and Manrope, self-hosted (SIL OFL)
  vendor/               supabase-js bundled as one ES module
css/
  reset · variables (design tokens) · global · components · responsive
js/
  app.js  entry.js  pwa.js           bootstrap, routing, service worker
  config.js  supabase.js  auth.js     configuration, client, auth gate
  head.js                            theme and page transitions, before first paint
  navigation.js  utils.js  ui.js      shared UI: nav, helpers, dialogs, toasts
  preferences.js                      device settings (theme, new cards a day)
  native.js                           install offer, pull to refresh
  progress.js  courses.js  lessons.js student pages
  vocabulary.js  srs.js                flashcards and scheduler
  exercises.js  profile.js
  path.js  practice.js                 CEFR path, speaking/writing practice
  admin.js  admin-kit.js               admin interface
  admin-content.js  admin-exercises.js
pages/                  one HTML file per screen
sql/
  schema.sql            tables, indexes, triggers, storage buckets
  policies.sql          grants, RLS and storage policies
  seed.sql              the seven CEFR levels
  functions.sql         course outline and assessment RPCs
  migrations/           upgrades for databases created earlier
tools/                  icon generator, vendoring notes (not deployed)
```

## Getting started

### Prerequisites

- A [Supabase](https://supabase.com) project (the free tier is enough)
- Any static file server for local development
- Node.js 18+, only to regenerate icons or update the vendored library

### 1. Clone

```bash
git clone https://github.com/s1gnuh/ORBITA-.git orbita
cd orbita
```

### 2. Create the database

In the Supabase dashboard, open **SQL Editor** and run these files in order.
Each one is safe to re-run.

| # | File | Purpose |
|---|---|---|
| 1 | `sql/schema.sql` | Tables, indexes, triggers, storage buckets |
| 2 | `sql/policies.sql` | Grants, Row Level Security, storage policies |
| 3 | `sql/seed.sql` | The seven CEFR levels |
| 4 | `sql/functions.sql` | Course outline, assessment, rewards and curriculum API |

For a database created before a later change, also run the files in
`sql/migrations/` in numeric order. A fresh install does not need them.

### 3. Connect the app

Edit `js/config.js` with your project's values from
**Project Settings → API**:

```js
export const SUPABASE_URL = 'https://<project-ref>.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_...';
```

> [!WARNING]
> Use only the **publishable** (anon) key. The `service_role` / secret key bypasses every security policy and must never be committed or shipped to a browser.

If you deploy under your own Supabase project, also update the Supabase origin
in the `Content-Security-Policy` header in `vercel.json`.

### 4. Configure authentication

In **Authentication → URL Configuration**, set the **Site URL** and
**Redirect URLs** to your deployment's domain (and `http://localhost:<port>`
for local work), so signup confirmation links land in the app. Add
`https://<your-domain>/pages/reset-password.html` to **Redirect URLs** as well:
the password-reset email links there.

### 5. Run locally

Serve the repository root with any static server. For example:

```bash
npx serve .
# or
python -m http.server 8080
```

Open the printed `http://localhost:…` address. The service worker registers on
`localhost` and on HTTPS only.

### 6. Create the first administrator

Register an account through the app (every signup starts as a student), then
run once in the SQL Editor:

```sql
update public.profiles set role = 'admin' where email = 'you@example.com';
```

Sign in again and open **Admin** from Home or Profile.

### 7. Deploy to Vercel

Import the repository in Vercel with the **Other** framework preset, no build
command, and the repository root as the output directory. Every push to `main`
deploys. `vercel.json` applies the security headers and caching rules, and
`.vercelignore` keeps `sql/`, `tools/` and documentation out of the deployment.

## Security model

- **Row Level Security on every table.** Students read published catalogue data, and lesson content only for courses they are enrolled in. They read and write only their own progress, bookmarks and flashcard schedule.
- **Answers stay on the server.** `questions` and `question_options` are admin-only. Students go through `SECURITY DEFINER` functions that strip answers, grade submissions, write scores and reveal the review only once an attempt is submitted. Late answers to a timed attempt are discarded.
- **Privilege escalation is blocked.** A trigger prevents anyone but an administrator from changing a profile's `role` or `status`.
- **Private media.** Lesson files sit in a private bucket and are served through short-lived signed URLs. Storage policies mirror the enrolment rules.
- **No stored XSS.** Database text is always rendered with `textContent`, never `innerHTML`.
- **Strict Content-Security-Policy.** Scripts and styles come from our own origin only, with no inline code. Network access is limited to the app and its Supabase project. Frames are denied.
- **Validated uploads.** File type and size are checked in the browser and enforced again by the storage buckets.

## Flashcard scheduling

ORBITA uses the SM-2 algorithm with Anki's default settings:

| Setting | Value |
|---|---|
| Learning steps | 1 min, 10 min |
| Graduating interval / Easy interval | 1 day / 4 days |
| Starting ease | 250% |
| Hard interval | ×1.2, ease −15% |
| Easy bonus | ×1.3, ease +15% |
| Lapse | 10 min relearning step, ease −20%, interval reset to 1 day |
| New cards per day | 20 (across all decks) |

Keyboard: <kbd>Space</kbd> shows the answer (then means *Good*),
<kbd>1</kbd>–<kbd>4</kbd> rate.

## PWA and caching

| Request | Strategy |
|---|---|
| Pages (navigations) | Network first, then the cached page, then `offline.html` |
| CSS and JavaScript | Network first, cached copy when offline |
| `/assets/` (icons, vendored library) | Cache first; file names are versioned and served as immutable |
| Supabase (data, auth, signed media) | Never cached by the service worker |

A new version installs in the background and waits. The app shows *"A new
version of ORBITA is ready"* and switches only when the user taps **Reload**,
so an exercise in progress is never interrupted.

## Maintenance

| Task | How |
|---|---|
| Regenerate icons | `node tools/make-icons.mjs` |
| Run the browser tests | `cd tests && npm install && npm test` (see `tests/README.md`) |
| Update supabase-js | Follow `tools/README.md`, then update the import in `js/supabase.js` |
| Change shell files | Update `PRECACHE` in `service-worker.js` and bump `VERSION` |
| Change the schema | Edit `sql/schema.sql` for fresh installs and add a numbered file in `sql/migrations/` |
| Design changes | Add or change tokens in `css/variables.css`; never hard-code colours or fonts |

## Browser support

Current versions of Chrome, Edge, Firefox and Safari (desktop, Android and
iOS). ES modules, CSS custom properties and service workers are required.

## Project status

The MVP covers every phase: foundation, content management, learning,
assessment and progress, and PWA. `project.md` is the living project
contract: scope, constraints, phase status and the decision log.

## License

Released under the [MIT License](LICENSE).

The bundled `assets/vendor/supabase-js-*.js` is © Supabase and is also MIT licensed.
