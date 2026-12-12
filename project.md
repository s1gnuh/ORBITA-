# ORBITA — Project Context

Canonical working contract for this repo. Read this first in every session; it is
kept current so you never need to re-read `prompt.md` to start work.

- `prompt.md` — original full spec. Immutable reference. Read only when a detail
  is missing here. Never edit it.
- `project.md` — this file. Distilled spec + live state + decision log. Edit it
  whenever scope, a decision, or project state changes.

## 0. Session start

1. Read §2 (hard constraints) and §3 (stack) — these are never negotiable.
2. Read §11 (phase status) and §12 (current state) to learn where work stopped.
3. Run `git status` and `git log --oneline -5` to confirm the real state matches §12.
4. Work only on the current phase. Do not jump ahead.
5. Before ending the session, update §11, §12, and §13 if anything changed.

## 1. Product

**ORBITA** — "YOUR KNOWLEDGE. YOUR ORBIT." — a personal English learning space.

A mobile-first PWA for structured English learning. Students learn from
administrator-authored material organized into courses, lessons, vocabulary,
grammar, exercises, and tests. Build a real, fully functional application — not a
prototype, not a demo with placeholder behavior.

Core principles: content-driven learning, mobile-first, simple navigation,
structured learning paths, reliable progress tracking, admin-controlled content,
scalable database.

## 2. Hard constraints

Never violate these. If a request appears to conflict with one, stop and ask.

- **No AI anything.** No chatbot, no agent, no external AI APIs, no
  AI-generated learning content. ORBITA is a content-delivery app.
- **No frontend framework.** No React, Next.js, Vue, Angular, Svelte, jQuery.
- **No social features.** No feeds, comments, friends, sharing.
- **No payments.** No subscriptions, billing, or paywalls.
- **No unnecessary gamification.** No streaks, badges, XP, leaderboards, or
  confetti unless explicitly approved.
- **No scope creep.** Nothing outside the MVP scope defined here without
  explicit approval.
- **No mock functionality** where real database behavior is required. All
  displayed data comes from actual Supabase records.
- **Never expose the Supabase `service_role` key** in frontend code.

## 3. Tech stack (locked)

| Layer | Choice |
|---|---|
| Markup / style | HTML5, CSS3, responsive CSS, Flexbox + Grid |
| Logic | Vanilla JavaScript ES6+, organized as ES modules |
| Database | Supabase PostgreSQL |
| Auth | Supabase Authentication |
| Files | Supabase Storage |
| Authorization | Supabase Row Level Security |
| Hosting | Vercel, auto-deploy from GitHub |
| App shell | PWA: manifest, service worker, icons, offline fallback |

## 4. Brand and visual rules

Design ORBITA as a premium, minimal, modern educational product. The identity
should communicate knowledge, personal growth, focus, simplicity, consistency.

Avoid: excessive gradients, unnecessary animation, cluttered layouts, decorative
elements that carry no meaning.

Also avoid the generic "AI-generated UI" look: purple/neon gradients,
glassmorphism, ultra-thin display weights, dark cyberpunk surfaces.

### Design references

`design-reference/` holds three DESIGN.md style guides from VoltAgent's
awesome-design-md, chosen for a warm, human, non-AI feel:

- `notion.DESIGN.md` — warm minimalism, serif headings, soft surfaces. Use for
  lesson content, reading passages, grammar pages.
- `zapier.DESIGN.md` — friendly, approachable tone. Use for onboarding, level
  selection, empty states, completion screens.
- `todoist.DESIGN.md` — warm off-white canvas, one tactile accent color for the
  primary action. Use for CTAs, lesson lists, progress surfaces.

These are references, not rules. §2 and §4 win in any conflict — in particular,
borrow Todoist's restraint and single-accent discipline, not its habit-streak
mechanics.

## 5. Roles

**Administrator** — manage student accounts; create and manage levels, courses,
modules, lessons; upload material; manage vocabulary and grammar; author
exercises and tests; view student progress and exam results.

**Student** — register and log in; browse and enroll in courses; read lessons;
play audio; review vocabulary; complete exercises and tests; view results; track
progress.

Enforce role-based access control on routes, UI, and RLS policies.

## 6. Learning structure

CEFR levels: `Pre-A1`, `A1` Beginner, `A2` Elementary, `B1` Intermediate,
`B2` Upper Intermediate, `C1` Advanced, `C2` Proficiency.

Hierarchy, each one-to-many downward, fully admin-manageable at runtime:

```
Level -> Course -> Module -> Lesson -> Exercise
```

A lesson holds learning material and optional exercises.

## 7. Feature scope

**Courses** — title, description, CEFR level, cover image, learning objectives,
estimated duration, modules, publication status. Students browse published
courses and enroll.

**Lessons** — title, description, text content, images, PDF and audio
attachments, vocabulary, grammar, exercises. Previous/Next navigation. Admin can
reorder lessons and modules.

**Vocabulary** — word or phrase, phonetic transcription, pronunciation, part of
speech, English definition, Vietnamese meaning, example sentence, level, lesson.
Simple flashcard interface. Mark as Learned / Unlearned.

**Grammar** — topic title, explanation, rules, examples, CEFR level, lesson.
Clean readable formatting.

**Reading** — passages, images, comprehension questions, related vocabulary.

**Listening** — audio player with playback controls, transcript when available,
comprehension questions. Prefer native HTML `<audio>` controls.

**Exercises and tests** — question types: multiple choice, true/false, fill in
the blanks, matching, short answer. Auto-grade objective questions, compute
scores, save attempts, show results, let students review answers. Admin defines
correct answers, assigns exercises to lessons, sets duration and passing score.
Students must never be able to alter their own scores or read correct answers
before submission.

**Student dashboard** — welcome message, current courses, Continue Learning,
course progress, recently accessed lessons, completed lessons, latest exam
results. Real records only; no decorative widgets or vanity statistics.

**Admin dashboard** — separate interface.
_Overview:_ total students, courses, lessons, recent activity.
_Content:_ levels, courses, modules, lessons, materials, vocabulary, grammar,
exercises and tests — full CRUD.
_Students:_ list, account status, enrollments, progress, exam results.
Admin uploads files straight to Supabase Storage and links them to lessons.

## 8. Database

Supabase PostgreSQL. Core tables:

- **Users** — `profiles` (Supabase Auth owns registration, login, sessions)
- **Structure** — `levels`, `courses`, `course_modules`, `lessons`,
  `course_enrollments`
- **Content** — `lesson_attachments`, `vocabulary`, `grammar_topics`
- **Assessment** — `exercises`, `questions`, `question_options`,
  `exercise_attempts`, `exercise_answers`
- **Progress** — `lesson_progress`, `bookmarks`

Rules: UUID primary keys; explicit foreign keys; indexes on lookup and FK
columns; CHECK constraints where values are enumerable; `created_at` and
`updated_at` on every table; deliberate cascade behavior. No duplicated or
redundant columns. Files live in Supabase Storage — PostgreSQL stores only
metadata and storage paths.

SQL lives in `sql/schema.sql` and `sql/policies.sql`, kept in sync with the real
Supabase project.

## 9. UI/UX

Mobile is the highest priority. The result must feel like a real mobile app, not
a desktop site squeezed onto a phone.

**Student navigation** — fixed bottom bar, four sections: Home, Explore,
My Learning, Profile.

**Admin navigation** — separate navigation covering all management functions.

**Mobile** — single-column where appropriate, touch-friendly targets, comfortable
spacing, readable type, full-width learning content, responsive course cards,
simple lesson navigation, correctly sized inputs.

**Tablet and desktop** — responsive containers, sidebar navigation where
appropriate, consistent hierarchy.

## 10. Security and PWA

**Security** — Supabase Auth; role-based authorization; RLS on every table;
protected admin routes; Storage policies; input validation; file type validation;
file size limits; secure session handling. Browser code uses only the publishable
key. Students read and write only their own records and never another student's
private data.

**PWA** — `manifest.json` (name and short name ORBITA, `standalone` display,
brand theme color, app background color, home start URL), `service-worker.js`,
app icons, offline fallback page. Cache the app shell and static assets (CSS, JS,
icons, fonts). Handle network status and service worker updates.

Never cache private user data or authenticated API responses in shared caches.
Never present learning material as available offline unless it was actually
downloaded and cached.

## 11. Build phases

Complete and test each phase before starting the next.

- [x] **Phase 1 — Foundation.** Project structure, design tokens, mobile UI
      shell with the four-section nav, Supabase client, full schema, RLS
      policies, level seed, auth and role gating, admin overview and account
      management. SQL applied, first admin promoted, all eight browser checks
      passed on the Vercel deployment (2026-12-12).
- [~] **Phase 2 — Content management.** Written in `js/admin.js`: level
      editing, course CRUD with cover upload, module and lesson CRUD with
      up/down reordering, lesson content editor, lesson file uploads (image,
      PDF, audio) with titles and audio transcripts, cascading deletes that
      also clean Storage. Outstanding: browser verification.
- [ ] **Phase 3 — Learning experience.** Course catalog, enrollment, lesson
      viewer, vocabulary flashcards, grammar, reading and listening.
- [ ] **Phase 4 — Assessment and progress.** Exercises, tests, auto-grading,
      result storage, lesson progress, student dashboard.
- [ ] **Phase 5 — PWA and deployment.** Manifest, service worker, offline
      fallback, icons, Vercel deployment, production testing.

### Target structure

```
index.html  manifest.json  service-worker.js  vercel.json
assets/  icons/ images/ fonts/
css/     reset.css variables.css global.css components.css responsive.css
js/      app.js config.js supabase.js auth.js navigation.js courses.js
         lessons.js vocabulary.js exercises.js progress.js admin.js utils.js
pages/   login.html register.html dashboard.html explore.html course.html
         lesson.html vocabulary.html exercise.html profile.html admin.html
sql/     schema.sql policies.sql
```

Adjust when justified, but keep responsibilities clearly separated.

### Acceptance criteria

MVP is done when: ORBITA works on mobile browsers and is installable as a PWA;
users can register and log in; admins manage levels, courses, modules, lessons
and upload material; students browse, enroll, study lessons, and complete
exercises and tests; scores are calculated and stored correctly; progress
persists in Supabase; role permissions hold; the app works on desktop and mobile;
deployment through Vercel succeeds.

## 12. Current state

_Last updated: 2026-12-12_

- **Phase:** 1 done and verified. 2 written, awaiting browser verification
  (checklist below). Phase 3 starts once that passes.
- **Phase 2 checklist:** create a course as a draft; upload, replace and remove
  a cover; add two modules and reorder them; add lessons, edit content, publish
  one; upload an image, a PDF and an MP3 and open each; add a transcript to the
  audio; rename a level; delete a lesson, a module, then the course, and
  confirm the files are gone from both Storage buckets.
- **Known gap:** Explore and Home link to `pages/course.html`, which Phase 3
  builds. A published course therefore 404s for students until then.
- **Repo:** branch `main` tracks `origin/main` at
  `https://github.com/s1gnuh/ORBITA-.git`.
- **Commits:** `dd27b6a` gitignore + design references, `92766cc` project
  context files. Both pushed; local and remote are in sync.
- **Code:** `index.html`; `pages/` login, register, dashboard, explore,
  my-learning, profile, admin; `css/` five layers; `js/` config, supabase,
  utils, auth, navigation, app, admin; `sql/` schema, policies, seed;
  `vercel.json`, `.vercelignore`.
- **Supabase:** project created, ref `vltbhkerasdfocpuhfoc`, URL
  `https://vltbhkerasdfocpuhfoc.supabase.co`, publishable key wired into
  `js/config.js`. **The SQL has not been run yet** — no tables exist, so every
  page past login will error until it is applied.
- **Verification:** JS parses, every href/src resolves, every `id` the JS looks
  up exists, no undefined CSS token. Nothing has been exercised in a browser:
  this session had no browser tool, and starting a local web server was denied
  by the permission classifier.
- **Vercel:** live at `https://orbita-five-ecru.vercel.app`, auto-deploying
  from `main`. `.vercelignore` keeps `sql/`, `design-reference/` and the
  project docs out of the deployment. Supabase Auth Site URL / Redirect URLs
  must point at this domain for signup confirmation links to work.
- **Working tree:** the files above plus `design-reference/`, `prompt.md`,
  `project.md`, `CLAUDE.md`, `.gitignore`. `awesome-design-md/` is a cloned
  upstream reference repo and is gitignored.

## 13. Decisions

- **2026-12-12** — Design language: blend Notion + Zapier + Todoist from
  awesome-design-md. _Why:_ warm and human; deliberately avoids the AI-generated
  look the user wants to stay away from. Files copied to `design-reference/`.
- **2026-12-12** — `awesome-design-md/` kept locally as reference but gitignored,
  since it is a separate upstream repository.
- **2026-12-12** — `project.md` is the canonical session contract; `prompt.md`
  stays frozen as the original spec. `CLAUDE.md` only points here.
- **2026-12-12** — Repo is renamed `ORBITA-` -> `ORBITA` (drop the trailing
  hyphen). Rename happens in GitHub settings, then `origin` is updated locally.
  GitHub redirects the old URL, so existing clones keep working.

- **2026-12-12** — Multi-page app, not a single-page app: each screen is its own
  HTML file under `pages/`, and `js/app.js` dispatches on `body[data-page]`.
  _Why:_ matches the structure the spec prescribes and needs no router.
- **2026-12-12** — Brand: warm paper canvas (`#faf8f5`), one accent — orbit blue
  `#2e5b8a` — and Georgia-family serif headings over a system sans body.
  _Why:_ the warm, human register asked for, and it avoids the fonts and colours
  that read as AI-generated (Inter/Geist, violet gradients, glassmorphism).
  _How to apply:_ never hard-code a colour or font; add a token to
  `css/variables.css` instead. One accent per screen.
- **2026-12-12** — Lesson rows require enrolment to read at all, not just their
  attachments. _Why:_ `lessons.content` holds the material and RLS cannot hide a
  single column. The catalogue therefore previews courses and module titles
  only.
- **2026-12-12** — `questions` and `question_options` are admin-only; students
  get no direct read. _Why:_ they carry the correct answers. _How to apply:_
  Phase 4 must add SECURITY DEFINER functions to serve answer-stripped
  questions, grade a submission server-side, write the score, and reveal
  answers only after `submitted_at` is set. Students never insert or update
  `exercise_attempts`.
- **2026-12-12** — Added `vocabulary_progress`, which the spec's table list
  omits. _Why:_ the required Learned / Unlearned flashcard state has nowhere
  else to live.
- **2026-12-12** — A `guard_profile_privileges` trigger blocks anyone but an
  admin from changing `role` or `status`. _Why:_ RLS is row-level, so an
  update policy that lets students edit their own profile would otherwise let
  them promote themselves. _How to apply:_ the guard only fires when
  `auth.uid()` is non-null, so the SQL editor and service_role can still
  appoint the first administrator; anon cannot abuse the gap because it holds
  no table privileges.
- **2026-12-12** — Database text never reaches `innerHTML`. `utils.el` sets
  `textContent`, and lesson prose renders through `renderParagraphs`.
  _Why:_ admin-authored content would otherwise be a stored-XSS path.
- **2026-12-12** — supabase-js loads as an ES module from a pinned jsDelivr
  build. _Why:_ no bundler, and the spec forbids frameworks. _How to apply:_
  Phase 5 must vendor it into `assets/` so the service worker can cache the
  whole app shell.

- **2026-12-12** — Administration is one page, `pages/admin.html`, whose views
  are switched by URL hash in `js/admin.js` (`#courses`, `#course/<id>`,
  `#lesson/<id>`, `#levels`, `#students`, `#overview`). _Why:_ the editor is
  deeply nested, and hash views keep back/refresh working without one HTML file
  per screen. _How to apply:_ add new admin screens as entries in `VIEWS`;
  after an edit call `refresh()` (keeps scroll), not `route()`.
- **2026-12-12** — Deletes remove the database row first and the Storage files
  second, collecting paths beforehand. _Why:_ cascades do not reach Storage,
  and this order fails safe — a stranded file is invisible, a row pointing at a
  missing file is not.
- **2026-12-12** — New lessons are created as drafts. _Why:_ a half-written
  lesson must never appear inside an already published course.
- **2026-12-12** — Uploads normalise legacy audio MIME names (`audio/x-m4a`,
  `audio/mp3`, `audio/x-wav`) before sending. _Why:_ browsers report them for
  common files and the bucket's allow-list would otherwise reject them.
- **2026-12-12** — Levels are the fixed seven CEFR codes (CHECK constraint).
  Admins rename and describe them; creating is offered only for a code that is
  missing.

### Open questions
- UI copy language: English-only interface, or Vietnamese interface with English
  learning content? Vocabulary already carries Vietnamese meanings.

## 14. Maintaining this file

- Scope or stack change → edit the relevant section and log it in §13.
- Phase completed → tick it in §11 and update §12.
- Non-obvious choice made → add it to §13 with a short _Why_.
- Keep this file the single source of truth. Never let it drift from reality; a
  stale `project.md` is worse than none.
