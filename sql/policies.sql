-- ORBITA — Row Level Security and Storage policies
-- Run after sql/schema.sql. Safe to re-run.
--
-- Model: the browser only ever holds the publishable key, so every rule that
-- matters is enforced here. Two roles, resolved by public.is_admin():
--   admin   - full read/write on content, read-only on student records
--   student - reads published content they are enrolled in, writes only their
--             own progress. Never reads correct answers, never writes scores.

-- ---------------------------------------------------------------------------
-- Table privileges
-- ---------------------------------------------------------------------------
-- Two separate gates stand between a request and a row: the SQL GRANT, and
-- RLS. PostgREST checks the grant first, so without this block every query
-- fails with 42501 before a single policy is consulted.
--
-- The grant is deliberately broad and the policies below do the real work:
-- that is the Supabase model. anon gets nothing, because every screen in
-- ORBITA requires a session.

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;

revoke all on all tables in schema public from anon;

-- Same treatment for anything added later, so a new table is not silently
-- unreachable.
alter default privileges in schema public
  grant select, insert, update, delete on tables to authenticated;

-- ---------------------------------------------------------------------------
-- Enable RLS everywhere
-- ---------------------------------------------------------------------------

alter table public.profiles            enable row level security;
alter table public.levels              enable row level security;
alter table public.courses             enable row level security;
alter table public.course_modules      enable row level security;
alter table public.lessons             enable row level security;
alter table public.course_enrollments  enable row level security;
alter table public.lesson_attachments  enable row level security;
alter table public.vocabulary          enable row level security;
alter table public.vocabulary_progress enable row level security;
alter table public.grammar_topics      enable row level security;
alter table public.exercises           enable row level security;
alter table public.questions           enable row level security;
alter table public.question_options    enable row level security;
alter table public.exercise_attempts   enable row level security;
alter table public.exercise_answers    enable row level security;
alter table public.lesson_progress     enable row level security;
alter table public.bookmarks           enable row level security;
alter table public.learning_activity   enable row level security;
alter table public.practice_tasks      enable row level security;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
-- Accounts are created by the signup trigger, so there is no client insert
-- path. Admins change status and role; students edit only their own name and
-- avatar, which the guard trigger below enforces at column level.

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_admin());

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- RLS cannot restrict individual columns, so privilege escalation is blocked
-- here: only an admin may change role or status.
--
-- The guard applies to requests that carry a user token. With no token
-- auth.uid() is null, which means the SQL editor, a migration or the
-- service_role key — all of which already bypass RLS entirely, so refusing
-- them buys nothing and would leave no way to appoint the first administrator.
-- A student cannot reach this path by dropping their token: anon holds no
-- privileges on these tables at all.
create or replace function public.guard_profile_privileges()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.role is distinct from old.role or new.status is distinct from old.status)
     and auth.uid() is not null
     and not public.is_admin() then
    raise exception 'Only an administrator may change role or status';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_profile_privileges on public.profiles;
create trigger guard_profile_privileges
  before update on public.profiles
  for each row execute function public.guard_profile_privileges();

-- ---------------------------------------------------------------------------
-- levels
-- ---------------------------------------------------------------------------

drop policy if exists levels_select_all on public.levels;
create policy levels_select_all on public.levels
  for select to authenticated using (true);

drop policy if exists levels_write_admin on public.levels;
create policy levels_write_admin on public.levels
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- courses, modules, lessons
-- ---------------------------------------------------------------------------
-- Students see published courses and their module outline so the catalogue can
-- show structure before enrolling. Lesson rows carry the actual material in
-- `content`, and RLS cannot hide a single column, so a whole lesson row stays
-- unreadable until the student is enrolled.

drop policy if exists courses_select_published on public.courses;
create policy courses_select_published on public.courses
  for select to authenticated
  using (is_published or public.is_admin());

drop policy if exists courses_write_admin on public.courses;
create policy courses_write_admin on public.courses
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists modules_select_published on public.course_modules;
create policy modules_select_published on public.course_modules
  for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.courses c
      where c.id = course_id and c.is_published
    )
  );

drop policy if exists modules_write_admin on public.course_modules;
create policy modules_write_admin on public.course_modules
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists lessons_select_enrolled on public.lessons;
create policy lessons_select_enrolled on public.lessons
  for select to authenticated
  using (
    public.is_admin()
    or (
      is_published
      and exists (
        select 1
        from public.course_modules m
        join public.course_enrollments e on e.course_id = m.course_id
        where m.id = module_id and e.student_id = auth.uid()
      )
    )
  );

drop policy if exists lessons_write_admin on public.lessons;
create policy lessons_write_admin on public.lessons
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- course_enrollments
-- ---------------------------------------------------------------------------
-- A student may enrol themselves, but only in a published course, and only as
-- themselves.

drop policy if exists enrollments_select_own on public.course_enrollments;
create policy enrollments_select_own on public.course_enrollments
  for select to authenticated
  using (student_id = auth.uid() or public.is_admin());

drop policy if exists enrollments_insert_own on public.course_enrollments;
create policy enrollments_insert_own on public.course_enrollments
  for insert to authenticated
  with check (
    public.is_admin()
    or (
      student_id = auth.uid()
      and exists (
        select 1 from public.courses c
        where c.id = course_id and c.is_published
      )
    )
  );

drop policy if exists enrollments_manage_admin on public.course_enrollments;
create policy enrollments_manage_admin on public.course_enrollments
  for delete to authenticated using (public.is_admin());

drop policy if exists enrollments_update_admin on public.course_enrollments;
create policy enrollments_update_admin on public.course_enrollments
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- Lesson content
-- ---------------------------------------------------------------------------
-- Vocabulary and grammar with no lesson_id are level-wide reference material
-- and stay readable to any signed-in student.

drop policy if exists attachments_select_enrolled on public.lesson_attachments;
create policy attachments_select_enrolled on public.lesson_attachments
  for select to authenticated
  using (public.is_admin() or public.is_enrolled_in_lesson(lesson_id));

drop policy if exists attachments_write_admin on public.lesson_attachments;
create policy attachments_write_admin on public.lesson_attachments
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists vocabulary_select_enrolled on public.vocabulary;
create policy vocabulary_select_enrolled on public.vocabulary
  for select to authenticated
  using (
    public.is_admin()
    or lesson_id is null
    or public.is_enrolled_in_lesson(lesson_id)
  );

drop policy if exists vocabulary_write_admin on public.vocabulary;
create policy vocabulary_write_admin on public.vocabulary
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists grammar_select_enrolled on public.grammar_topics;
create policy grammar_select_enrolled on public.grammar_topics
  for select to authenticated
  using (
    public.is_admin()
    or lesson_id is null
    or public.is_enrolled_in_lesson(lesson_id)
  );

drop policy if exists practice_tasks_select_enrolled on public.practice_tasks;
create policy practice_tasks_select_enrolled on public.practice_tasks
  for select to authenticated
  using (public.is_admin() or public.is_enrolled_in_lesson(lesson_id));

drop policy if exists practice_tasks_write_admin on public.practice_tasks;
create policy practice_tasks_write_admin on public.practice_tasks
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists grammar_write_admin on public.grammar_topics;
create policy grammar_write_admin on public.grammar_topics
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- vocabulary_progress
-- ---------------------------------------------------------------------------

drop policy if exists vocab_progress_own on public.vocabulary_progress;
create policy vocab_progress_own on public.vocabulary_progress
  for all to authenticated
  using (student_id = auth.uid())
  with check (student_id = auth.uid());

drop policy if exists vocab_progress_select_admin on public.vocabulary_progress;
create policy vocab_progress_select_admin on public.vocabulary_progress
  for select to authenticated using (public.is_admin());

-- ---------------------------------------------------------------------------
-- Assessment
-- ---------------------------------------------------------------------------
-- questions and question_options hold the correct answers, so students have no
-- read access at all. Phase 4 exposes them through SECURITY DEFINER functions
-- that strip answers before submission and reveal them only afterwards.
-- Attempts and answers are likewise written only by those functions: students
-- can read their own results but can never insert or update a score.

drop policy if exists exercises_select_enrolled on public.exercises;
create policy exercises_select_enrolled on public.exercises
  for select to authenticated
  using (
    public.is_admin()
    or (is_published and public.is_enrolled_in_lesson(lesson_id))
  );

drop policy if exists exercises_write_admin on public.exercises;
create policy exercises_write_admin on public.exercises
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists questions_admin_only on public.questions;
create policy questions_admin_only on public.questions
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists options_admin_only on public.question_options;
create policy options_admin_only on public.question_options
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists attempts_select_own on public.exercise_attempts;
create policy attempts_select_own on public.exercise_attempts
  for select to authenticated
  using (student_id = auth.uid() or public.is_admin());

drop policy if exists attempts_write_admin on public.exercise_attempts;
create policy attempts_write_admin on public.exercise_attempts
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists answers_select_own on public.exercise_answers;
create policy answers_select_own on public.exercise_answers
  for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.exercise_attempts a
      where a.id = attempt_id
        and a.student_id = auth.uid()
        and a.submitted_at is not null
    )
  );

drop policy if exists answers_write_admin on public.exercise_answers;
create policy answers_write_admin on public.exercise_answers
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- Student progress
-- ---------------------------------------------------------------------------

drop policy if exists lesson_progress_own on public.lesson_progress;
create policy lesson_progress_own on public.lesson_progress
  for all to authenticated
  using (student_id = auth.uid())
  with check (student_id = auth.uid() and public.is_enrolled_in_lesson(lesson_id));

drop policy if exists lesson_progress_select_admin on public.lesson_progress;
create policy lesson_progress_select_admin on public.lesson_progress
  for select to authenticated using (public.is_admin());

drop policy if exists bookmarks_own on public.bookmarks;
create policy bookmarks_own on public.bookmarks
  for all to authenticated
  using (student_id = auth.uid())
  with check (student_id = auth.uid());

drop policy if exists bookmarks_select_admin on public.bookmarks;
create policy bookmarks_select_admin on public.bookmarks
  for select to authenticated using (public.is_admin());

-- XP and streak history. Read-only for students: only the triggers and
-- log_study_time() in sql/functions.sql write it, so no insert, update or
-- delete policy exists.
drop policy if exists activity_select_own on public.learning_activity;
create policy activity_select_own on public.learning_activity
  for select to authenticated
  using (student_id = auth.uid() or public.is_admin());

-- ---------------------------------------------------------------------------
-- Storage
-- ---------------------------------------------------------------------------
-- Path conventions, relied on by the policies below:
--   course-covers : courses/<course_id>/<file>
--   lesson-media  : lessons/<lesson_id>/<file>
--                   vocabulary/<vocabulary_id>/<file>
-- Lesson media is private and served through signed URLs.

drop policy if exists covers_read_all on storage.objects;
create policy covers_read_all on storage.objects
  for select to authenticated
  using (bucket_id = 'course-covers');

drop policy if exists covers_write_admin on storage.objects;
create policy covers_write_admin on storage.objects
  for all to authenticated
  using (bucket_id = 'course-covers' and public.is_admin())
  with check (bucket_id = 'course-covers' and public.is_admin());

drop policy if exists lesson_media_read on storage.objects;
create policy lesson_media_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'lesson-media'
    and (
      public.is_admin()
      -- pronunciation audio is reference material, open to any signed-in user
      or (storage.foldername(name))[1] = 'vocabulary'
      or (
        (storage.foldername(name))[1] = 'lessons'
        -- guard the cast: a malformed path must deny, not raise
        and (storage.foldername(name))[2] ~*
            '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        and public.is_enrolled_in_lesson(((storage.foldername(name))[2])::uuid)
      )
    )
  );

drop policy if exists lesson_media_write_admin on storage.objects;
create policy lesson_media_write_admin on storage.objects
  for all to authenticated
  using (bucket_id = 'lesson-media' and public.is_admin())
  with check (bucket_id = 'lesson-media' and public.is_admin());
