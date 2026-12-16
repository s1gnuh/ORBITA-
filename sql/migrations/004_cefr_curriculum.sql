-- ORBITA — migration 004: CEFR curriculum path
--
-- Level -> Chapter -> Topic -> Lesson -> Exercise, on the existing tables:
-- a course is a chapter and a course module is a topic (renamed in the UI
-- only), so no content moves and nothing is duplicated. This adds:
--   * profiles.current_level_id      the level a student is following
--   * course_modules.subject         what a topic is about ("Family")
--   * course_modules.assessment_exercise_id
--                                    the topic's final assessment
--   * lessons.skill                  the lesson's place in the sequence
--   * vocabulary.example_vi, .collocations
--   * practice_tasks                 speaking and writing prompts with a
--                                    model answer; students assess
--                                    themselves, nothing is stored for them
--   * curriculum_path()              the path with every topic's lock state,
--                                    enrolling the student in each chapter
--                                    as it opens
--
-- Unlocking: topics open in order across the whole level (chapter by
-- chapter). The first topic is always open; each next topic opens when the
-- previous one is complete: its final assessment passed, or, if it has none,
-- every published lesson completed. A topic with nothing in it yet does not
-- hold the path back.
--
-- Safe to run more than once.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------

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

create index if not exists idx_modules_assessment on public.course_modules (assessment_exercise_id);

-- ---------------------------------------------------------------------------
-- Speaking and writing tasks
-- ---------------------------------------------------------------------------
-- kind: 'repeat' (listen to audio_path, then record yourself saying it),
-- 'speaking' (answer a prompt aloud), 'writing' (a sentence, an email, an
-- assignment). Recordings and drafts stay on the student's device.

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

create index if not exists idx_practice_tasks_lesson on public.practice_tasks (lesson_id, sort_order);

drop trigger if exists set_updated_at on public.practice_tasks;
create trigger set_updated_at before update on public.practice_tasks
  for each row execute function public.set_updated_at();

alter table public.practice_tasks enable row level security;

drop policy if exists practice_tasks_select_enrolled on public.practice_tasks;
create policy practice_tasks_select_enrolled on public.practice_tasks
  for select to authenticated
  using (public.is_admin() or public.is_enrolled_in_lesson(lesson_id));

drop policy if exists practice_tasks_write_admin on public.practice_tasks;
create policy practice_tasks_write_admin on public.practice_tasks
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on public.practice_tasks to authenticated;
revoke all on public.practice_tasks from anon;

-- ---------------------------------------------------------------------------
-- A topic's assessment must be an exercise inside that topic
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- Path state
-- ---------------------------------------------------------------------------

-- Every topic of a level's published chapters, in path order, with the
-- student's progress and whether it is open. Internal: curriculum_path()
-- is the API.
create or replace function public.curriculum_topics(p_student uuid, p_level uuid)
returns table (
  chapter_id     uuid,
  topic_id       uuid,
  seq            integer,
  lessons_total  integer,
  lessons_done   integer,
  exercise_id    uuid,
  assessment     text,
  passed         boolean,
  best_pct       integer,
  completed      boolean,
  empty          boolean,
  unlocked       boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with topics as (
    select m.id, m.course_id, m.assessment_exercise_id,
           row_number() over (order by c.sort_order, c.created_at, m.sort_order, m.created_at)::integer as seq
      from public.course_modules m
      join public.courses c on c.id = m.course_id
     where c.level_id = p_level and c.is_published
  ),
  counts as (
    select t.id,
           count(l.id)::integer as total,
           count(l.id) filter (where exists (
             select 1 from public.lesson_progress p
              where p.lesson_id = l.id and p.student_id = p_student and p.status = 'completed'))::integer as done
      from topics t
      left join public.lessons l on l.module_id = t.id and l.is_published
     group by t.id
  ),
  assess as (
    select t.id, x.id as exercise_id, x.title,
           exists (select 1 from public.exercise_attempts a
                    where a.exercise_id = x.id and a.student_id = p_student and a.passed) as passed,
           (select max(round(100 * a.score / a.max_score))::integer
              from public.exercise_attempts a
             where a.exercise_id = x.id and a.student_id = p_student
               and a.submitted_at is not null and a.max_score > 0) as best_pct
      from topics t
      join public.exercises x on x.id = t.assessment_exercise_id and x.is_published
      join public.lessons l on l.id = x.lesson_id and l.module_id = t.id and l.is_published
  ),
  state as (
    select t.course_id, t.id, t.seq, c.total, c.done,
           a.exercise_id, a.title, coalesce(a.passed, false) as passed, a.best_pct,
           case when a.exercise_id is not null then coalesce(a.passed, false)
                else c.total > 0 and c.done = c.total end as completed,
           c.total = 0 and a.exercise_id is null as empty
      from topics t
      join counts c on c.id = t.id
      left join assess a on a.id = t.id
  )
  select s.course_id, s.id, s.seq, s.total, s.done, s.exercise_id, s.title,
         s.passed, s.best_pct, s.completed, s.empty,
         coalesce(bool_and(s.completed or s.empty) over (
           order by s.seq rows between unbounded preceding and 1 preceding), true)
    from state s
   order by s.seq;
$$;

-- The learning path of a level (by default the student's current level):
-- chapters, topics, lessons and their state, plus progress per skill.
-- For the student's own current level, every chapter that has an open topic
-- is enrolled automatically, so its lessons can be opened.
create or replace function public.curriculum_path(p_level_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid     uuid := auth.uid();
  v_current uuid;
  v_level   uuid;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;

  select current_level_id into v_current from public.profiles where id = v_uid;
  v_level := coalesce(p_level_id, v_current);
  if v_level is null then
    return jsonb_build_object('level', null, 'current_level_id', null, 'chapters', '[]'::jsonb, 'skills', '[]'::jsonb);
  end if;

  if v_level = v_current and not public.is_admin() then
    insert into public.course_enrollments (student_id, course_id)
    select distinct v_uid, t.chapter_id
      from public.curriculum_topics(v_uid, v_level) t
     where t.unlocked
    on conflict (student_id, course_id) do nothing;
  end if;

  return (
    with t as (
      select * from public.curriculum_topics(v_uid, v_level)
    ),
    lesson_rows as (
      select l.id, l.module_id, l.title, l.skill, l.sort_order, l.created_at,
             exists (select 1 from public.lesson_progress p
                      where p.lesson_id = l.id and p.student_id = v_uid and p.status = 'completed') as done
        from public.lessons l
        join t on t.topic_id = l.module_id
       where l.is_published
    )
    select jsonb_build_object(
      'current_level_id', v_current,
      'level', (select jsonb_build_object('id', v.id, 'code', v.code, 'name', v.name, 'description', v.description)
                  from public.levels v where v.id = v_level),
      'chapters', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', c.id,
                 'title', c.title,
                 'description', c.description,
                 'cover_path', c.cover_path,
                 'enrolled', exists (select 1 from public.course_enrollments e
                                      where e.course_id = c.id and e.student_id = v_uid),
                 'unlocked', coalesce((select bool_or(t.unlocked) from t where t.chapter_id = c.id), false),
                 'completed', coalesce((select bool_and(t.completed or t.empty) and bool_or(not t.empty)
                                          from t where t.chapter_id = c.id), false),
                 'topics', coalesce((
                   select jsonb_agg(jsonb_build_object(
                            'id', m.id,
                            'title', m.title,
                            'subject', m.subject,
                            'description', m.description,
                            'position', t.seq,
                            'unlocked', t.unlocked,
                            'completed', t.completed,
                            'empty', t.empty,
                            'lessons_total', t.lessons_total,
                            'lessons_done', t.lessons_done,
                            'assessment', case when t.exercise_id is null then null else jsonb_build_object(
                              'exercise_id', t.exercise_id, 'title', t.assessment,
                              'passed', t.passed, 'best_pct', t.best_pct) end,
                            'lessons', coalesce((
                              select jsonb_agg(jsonb_build_object(
                                       'id', lr.id, 'title', lr.title, 'skill', lr.skill, 'done', lr.done)
                                     order by lr.sort_order, lr.created_at)
                                from lesson_rows lr where lr.module_id = m.id), '[]'::jsonb))
                          order by t.seq)
                     from t join public.course_modules m on m.id = t.topic_id
                    where t.chapter_id = c.id), '[]'::jsonb))
               order by c.sort_order, c.created_at)
          from public.courses c
         where c.level_id = v_level and c.is_published), '[]'::jsonb),
      'skills', coalesce((
        select jsonb_agg(jsonb_build_object('skill', s.skill, 'total', s.total, 'done', s.done) order by s.skill)
          from (
            select lr.skill, count(*)::integer as total, count(*) filter (where lr.done)::integer as done
              from lesson_rows lr
             where lr.skill is not null
             group by lr.skill
          ) s), '[]'::jsonb)
    )
  );
end;
$$;

revoke execute on function public.check_topic_assessment()            from public, anon, authenticated;
revoke execute on function public.curriculum_topics(uuid, uuid)       from public, anon, authenticated;
revoke execute on function public.curriculum_path(uuid)               from public, anon;
grant execute on function public.curriculum_path(uuid)                to authenticated;
