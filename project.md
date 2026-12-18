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
  confetti unless explicitly approved. _Approved 2026-12-12 (see §13):_ XP,
  streaks, daily goal, daily missions, personal Orbit levels, badges and
  milestone celebrations, all computed from real activity. Leaderboards stay
  out (they are social).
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

**Current identity (2026-12-12, user's choice):** warm neutral canvas
`#f8f8f5`, near-black ink `#20231f`, one sage accent `#526b5d`, Manrope
headings over Inter body (self-hosted), light and dark themes. Every colour,
font, radius and shadow is a token in `css/variables.css`; nothing else
hard-codes one. One accent per screen.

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

**CEFR curriculum (migration 004, §13):** the `courses` and `course_modules`
tables are shown to everyone as **Chapter** and **Topic** — no new tables, a
UI rename plus a topic `subject` and a per-lesson `skill`. A student picks a
current CEFR level in a level picker; `curriculum_path()` then lists that
level's chapters and auto-enrols the student in each one as it unlocks. A
topic unlocks when the one before it is complete: its final assessment
(`course_modules.assessment_exercise_id`) passed, or, if it has none, every
lesson in it done. The default lesson sequence a chapter's topic follows is
Vocabulary Intro, Vocabulary Practice, Grammar in Context, Listening,
Reading, Speaking, Writing, Review & Assessment (`js/config.js` `SKILLS`);
admins can reorder or depart from it per topic. Explore hosts the path above
the existing catalogue; My Learning shows progress by skill.

## 7. Feature scope

**Courses** — title, description, CEFR level, cover image, learning objectives,
estimated duration, modules, publication status. Students browse published
courses and enroll.

**Lessons** — title, description, text content, images, PDF and audio
attachments, vocabulary, grammar, exercises. Previous/Next navigation. Admin can
reorder lessons and modules.

**Vocabulary** — word or phrase, phonetic transcription, pronunciation, part of
speech, English definition, Vietnamese meaning, example sentence, level, lesson.
Anki-style flashcards with spaced repetition (approved change, see §13):
decks per lesson / course / everything, Again / Hard / Good / Easy.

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

**Practise wrong answers and weak skills** (approved 2026-12-18, §13) — on
the result of the student's own attempt, "Luyện lại N câu sai" replays only
the wrong questions one at a time (`js/retry.js`), checking each on the
device (`js/grading.js`, which mirrors `normalize_answer()` in SQL) and
explaining it; rounds repeat until all are right. It is practice only: no
score, no attempt used, no XP, nothing sent to the server (the student
already holds the correct answers from the review). My Learning gets "Điểm
bài tập theo kỹ năng" (`js/skills.js`): the average of the latest attempt of
each exercise, grouped by the lesson's skill, weakest first, with a note for
skills under 70%; it needs migration 004 and is left out without it.

**Student dashboard** — time-of-day greeting with the orbit avatar and a
daily line of encouragement, streak pill in the header, today's goal ring
(daily XP against the student's goal), Continue Learning plus tiles for
cards due and unfinished exercises, four daily missions, the streak card with
this week, recently studied words, current courses, recently accessed
lessons, completed lessons, latest exam results. Every number comes from real
records (`learning_stats()`); without migration 003 the reward sections are
left out and the rest works as before.

**Rewards** (approved, §13) — XP (lesson 20 once, exercise 10 + score/10
on the first submission of the day, new card 2, review 1, mission bonuses),
daily goal (10/20/30/50, set in Profile), streak (any day with XP), Orbit
levels (level n from 25·n·(n−1) XP), 12 badges, celebration sheet for
milestones, toasts for the rest. My Learning shows the orbit card, the
weekly goal (5 goal days) and achievements. Flashcard sessions end on a
summary with the XP earned; exercises go one question at a time and the
result shows the XP earned.

**Speaking and writing practice** (migration 004, §13) — `practice_tasks`:
an admin prompt with an optional model audio (repeat/speaking) and a model
answer, attached to a lesson. Students answer (recording stays in the page
as a blob URL; writing drafts live in `localStorage`), reveal the model
answer, and rate themselves Needs practice / Getting there / Confident
(also `localStorage`, per device). Nothing a student produces is uploaded or
stored for admin review — self-assessment only, by design.

**Admin dashboard** — separate interface.
_Overview:_ total students, courses, lessons, recent activity.
_Content:_ levels, courses, modules, lessons, materials, vocabulary, grammar,
exercises and tests — full CRUD.
_Students:_ list, account status, enrollments, progress, exam results.
Admin uploads files straight to Supabase Storage and links them to lessons.
_Bulk tools_ (approved 2026-12-18, §13): vocabulary into a lesson and
questions into an exercise from a pasted table or CSV file (`js/csv.js`
parses and validates, `js/admin-import.js` previews and writes; nothing is
written until the admin confirms the preview, and every bad row is named by
line; existing words are skipped so a re-import adds no duplicates); "Duplicate
lesson" (`js/admin-copy.js`: draft copy with vocabulary, grammar, practice
tasks, exercises and questions, without files or audio, rolled back on
failure); "View as student" opens the lesson reader on the same lesson.

## 8. Database

Supabase PostgreSQL. Core tables:

- **Users** — `profiles` (Supabase Auth owns registration, login, sessions)
- **Structure** — `levels`, `courses`, `course_modules`, `lessons`,
  `course_enrollments`
- **Content** — `lesson_attachments`, `vocabulary`, `grammar_topics`
- **Assessment** — `exercises`, `questions`, `question_options`,
  `exercise_attempts`, `exercise_answers`
- **Progress** — `lesson_progress`, `bookmarks`, `vocabulary_progress`,
  `learning_activity` (append-only XP log, written only by triggers and
  `log_study_time`; migration 003)
- **Curriculum** (migration 004) — `practice_tasks` (speaking/writing
  prompts per lesson); new columns `profiles.current_level_id`,
  `course_modules.subject`, `course_modules.assessment_exercise_id`,
  `lessons.skill`, `vocabulary.example_vi`, `vocabulary.collocations`

Rules: UUID primary keys; explicit foreign keys; indexes on lookup and FK
columns; CHECK constraints where values are enumerable; `created_at` and
`updated_at` on every table; deliberate cascade behavior. No duplicated or
redundant columns. Files live in Supabase Storage — PostgreSQL stores only
metadata and storage paths.

SQL lives in `sql/`, kept in sync with the real Supabase project, and is run in
this order: `schema.sql`, `policies.sql`, `seed.sql`, `functions.sql`. Every
file is safe to re-run. `sql/migrations/` holds changes for a database created
before them (a fresh install already gets them from `schema.sql`). `functions.sql` holds the student-facing RPCs:
`course_outline`, `course_lesson_counts` (catalogue lesson counts; also
migration 002) and the assessment API (`exercise_overview`,
`start_exercise_attempt`, `submit_exercise_attempt`, `attempt_review`) and
the rewards API (`learning_stats`, `daily_missions`, `log_study_time`, plus
the logging triggers; also migration 003), and the curriculum API
(`curriculum_path`, internal `curriculum_topics`; also migration 004).
Migration 005 is data only: Vietnamese level names, replacing the English
defaults but never an administrator's own wording.

## 9. UI/UX

**Language** — the interface is Vietnamese (`<html lang="vi">`, dates and
times in `vi-VN`); the English learning content (lesson text, words,
phonetics, grammar, questions, model answers) is shown as authored and marked
`lang="en"`. The slogan "Your knowledge. Your orbit." stays English as part of
the brand. Admin screens are Vietnamese too. Server error messages are
translated in `js/supabase.js` (`SERVER_MESSAGES`), so SQL needs no change.

Mobile is the highest priority. The result must feel like a real mobile app, not
a desktop site squeezed onto a phone.

**Student navigation** — fixed bottom bar, four sections: Home, Explore,
My Learning, Profile.

**Admin navigation** — separate navigation covering all management functions.

**Mobile** — single-column where appropriate, touch-friendly targets, comfortable
spacing, readable type, full-width learning content, responsive course cards,
simple lesson navigation, correctly sized inputs.

**Tablet and desktop** — no website layout. Above 36rem (576 px) every page,
admin included, sits in one centred phone-width column (`--app-max`, 480 px)
on the `--frame-backdrop` colour, with the same header, bottom tab bar and
bottom sheets as on a phone. Fixed bars align to the column through
`--frame-inset`. Page changes cross-fade there instead of sliding (see §13).

**App behaviour** — no double-tap zoom delay, bars and controls are not
text-selectable and suppress the long-press link preview (lesson text stays
selectable), light haptics on rating a card and submitting an exercise,
pull to refresh on the four tab screens when installed, an install card in
Profile, the landing page trimmed to a welcome screen when installed, and
iOS launch screens for every current iPhone and iPad size.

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
- [~] **Phase 2 — Content management.** `js/admin.js` + `admin-kit.js`,
      `admin-content.js`, `admin-exercises.js`: level editing, course CRUD
      with cover upload, module and lesson CRUD with reordering, lesson content,
      files (image, PDF, audio + transcript), vocabulary with pronunciation
      upload, grammar topics, exercise and test authoring (all five question
      types, publish blocked while a question is incomplete), per-exercise
      results, student detail. Cascading deletes clean Storage.
- [~] **Phase 3 — Learning experience.** Catalogue with level filter,
      course page with outline and enrolment, lesson reader (text, signed
      images/audio/PDF, transcripts, vocabulary with pronunciation, grammar,
      practice list, mark complete, bookmark, previous/next), vocabulary
      Anki-style flashcards (deck overview, study session, SM-2 scheduling
      in `js/srs.js`) per lesson / course / everything. CEFR curriculum
      layer on top (`js/path.js`, `js/practice.js`, migration 004): the
      learning path on Explore, speaking/writing practice tasks in the
      lesson reader, per-skill progress in My Learning.
- [~] **Phase 4 — Assessment and progress.** Exercise intro, timed and
      untimed attempts with resume, server-side grading, result and full
      review; Home (continue, courses, recent, completed, latest results) and
      My Learning (courses, flashcards, bookmarks). Rewards layer (XP,
      goal, missions, streak, orbits, badges) on top, migration 003.
- [~] **Phase 5 — PWA and deployment.** Manifest, service worker with
      offline fallback and update prompt, icons, vendored supabase-js, CSP.
      Phases 2–5 are code-complete; all four await the single browser test
      pass in §12.

### Target structure

```
index.html  offline.html  manifest.json  service-worker.js  vercel.json
assets/  icons/ (generated)  vendor/supabase-js-<version>.js
css/     reset.css variables.css global.css components.css responsive.css
js/      head.js (classic, render-blocking) app.js entry.js pwa.js native.js
         config.js supabase.js auth.js navigation.js ui.js preferences.js
         utils.js srs.js progress.js home.js gamify.js courses.js lessons.js vocabulary.js
         exercises.js profile.js path.js practice.js admin.js admin-kit.js
         admin-content.js admin-exercises.js
pages/   login.html register.html dashboard.html explore.html my-learning.html
         course.html lesson.html vocabulary.html exercise.html profile.html
         admin.html
sql/     schema.sql policies.sql seed.sql functions.sql, migrations/
tools/   make-icons.mjs, README.md (vendoring steps). Not deployed.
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

_Last updated: 2026-12-18_

- **Dead CSS removed (2026-12-18):** six rules that no markup or script used any more
  (`.skeleton--text`, `.attachment__main`, `.card__title--link`, `.card__action`,
  `.app-main--flush`, `.full-width`). A scan of every class in `css/` against `js/`
  and the HTML found nothing else unused (the rest are built from template
  strings such as `toast--${kind}`). Service worker v15.
- **Browser check with a mocked Supabase (2026-12-18, now `tests/`, was a scratch harness, not in
  the repo):** Edge driven by playwright-core at 390 px, the Supabase REST,
  auth and RPC calls answered from fixtures, the real CSP header applied.
  20 screens (student, admin, signed-out) plus the flows flashcard session,
  exercise attempt → submit → result, lesson complete, topic and level sheets,
  sign-out and delete confirmations, admin lesson editors: no console error,
  no CSP violation, no horizontal overflow, no English left outside lesson
  content. It found and fixed three layout bugs that predate the translation:
  the path's first stop overlapped its chapter header (`ol[role=list]` in
  `reset.css` beat `.path-track`'s padding), the exercise facts grid lost its
  bottom margin (`.facts` reset beat `.section`), and long admin placeholders
  were cut off. Request counts per screen were also checked (no redundant
  queries) and every control has an accessible name; the only touch target
  under 40 px was the login/register/forgot footer link, now padded to 44 px.
  Still not covered: real data, real audio/images, real devices,
  installed-PWA behaviour.
- **Vietnamese interface pass (2026-12-18, user's answer to the open
  question):** every screen, student and admin, is now in Vietnamese; the
  learning content stays English (see §13). Strings were translated in place,
  with no i18n layer. Not verified in a real browser; checked so far: every
  module parses, a scan finds no English literal left in `js/` outside the
  intended ones (brand slogan, API values), and the static pages render
  Vietnamese correctly in headless Edge. The Vietnamese font subsets of Inter and Manrope are now preloaded on every page
  and precached (the interface uses them everywhere; before, they were fetched
  late and were missing offline). Service worker v10. Code tidy-up afterwards, no behaviour change: shared
  helpers `fold`, `scorePct`, `byOrder`, `chevron` in `js/utils.js`,
  `presentDialog` in `js/ui.js`, one `levelChip`, one audio-upload control for
  words and speaking tasks, the dead `APP` export removed. Lighthouse (mobile, deployed landing page, 2026-12-18): performance 99,
  accessibility 100, best practices 100, SEO 92. Two follow-ups: a valid
  `robots.txt` (the SEO miss), and `js/entry.js` now loads supabase-js only when
  localStorage holds a saved session, so a signed-out visitor no longer
  downloads 60 KB to learn they are signed out. `curriculumReady()` remembers a yes in `sessionStorage`, removing a serial
  request before every lesson, flashcard and admin page. Not done on purpose: merging
  the five CSS files (no build step by design; 250 ms estimated). One fix: search
  now folds `đ` to `d` ("da nang" finds "Đà Nẵng"). Optional
  `sql/migrations/005_vietnamese_levels.sql` renames the seven seeded levels
  (not yet run by the user; the app works without it, level names just stay
  English until it is).

- **Migration 004 applied** (user, 2026-12-16) and verified from outside:
  `curriculum_path` and `practice_tasks` both exist and refuse the anon role
  (`42501 permission denied`, not a missing-function/-relation error), as
  intended. The CEFR curriculum checklist item 14 below is ready to test.
- **CEFR curriculum pass (2026-12-16, user's second brief):** migration 004
  (`practice_tasks`, the new columns in §8, `curriculum_path`); `js/path.js`
  (the learning path: level picker, chapter/topic trail, topic sheet),
  `js/practice.js` (speaking/writing tasks, self-rating), admin tooling for
  both (chapter/topic renaming, the standard-sequence button, the task
  editor with audio upload, the Vietnamese example and collocations fields).
  Explore now opens on the path with the catalogue below it; My Learning
  gained a Skills card. Degrades gracefully before migration 004 is run:
  `curriculumReady()` gates every new column and RPC, so the app works
  exactly as before until then. Tested in PGlite on both fresh and upgrade
  paths; jsdom harness covers the path (level picker, chapter/topic states,
  topic sheet, level switch), the pre-004 fallback, lesson practice tasks
  and the My Learning skills card; width × theme audit clean; light and
  dark screenshots checked; admin smoke test covers the task editor and the
  vocabulary extras. Service worker v8.
- **Migration 003 applied** (user, 2026-12-12) and verified from outside:
  `learning_stats`, `daily_missions`, `log_study_time` and the
  `learning_activity` table exist and refuse the anon role, as intended.
  The rewards checklist item 13 below is ready to test.
- **Rewards pass (2026-12-12, user's post-login brief):** `js/gamify.js`
  (stats, rewards, celebration, study-time tracking, ring/comet/week
  pieces), `js/home.js` (new Home), My Learning progress sections, Profile
  orbit avatar and daily goal, flashcard session progress / turn / summary,
  exercise stepper with animated result and XP, lesson-complete pop.
  Migration 003 tested in PGlite on both fresh and upgrade paths; jsdom
  harness 151 checks; width × theme audit clean; light and dark
  screenshots checked. Service worker v7.
- **Phase:** 1 done and verified. 2–5 code-complete and committed; none of
  them has been exercised in a real browser yet. The user asked for one test
  pass at the end (see §13), so that pass is the next step.
- **Before testing:** `sql/functions.sql` and
  `sql/migrations/001_flashcard_scheduling.sql` have both been run (user,
  2026-12-12).
- **Phone-app pass (2026-12-12, user: "thiên về ứng dụng điện thoại hơn là
  web"):** desktop sidebar removed; wide screens show the centred app column;
  app behaviour items in §9 (`js/native.js`). Width × theme audit clean;
  pull to refresh checked with real touch events. Service worker v6 (v6: iOS launch screens).
- **Premium UI pass (2026-12-12, user's master brief):** sage palette,
  Manrope + Inter, dark mode, landing page, password reset, confirmation
  sheet, search, expandable outline, vocabulary highlighting; see §13.
  Verified by the width × theme audit and screenshots. Service worker v4.
- **UI polish pass (2026-12-12, user request):** cross-document page
  transitions, grouped lists, level-coloured cover art, numbered course
  outline, header bookmark, tinted flashcard rating buttons, exercise score
  ring, scroll-aware header, press feedback. Mobile first; checked in
  headless Edge screenshots at 390×844 and 1280×820 against the mocked
  Supabase.
- **Browser test checklist** (admin account plus one student account):
  1. Admin: create a course with cover, two modules, three lessons; publish
     the course and two lessons; add text, an image, a PDF, an MP3 with
     transcript; add vocabulary (one with pronunciation audio) and a grammar
     topic; create an exercise with all five question types and a timed test;
     try publishing with an incomplete question (must be refused), then fix
     and publish.
  2. Student: Explore filter chips; open the course (outline visible, lessons
     not clickable); enrol (lands on lesson 1).
  3. Lesson: image, audio, PDF and transcript open; pronunciation plays;
     the bookmark icon (top right) fills in and out; mark complete; Next/Previous; the draft lesson never
     appears.
  4. Flashcards from the lesson, the course page and My Learning: deck shows
     New / Learning / To review; Study now; Show answer (or Space); the four
     buttons show their intervals (new card: 1m 6m 10m 4d); Again brings the
     card back within the session; reload keeps the schedule; finished deck
     says when the next card is due; My Learning shows "N due today".
  5. Exercise: start, answer some, reload mid-way (answers restored), submit
     with blanks (confirmation), result + review show correct answers and
     explanations; attempts list; max attempts respected.
  6. Timed test: let it run out on a short limit; it submits by itself.
  7. Home and My Learning reflect progress, recent lessons, results,
     bookmarks; admin student detail and exercise results show the attempt;
     admin can open the attempt review.
  8. PWA: Lighthouse / DevTools Application tab shows manifest, icons and an
     active service worker; install to home screen on a phone; offline shows
     the offline banner and `offline.html` for an uncached page; deploying a
     change shows "A new version of ORBITA is ready".
  9. DevTools console is free of CSP violations on every page.
  11. New in the premium pass: landing page when signed out; Forgot
      password → email → reset page → sign in; show-password eye; Profile →
      Appearance (System / Light / Dark) switches instantly and survives a
      reload with no white flash; Explore search; course modules expand and
      collapse; exercise Submit opens a bottom sheet; admin delete asks in a
      sheet with Cancel focused.
  10. Transitions: in Chrome/Edge 126+ or Safari 18.2+, tapping between the
      four tabs cross-fades, opening a course or lesson slides forward, Back
      slides back; header and nav stay put. Other browsers get a short
      fade-up. With "reduce motion" on, nothing moves.
  13. Rewards (after migration 003): Home shows the goal ring, missions,
      streak week and the streak pill; finishing a lesson pops the button and
      adds 20 XP; a flashcard session ends on "Session complete" with the XP
      earned; an exercise goes one question at a time (dots jump, Enter moves
      on) and the result shows "+N XP"; a 3-day streak or a new badge opens
      the celebration sheet once; Profile → Daily goal changes the ring on
      Home; My Learning shows the orbit, weekly goal and achievements. With
      "reduce motion" on, nothing animates.
  12. Phone-app pass: on a computer every page is a centred phone column
      with the tab bar at its foot and sheets rising inside it; Profile →
      Get the app shows Install (Chrome/Edge/Android) or the two Safari steps
      (iPhone/iPad) and disappears once installed; in the installed app,
      pulling Home down from the top reloads it, while a lesson does not.
      On an iPhone, add ORBITA to the Home Screen (after this deploy; an
      earlier install keeps its old blank start) and open it: the sage mark
      on cream appears while it loads, on a dark background in Dark Mode.
  14. CEFR curriculum (after migration 004): on Explore, pick a level — the
      path appears with its chapters and a winding trail of topic stops;
      the current stop is flagged and scrolled into view; a locked topic's
      sheet explains why and has no lesson links; finishing a topic's
      lessons and passing its final assessment opens the next one and, at a
      chapter's end, enrols the student in the next chapter automatically;
      "Change level" switches the path without losing progress in either
      level. A lesson shows its skill pill, a Vietnamese example and
      collocations on new words, and a "Speak and write" section if the
      admin added tasks: recording and the model answer work, a writing
      draft survives a reload, and the three self-rating buttons remember
      the choice. My Learning shows the Skills card. In admin, add the
      standard 8-lesson sequence to an empty topic, pick a topic's final
      assessment, and add a speaking/writing task with model audio.
  15. Vietnamese interface (after this deploy): sign in, Home, Explore, a
      lesson, flashcards, an exercise and its result, My Learning, Profile and
      the admin screens read as Vietnamese with no English left over, and
      nothing is cut off or overflows at 360 px (long words wrap in buttons,
      the four rating buttons, the bottom bar, the week strip). Dates read
      "18 thg 12, 2026"; flashcard intervals read "10 ph", "4 ng". After
      migration 005 the level names are Vietnamese (Sơ cấp, Cơ bản, …). Errors
      from the server (wrong password, attempts used up, …) show in
      Vietnamese. Lesson text, words and questions are in English and the
      page marks them `lang="en"`.
  17. Wrong-answer practice and skill scores (after this deploy): finish an
      exercise with at least one mistake; the result shows "Luyện lại N câu
      sai". Answer wrong, see the right answer and explanation, redo; answer
      right, finish, "Về kết quả". Check the attempt count and XP did not
      change. My Learning shows "Điểm bài tập theo kỹ năng" with the weakest
      skill first (needs migration 004).
  16. Offline flashcards and admin bulk tools (after this deploy). Open a
      flashcard deck online once, then switch the phone to airplane mode and
      reopen the installed app: Home offers "Ôn thẻ ghi nhớ đã lưu"; the deck
      opens with a note that it is the copy on the device; study a few
      cards (intervals shown, the session ends with the "saved on the
      device" note). Turn the network back on: within a few seconds the cards
      are sent (Home XP and the deck's due dates update). A deck never opened
      online says so instead of failing. Signing out online clears the saved
      decks. In admin: import a CSV of words into a lesson (preview lists bad
      lines, nothing written until "Nhập"), import questions into an
      exercise, duplicate a lesson (draft copy, no files), and "Xem như học
      viên" opens the lesson reader.
- **Repo:** branch `main` tracks `origin/main` at
  `https://github.com/s1gnuh/ORBITA-.git`. The rename to `ORBITA` is still
  pending in GitHub settings (no `gh` CLI here).
- **Supabase:** ref `vltbhkerasdfocpuhfoc`, URL
  `https://vltbhkerasdfocpuhfoc.supabase.co`, publishable key in
  `js/config.js`. schema, policies, seed, `functions.sql` and migrations
  001, 002 and 003 applied; first admin promoted. Migration 002 verified
  2026-12-12: `course_lesson_counts` exists and refuses the anon role, as
  intended. The user reported the Auth Redirect URL
  `https://orbita-five-ecru.vercel.app/pages/reset-password.html` as added
  (2026-12-12); it cannot be checked from outside the dashboard, so the
  Forgot password test in item 11 below confirms it.
- **Vercel:** `https://orbita-five-ecru.vercel.app`, auto-deploys from
  `main`. `.vercelignore` keeps `sql/`, `tools/`, `design-reference/` and
  the project docs out. Supabase Auth Site URL / Redirect URLs must point at
  this domain.
- **Verification done without a browser:** every module parses; every import
  is exported by its target; no unused imports or dead exports; every `#id`
  the JS reads exists; every href/src resolves; the service-worker precache
  list matches the files on disk; no undefined CSS token; no inline script,
  style or handler (CSP). The page modules were also run under jsdom against
  a mocked Supabase (scratch harness, not in the repo): catalogue, course
  (enrolled and not), lesson, flashcards (lesson and course scope), exercise
  start → answer → submit → review, review by attempt id, Home, My Learning,
  Profile, and every admin view all render and behave as expected. That
  harness caught and fixed one real bug (flashcard arrow keys).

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
- **2026-12-12** — _(Superseded the same day by the sage / Manrope + Inter
  identity below.)_ Brand: warm paper canvas (`#faf8f5`), one accent — orbit blue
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
- **2026-12-12** — supabase-js is vendored as one bundled ES module,
  `assets/vendor/supabase-js-2.120.0.js` (built with esbuild outside the
  repo, steps in `tools/README.md`). _Why:_ served from our origin it is
  precached with the shell and allowed by `script-src 'self'`; a CDN import
  would need a CSP exception and fail offline. _How to apply:_ `/assets/` is
  cached as immutable, so an update needs a new file name, a new import path
  in `js/supabase.js`, and a new `PRECACHE` entry + `VERSION` bump.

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

- **2026-12-12** — The user lifted the per-phase test gate: Phases 3–5 are
  built back to back and tested together at the end. _Why:_ the user prefers
  one test pass over stopping after each phase. _How to apply:_ keep running
  every check that does not need a browser, and record what still needs a
  manual test in §12.

- **2026-12-12** — Student assessment runs only through the RPCs in
  `sql/functions.sql`. Questions arrive answer-stripped (matching targets
  shuffled per question), grading is server-side, and the review with correct
  answers is returned only once `submitted_at` is set. Answers submitted more
  than two minutes after a timed attempt's deadline are discarded; an expired
  open attempt is closed when the next one starts. Fill-in and short answers
  compare case-, space- and trailing-punctuation-insensitively against
  newline-separated accepted answers; matching earns partial credit per pair.
- **2026-12-12** — The course outline (module and lesson titles) comes from
  `course_outline()`, a SECURITY DEFINER function, so students can preview a
  course before enrolling while `lessons` rows stay enrolment-only.
- **2026-12-12** — Progress is derived, never stored as a number: a course's
  percentage is completed published lessons over published lessons.
- **2026-12-12** — Answers in progress live in `localStorage` under the
  attempt id, cleared on submit. _Why:_ a reload or closed tab must not lose
  work; the attempt itself resumes server-side.
- **2026-12-12** — Lesson, flashcard and exercise pages are focus pages:
  back button, no bottom nav (`.app-shell--focus`). Course pages keep the nav
  with Explore highlighted via `body[data-nav]`.
- **2026-12-12** — Service worker: network-first for pages, CSS and JS (so a
  deploy is never mixed with stale modules), cache-first for versioned
  `/assets/`, nothing cross-origin (Supabase data and signed media are never
  cached). A new worker waits for the user to accept the update banner, so an
  exercise in progress is never reloaded underneath them.
- **2026-12-12** — CSP: `default-src 'self'`; scripts and styles self only;
  images, media and connections additionally to the Supabase project origin.
  Inline `<script>`/`<style>` are therefore not allowed anywhere: the index
  redirect moved to `js/entry.js`, the profile styles to `components.css`.

- **2026-12-12** — Flashcards follow Anki (user request) instead of the
  spec's Learned / Unlearned toggle. SM-2 with Anki's defaults: learning
  steps 1 m and 10 m, graduate at 1 day (Easy 4), starting ease 250%,
  Hard x1.2, Easy bonus x1.3, lapse → 10 m relearning step and ease −20%,
  20 new cards a day counted across all decks. Scheduling runs in the browser
  (`js/srs.js`, pure functions) and is stored per word in
  `vocabulary_progress`. _Why client-side:_ it is the student's own study
  schedule; tampering only hurts themselves, unlike scores. `is_learned` is
  kept and means "graduated to review".

- **2026-12-12** — The project is released under the MIT License
  (`LICENSE`, copyright holder: the GitHub account `s1gnuh`). The vendored
  supabase-js keeps its own MIT notice.

- **2026-12-12** — Page transitions use the browser's cross-document View
  Transitions (`@view-transition { navigation: auto }`) instead of turning
  the MPA into a SPA. `js/head.js` (was `transitions.js`) is a tiny classic script loaded
  with `blocking="render"` in every page's head; on `pagereveal` it tags
  the transition as tab, forward or back so the CSS picks the animation.
  Header and nav carry `view-transition-name` so they do not move.
  _Why:_ smooth native-app feel with no router, no framework and no change
  to the CSP; unsupported browsers simply get a fade-up of the main column,
  and `prefers-reduced-motion` turns all motion off.

- **2026-12-12** — Visual polish within the brand rules: softer warm
  shadows (`--shadow-*` tokens), 48 px controls, grouped lists instead of
  separate bordered rows, cover art drawn in the level's colour (with the
  orbit mark) for courses without a cover image, lesson bookmark moved to
  a header icon. Every new colour, shadow and radius is a token in
  `variables.css`; still no gradients, glass or neon.

- **2026-12-12** — Premium UI pass from the user's master UI/UX brief. The
  user chose, when asked: **sage accent** (`#526b5d`, canvas `#f8f8f5`, ink
  `#20231f`), **Manrope headings + Inter body**, and to **keep Anki
  flashcards** (the brief's Learned / Unlearned toggle was declined).
  Fonts are self-hosted variable woff2 in `assets/fonts` (Latin, Latin
  Extended for IPA, Vietnamese; split by unicode-range), so the CSP stays
  `font-src 'self'`. Icons were redrawn in sage and moved to
  `assets/brand/`, because `/assets/` is cached immutable for a year and the
  old blue files would otherwise linger. Secondary text and danger were
  darkened slightly from the brief so every text pair passes WCAG AA; form
  controls use `--border-input` for 3:1 against the surface.

- **2026-12-12** — Dark mode added (was out of MVP scope; the brief asks for
  it). Light / dark / system is a device preference in localStorage, applied
  to `html[data-theme]` by `js/head.js` before first paint; one override
  block in `variables.css`. The new-cards-per-day limit (10/20/30/50,
  default 20) is a device preference too (`js/preferences.js`).
  _Why device, not account:_ display and pacing settings, no schema change.

- **2026-12-12** — Added from the brief: landing page at `index.html`
  (signed-in visitors still go straight to Home), password reset by email
  (`forgot-password.html` / `reset-password.html`; the reply never reveals
  whether an address is registered), show-password toggle, inline field
  errors with `aria-invalid`, a shared confirmation sheet (`js/ui.js`,
  native `<dialog>` bottom sheet; centred on desktop until the phone-app
  pass below) replacing
  every `window.confirm`, toasts, catalogue search (debounced, accent-
  insensitive) and lesson counts (`course_lesson_counts`, migration 002,
  degrades to no count), expandable course modules with an *Up next*
  lesson, lesson vocabulary highlighted in the reading text and linked to its
  card, tap-to-turn flashcards, a quiz progress bar with answered ticks, and
  admin list filters. Not added: course categories (no such data), locked
  lessons (no prerequisite rules exist), a custom audio player (native
  controls are accessible and themed via `color-scheme`).

- **2026-12-12** — QA for this pass: an automated Playwright audit loads every
  screen at 320, 375, 390, 430, 768, 1024 and 1440 px in light and dark
  theme and fails on horizontal overflow, elements past the viewport edge or
  script errors; it also lists touch targets under 44 px at 390 px. Final run:
  no problems. Compact controls get an invisible 44 px hit area.

- **2026-12-12** — Phone app over website (user's request; user chose the
  centred column over keeping the sidebar). Wide screens show the phone
  layout in a 480 px column; the sidebar, multi-column card grids and the
  centred dialog are gone. _Why:_ one layout to design and test, and ORBITA
  reads as the same app everywhere. In the column the page change is a
  cross-fade, because a sideways push would move the column edge too.
  Native-feel additions (all real behaviour, nothing simulated): install
  card using the browser's own install offer (the automatic mini-infobar is
  suppressed in favour of it) or Safari's Add to Home Screen steps;
  pull to refresh only in the installed app and only on the tab screens, so
  a pull can never discard a lesson or an exercise in progress; haptics are
  Android-only by platform and skipped under reduced motion. Not done:
  orientation lock beyond the manifest's `portrait`.

- **2026-12-12** — iOS launch screens added (user request). 22 portrait
  device sizes (iPhone SE 1st gen to iPhone 17 Pro Max and iPhone Air, iPad
  mini to iPad Pro 13" M4) × light/dark by the phone's appearance setting =
  44 PNGs in `assets/brand/splash/`, the mark centred on `--canvas`.
  `tools/make-icons.mjs` draws them and rewrites the `<link
  rel="apple-touch-startup-image">` block between the
  `ios-launch-screens` markers in every page; never edit that block by hand.
  _Why every page:_ iOS reads the links from whichever page is added to the
  Home Screen. Not precached (852 KB, only read at install). Landscape is
  left out; an iPad held sideways shows the plain background colour. The
  splash follows the phone's appearance, not the in-app theme choice,
  because iOS picks it before any page code runs. A new device size means
  adding one row to `DEVICES` and rerunning the tool.

- **2026-12-12** — Gamification approved (user's post-login brief; user
  chose "full" over "light"). Keep the sage identity and add warm reward
  colours (orange for streaks, amber for XP, green for done); a very soft
  gradient is allowed on highlight cards only. Desktop stays the centred app
  column (the brief's sidebar was declined). XP and streaks are recorded
  server-side in a new `learning_activity` log (migration 003), written
  only by triggers on lesson completion, exercise submission and flashcard
  reviews, plus a clamped study-time RPC, so a student cannot award
  themselves XP through the normal API. _Why a log:_ the existing tables keep
  only the latest flashcard review and no study time, so daily missions
  could not be counted honestly. Built the same day: badges and reward
  events are worked out on the device (a per-device snapshot in
  localStorage, so a celebration is shown once per device); the first
  visit on a device sets the snapshot and celebrates nothing. Exercises
  became one question at a time with numbered dots (all answers stay in the
  page, so resume and the timer work as before).

- **2026-12-12** — CEFR curriculum (user's second brief, queued after
  gamification). Decisions: Course = Chapter and Module = Topic (reuse the
  tables, rename in the UI, add a topic subject and a per-lesson skill);
  the student picks a current CEFR level and chapters open by themselves
  (automatic enrolment) when unlocked; the next topic unlocks when the
  previous topic's final assessment is passed, or, if it has none, when all
  its lessons are complete; Writing and Speaking are self-assessed only
  (model answer shown, recordings stay on the device, nothing stored for
  admin review). ORBITA builds the structure and admin tooling; all
  vocabulary, passages, dialogues and audio are entered by administrators
  (no generated content).

- **2026-12-16** — CEFR curriculum, build decisions. A topic lock is
  UI-level, not an RLS rule on `lessons`/`exercises`: a locked topic's
  lessons are already reachable by direct link (same as any lesson in a
  course the student is enrolled in today), but the path and the topic
  sheet never link to them, and `curriculum_path()` reports `unlocked:
  false` so every surface agrees. _Why:_ real content gating would mean a
  second, parallel RLS model on top of enrolment, for a rule (lesson order)
  that is really a UI concern. Explore hosts the path above the existing
  catalogue, rather than a new tab, so there is one browsing screen, not
  two; the catalogue's own heading promotes itself to the page's `<h1>`
  when the path is hidden (no migration 004 yet, or no level chosen; a
  level picker takes its place first). Admin gets one button, "Add the
  standard lesson sequence", that drafts the 8 `SKILLS` lessons into an
  empty topic in one step, because typing the same 8 titles into every
  topic by hand was the realistic alternative. A topic's final assessment
  is any exercise that belongs to one of its lessons, enforced by a
  trigger, not a free-standing exercise picker, so it can never point
  outside the topic it gates.

- **2026-12-18** — Vietnamese interface, English learning content (user's
  answer to the open question). Strings were translated in place rather than
  through an i18n dictionary: the app is single-language by decision, so a
  lookup layer would be machinery with no second language to serve. _How to
  apply:_ new UI text is written in Vietnamese directly; new learning content
  carries `lang="en"`. Terms: Chapter = Chương, Topic = Chủ đề, Lesson = Bài
  học, Exercise = Bài tập, Test = Bài kiểm tra, Flashcards = Thẻ ghi nhớ,
  Streak = Chuỗi ngày, Orbit stays "Orbit", XP stays "XP". Skill labels
  (Từ vựng, Luyện từ, Ngữ pháp, Nghe, Đọc, Nói, Viết, Ôn tập) live in
  `js/config.js`; the standard-sequence button writes those Vietnamese
  titles as draft lessons. Parts of speech keep their stored English value
  and show the Vietnamese term only in the admin select. The greeting uses
  the last word of the name (Vietnamese given name). Flashcard intervals use
  ph / giờ / ng / th / năm. The slogan stays English. Levels' names are DB
  data, so they change through `sql/seed.sql` (fresh installs) and migration
  005 (existing ones).

- **2026-12-18** — Upgrade roadmap approved by the user ("do them in the
  proposed order, do not stop to ask"): (3) tests kept in the repo, (2)
  bulk CSV import and admin productivity, (1) offline flashcard review,
  (4) review-the-mistakes and weak-skill summary. Everything else proposed
  (dark mode, vocabulary notebook, content analytics, data export, push
  reminders) stays unapproved. Standing exceptions to "no build step / no
  dependencies": `tests/` has its own `package.json` (playwright-core,
  serve-handler, dev only) and is excluded from deployment by
  `.vercelignore`; the app itself is unchanged. _How to apply:_ a feature
  that reads a new table or RPC adds a fixture to `tests/support.mjs`; CI
  (`.github/workflows/tests.yml`) runs `npm test` in `tests/` on every
  push.

- **2026-12-18** — Offline flashcards design. Decks are copied to IndexedDB
  (`js/offline.js`) when opened online; offline the deck opens from that
  copy, answers go to a queue and are upserted when the connection returns
  (or at the next visit). Conflict rule: an answer is dropped if the server
  already has a later `last_reviewed_at` for that card. Only the flashcard
  deck works offline, deliberately: the rest of the app (courses, exercises,
  progress) needs the server, and exercises are graded server-side so they
  cannot be answered offline. Offline entry: Home shows a link to the saved
  decks when it cannot load. Auth offline: an expired token cannot refresh,
  so `js/auth.js` falls back to the saved session and a locally remembered
  profile for UI gating only (RLS still decides every request). `js/supabase.js`
  fails fast when `navigator.onLine` is false, because supabase-js otherwise
  retries failed reads for 7 s. Sign-out sends waiting answers first, then wipes
  the offline store (kept if the answers could not be sent). XP for offline
  cards is credited when they sync, since it is computed from the rows.
  Audio pronunciation is not available offline.

- **2026-12-18** — Practice of wrong answers is client-side on purpose. A
  server-side practice mode would need a second grading path and either
  consumes attempts or invents a non-scoring attempt type. After submission
  the review already hands the student every correct answer, so checking
  locally reveals nothing new and cannot affect a score. The shared question
  rendering moved to `js/question-ui.js`. Skill averages use only the latest
  attempt per exercise so an old low try does not weigh forever.

### Open questions
- None.

## 14. Maintaining this file

- Scope or stack change → edit the relevant section and log it in §13.
- Phase completed → tick it in §11 and update §12.
- Non-obvious choice made → add it to §13 with a short _Why_.
- Keep this file the single source of truth. Never let it drift from reality; a
  stale `project.md` is worse than none.
