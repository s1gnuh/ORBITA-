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

- [ ] **Phase 1 — Foundation.** Project structure, brand identity, mobile-first
      UI shell, Supabase connection, database schema, authentication, roles.
- [ ] **Phase 2 — Content management.** Levels, courses, modules, lessons,
      material uploads.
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

- **Phase:** none started. Next action is Phase 1 — project structure, Supabase
  config, database schema, mobile UI foundation.
- **Repo:** branch `main` tracks `origin/main` at
  `https://github.com/s1gnuh/ORBITA-.git`.
- **Commits:** `dd27b6a` gitignore + design references, `92766cc` project
  context files. Both pushed; local and remote are in sync.
- **Code:** no application code written yet.
- **Supabase:** project not created; no keys available yet.
- **Vercel:** not connected.
- **Working tree:** `design-reference/`, `prompt.md`, `project.md`, `CLAUDE.md`,
  `.gitignore`. `awesome-design-md/` is a cloned upstream reference repo and is
  gitignored.

## 13. Decisions

- **2026-12-12** — Design language: blend Notion + Zapier + Todoist from
  awesome-design-md. _Why:_ warm and human; deliberately avoids the AI-generated
  look the user wants to stay away from. Files copied to `design-reference/`.
- **2026-12-12** — `awesome-design-md/` kept locally as reference but gitignored,
  since it is a separate upstream repository.
- **2026-12-12** — `project.md` is the canonical session contract; `prompt.md`
  stays frozen as the original spec. `CLAUDE.md` only points here.

### Open questions

- Repo name is `ORBITA-` with a trailing hyphen. Rename on GitHub before the
  first push, or keep as is?
- Supabase project must be created and its URL + publishable key supplied before
  Phase 1 can finish.
- UI copy language: English-only interface, or Vietnamese interface with English
  learning content? Vocabulary already carries Vietnamese meanings.

## 14. Maintaining this file

- Scope or stack change → edit the relevant section and log it in §13.
- Phase completed → tick it in §11 and update §12.
- Non-obvious choice made → add it to §13 with a short _Why_.
- Keep this file the single source of truth. Never let it drift from reality; a
  stale `project.md` is worse than none.
