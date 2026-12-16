-- ORBITA — database schema
-- Supabase PostgreSQL. Run this before sql/policies.sql, then sql/seed.sql.
-- Safe to re-run: every object is created with IF NOT EXISTS or OR REPLACE.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Helper functions
-- ---------------------------------------------------------------------------
-- Only the table-independent one lives here. The policy helpers query tables,
-- and a `language sql` body is validated the moment it is created, so they are
-- defined further down once those tables exist.

-- Keeps updated_at honest without trusting the client.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- User management
-- ---------------------------------------------------------------------------

-- email is mirrored from auth.users because the browser client cannot query
-- auth.users, and the admin student list needs it.
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null,
  full_name   text,
  role        text not null default 'student' check (role in ('admin', 'student')),
  status      text not null default 'active'  check (status in ('active', 'suspended')),
  avatar_path text,
  -- the student's daily XP target and device time zone (migration 003)
  daily_goal_xp smallint not null default 20
                constraint profiles_daily_goal_xp_check check (daily_goal_xp in (10, 20, 30, 50)),
  time_zone   text not null default 'UTC'
                constraint profiles_time_zone_check check (char_length(time_zone) between 1 and 64),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- A profile row must exist for every account, so it is created server-side at
-- signup rather than by the client.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Learning structure: Level -> Course -> Module -> Lesson
-- ---------------------------------------------------------------------------

create table if not exists public.levels (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique
                check (code in ('Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
  name        text not null,
  description text,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.courses (
  id                uuid primary key default gen_random_uuid(),
  level_id          uuid not null references public.levels (id) on delete restrict,
  title             text not null,
  description       text,
  objectives        text,
  cover_path        text,
  estimated_minutes integer check (estimated_minutes is null or estimated_minutes > 0),
  is_published      boolean not null default false,
  sort_order        integer not null default 0,
  created_by        uuid references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create table if not exists public.course_modules (
  id          uuid primary key default gen_random_uuid(),
  course_id   uuid not null references public.courses (id) on delete cascade,
  title       text not null,
  description text,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.lessons (
  id           uuid primary key default gen_random_uuid(),
  module_id    uuid not null references public.course_modules (id) on delete cascade,
  title        text not null,
  description  text,
  content      text,
  is_published boolean not null default true,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.course_enrollments (
  id           uuid primary key default gen_random_uuid(),
  student_id   uuid not null references public.profiles (id) on delete cascade,
  course_id    uuid not null references public.courses (id) on delete cascade,
  enrolled_at  timestamptz not null default now(),
  completed_at timestamptz,
  unique (student_id, course_id)
);

-- ---------------------------------------------------------------------------
-- Learning content
-- ---------------------------------------------------------------------------

-- Files live in Supabase Storage; only metadata and the storage path are here.
create table if not exists public.lesson_attachments (
  id           uuid primary key default gen_random_uuid(),
  lesson_id    uuid not null references public.lessons (id) on delete cascade,
  kind         text not null check (kind in ('image', 'pdf', 'audio')),
  storage_path text not null,
  file_name    text,
  mime_type    text,
  size_bytes   bigint check (size_bytes is null or size_bytes >= 0),
  title        text,
  transcript   text,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now()
);

create table if not exists public.vocabulary (
  id             uuid primary key default gen_random_uuid(),
  lesson_id      uuid references public.lessons (id) on delete set null,
  level_id       uuid references public.levels (id) on delete set null,
  term           text not null,
  phonetic       text,
  audio_path     text,
  part_of_speech text,
  definition_en  text,
  meaning_vi     text,
  example        text,
  sort_order     integer not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- One row per word a student has started studying: the spaced-repetition
-- schedule for that flashcard (js/srs.js). Not in the spec's table list, but
-- the flashcard feature has nowhere else to store state. A word with no row is
-- a new card. is_learned is true once the card has graduated to review.
create table if not exists public.vocabulary_progress (
  id               uuid primary key default gen_random_uuid(),
  student_id       uuid not null references public.profiles (id) on delete cascade,
  vocabulary_id    uuid not null references public.vocabulary (id) on delete cascade,
  is_learned       boolean not null default false,
  state            text not null default 'new'
                     check (state in ('new', 'learning', 'review', 'relearning')),
  step             smallint not null default 0 check (step >= 0),
  ease             numeric(4, 2) not null default 2.50 check (ease >= 1.30),
  interval_days    integer not null default 0 check (interval_days >= 0),
  due_at           timestamptz,
  reps             integer not null default 0 check (reps >= 0),
  lapses           integer not null default 0 check (lapses >= 0),
  last_reviewed_at timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (student_id, vocabulary_id)
);

create table if not exists public.grammar_topics (
  id          uuid primary key default gen_random_uuid(),
  lesson_id   uuid references public.lessons (id) on delete set null,
  level_id    uuid references public.levels (id) on delete set null,
  title       text not null,
  explanation text,
  rules       text,
  examples    text,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Assessment
-- ---------------------------------------------------------------------------

create table if not exists public.exercises (
  id               uuid primary key default gen_random_uuid(),
  lesson_id        uuid not null references public.lessons (id) on delete cascade,
  title            text not null,
  description      text,
  kind             text not null default 'exercise' check (kind in ('exercise', 'test')),
  duration_minutes integer check (duration_minutes is null or duration_minutes > 0),
  passing_score    integer not null default 0 check (passing_score between 0 and 100),
  max_attempts     integer check (max_attempts is null or max_attempts > 0),
  is_published     boolean not null default false,
  sort_order       integer not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- correct_answer stays in this table but is never exposed to students: RLS
-- keeps questions admin-only and Phase 4 serves students through SECURITY
-- DEFINER functions that strip answers before submission.
create table if not exists public.questions (
  id          uuid primary key default gen_random_uuid(),
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  type        text not null check (type in (
                'multiple_choice', 'true_false', 'fill_blank', 'matching', 'short_answer')),
  prompt      text not null,
  explanation text,
  points      numeric(6, 2) not null default 1 check (points > 0),
  correct_answer text,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- label is the option text, or the left-hand item for matching questions.
create table if not exists public.question_options (
  id           uuid primary key default gen_random_uuid(),
  question_id  uuid not null references public.questions (id) on delete cascade,
  label        text not null,
  match_target text,
  is_correct   boolean not null default false,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now()
);

create table if not exists public.exercise_attempts (
  id           uuid primary key default gen_random_uuid(),
  exercise_id  uuid not null references public.exercises (id) on delete cascade,
  student_id   uuid not null references public.profiles (id) on delete cascade,
  started_at   timestamptz not null default now(),
  submitted_at timestamptz,
  score        numeric(6, 2),
  max_score    numeric(6, 2),
  passed       boolean,
  created_at   timestamptz not null default now()
);

create table if not exists public.exercise_answers (
  id                 uuid primary key default gen_random_uuid(),
  attempt_id         uuid not null references public.exercise_attempts (id) on delete cascade,
  question_id        uuid not null references public.questions (id) on delete cascade,
  response           text,
  selected_option_id uuid references public.question_options (id) on delete set null,
  is_correct         boolean,
  points_awarded     numeric(6, 2),
  answered_at        timestamptz not null default now(),
  unique (attempt_id, question_id)
);

-- ---------------------------------------------------------------------------
-- Student progress
-- ---------------------------------------------------------------------------

create table if not exists public.lesson_progress (
  id             uuid primary key default gen_random_uuid(),
  student_id     uuid not null references public.profiles (id) on delete cascade,
  lesson_id      uuid not null references public.lessons (id) on delete cascade,
  status         text not null default 'in_progress' check (status in ('in_progress', 'completed')),
  last_viewed_at timestamptz not null default now(),
  completed_at   timestamptz,
  unique (student_id, lesson_id)
);

create table if not exists public.bookmarks (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles (id) on delete cascade,
  lesson_id  uuid not null references public.lessons (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (student_id, lesson_id)
);

-- Everything that earns XP, written only by database triggers and
-- log_study_time() in sql/functions.sql (migration 003). Append-only, so it
-- has created_at but no updated_at. source_id is the lesson, exercise or
-- word; amount is 1 for a card, the score percentage for an exercise, and
-- seconds for study time.
create table if not exists public.learning_activity (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (kind in (
                'lesson_completed', 'exercise_submitted', 'card_new', 'card_review', 'study_time')),
  source_id   uuid,
  xp          integer not null default 0 check (xp between 0 and 100),
  amount      integer not null default 1 check (amount >= 0),
  occurred_at timestamptz not null default now(),
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- CEFR curriculum (migration 004)
-- ---------------------------------------------------------------------------
-- A course is a chapter and a course module is a topic (the UI says so).
-- These columns are added here rather than in the table definitions above
-- because they reference tables defined later in this file.

alter table public.profiles
  add column if not exists current_level_id uuid references public.levels (id) on delete set null;

alter table public.course_modules
  add column if not exists subject text;
alter table public.course_modules
  add column if not exists assessment_exercise_id uuid references public.exercises (id) on delete set null;

alter table public.lessons
  add column if not exists skill text;

alter table public.vocabulary
  add column if not exists example_vi text;
alter table public.vocabulary
  add column if not exists collocations text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'course_modules_subject_check') then
    alter table public.course_modules
      add constraint course_modules_subject_check check (subject is null or char_length(subject) <= 80);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'lessons_skill_check') then
    alter table public.lessons
      add constraint lessons_skill_check check (skill is null or skill in (
        'vocabulary', 'practice', 'grammar', 'listening', 'reading', 'speaking', 'writing', 'review'));
  end if;
end;
$$;


-- Speaking and writing tasks. kind: 'repeat' (listen to audio_path, then
-- record yourself), 'speaking' (answer a prompt aloud), 'writing' (a
-- sentence, an email, an assignment). Students assess themselves against
-- model_answer; recordings and drafts never leave their device.
create table if not exists public.practice_tasks (
  id           uuid primary key default gen_random_uuid(),
  lesson_id    uuid not null references public.lessons (id) on delete cascade,
  kind         text not null check (kind in ('repeat', 'speaking', 'writing')),
  prompt       text not null check (char_length(prompt) between 1 and 4000),
  model_answer text check (model_answer is null or char_length(model_answer) <= 8000),
  audio_path   text,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);


-- A topic's final assessment must be an exercise inside that topic.
create or replace function public.check_topic_assessment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.assessment_exercise_id is not null and not exists (
    select 1
      from public.exercises x
      join public.lessons l on l.id = x.lesson_id
     where x.id = new.assessment_exercise_id and l.module_id = new.id
  ) then
    raise exception 'The final assessment must be an exercise in one of this topic''s lessons.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists check_topic_assessment on public.course_modules;
create trigger check_topic_assessment
  before insert or update of assessment_exercise_id on public.course_modules
  for each row execute function public.check_topic_assessment();

revoke execute on function public.check_topic_assessment() from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- Policy helper functions
-- ---------------------------------------------------------------------------
-- Defined after the tables they read, because a `language sql` body is parsed
-- and checked at creation time. Both are used throughout sql/policies.sql.

-- Role check used by almost every policy. SECURITY DEFINER so that reading
-- profiles.role here does not re-enter the policies on profiles, which would
-- recurse infinitely.
create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- True when the current user is enrolled in the course that owns this lesson.
create or replace function public.is_enrolled_in_lesson(p_lesson_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.lessons l
    join public.course_modules m on m.id = l.module_id
    join public.course_enrollments e on e.course_id = m.course_id
    where l.id = p_lesson_id and e.student_id = auth.uid()
  );
$$;

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

create index if not exists idx_profiles_role                on public.profiles (role);
create index if not exists idx_courses_level                on public.courses (level_id);
create index if not exists idx_courses_published            on public.courses (is_published, sort_order);
create index if not exists idx_modules_course               on public.course_modules (course_id, sort_order);
create index if not exists idx_lessons_module               on public.lessons (module_id, sort_order);
create index if not exists idx_enrollments_student          on public.course_enrollments (student_id);
create index if not exists idx_enrollments_course           on public.course_enrollments (course_id);
create index if not exists idx_attachments_lesson           on public.lesson_attachments (lesson_id, sort_order);
create index if not exists idx_vocabulary_lesson            on public.vocabulary (lesson_id, sort_order);
create index if not exists idx_vocabulary_level             on public.vocabulary (level_id);
create index if not exists idx_vocab_progress_student       on public.vocabulary_progress (student_id, is_learned);
create index if not exists idx_vocab_progress_due           on public.vocabulary_progress (student_id, due_at);
create index if not exists idx_grammar_lesson               on public.grammar_topics (lesson_id, sort_order);
create index if not exists idx_grammar_level                on public.grammar_topics (level_id);
create index if not exists idx_exercises_lesson             on public.exercises (lesson_id, sort_order);
create index if not exists idx_questions_exercise           on public.questions (exercise_id, sort_order);
create index if not exists idx_options_question             on public.question_options (question_id, sort_order);
create index if not exists idx_attempts_student             on public.exercise_attempts (student_id, submitted_at desc);
create index if not exists idx_attempts_exercise            on public.exercise_attempts (exercise_id);
create index if not exists idx_answers_attempt              on public.exercise_answers (attempt_id);
create index if not exists idx_lesson_progress_student      on public.lesson_progress (student_id, last_viewed_at desc);
create index if not exists idx_lesson_progress_lesson       on public.lesson_progress (lesson_id);
create index if not exists idx_bookmarks_student            on public.bookmarks (student_id, created_at desc);
create index if not exists idx_modules_assessment           on public.course_modules (assessment_exercise_id);
create index if not exists idx_practice_tasks_lesson        on public.practice_tasks (lesson_id, sort_order);
create index if not exists idx_activity_student             on public.learning_activity (student_id, occurred_at desc);
create index if not exists idx_activity_source              on public.learning_activity (student_id, kind, source_id);
-- A lesson earns its XP once, however often it is un-ticked and ticked again.
create unique index if not exists uq_activity_lesson
  on public.learning_activity (student_id, source_id) where kind = 'lesson_completed';

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'levels', 'courses', 'course_modules', 'lessons',
    'vocabulary', 'vocabulary_progress', 'grammar_topics',
    'exercises', 'questions', 'practice_tasks'
  ]
  loop
    execute format('drop trigger if exists set_updated_at on public.%I', t);
    execute format(
      'create trigger set_updated_at before update on public.%I
       for each row execute function public.set_updated_at()', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Storage buckets
-- ---------------------------------------------------------------------------
-- course-covers is public: covers appear in the catalogue before enrolment.
-- lesson-media is private: PDFs, audio and lesson images are served through
-- signed URLs so only enrolled students can reach them.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'course-covers', 'course-covers', true, 5242880,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'lesson-media', 'lesson-media', false, 52428800,
  array[
    'image/png', 'image/jpeg', 'image/webp',
    'application/pdf',
    'audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/wav', 'audio/webm'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
