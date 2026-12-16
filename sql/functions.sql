-- ORBITA — server-side functions
-- Run after sql/policies.sql. Safe to re-run.
--
-- Students never read questions, options or correct answers directly: RLS
-- keeps those tables admin-only. Everything assessment-related passes through
-- the SECURITY DEFINER functions below, which strip answers before an attempt
-- is submitted, grade on the server, and write the score themselves.

-- ---------------------------------------------------------------------------
-- Catalogue
-- ---------------------------------------------------------------------------

-- Module and lesson titles of a published course, readable before enrolment so
-- a student can see what they are signing up for. Titles only: lesson content
-- stays behind the enrolment policy on public.lessons.
create or replace function public.course_outline(p_course_id uuid)
returns table (
  module_id    uuid,
  module_title text,
  module_order integer,
  lesson_id    uuid,
  lesson_title text,
  lesson_order integer
)
language sql
security definer
set search_path = public
stable
as $$
  select m.id, m.title, m.sort_order, l.id, l.title, l.sort_order
  from public.course_modules m
  join public.courses c on c.id = m.course_id
  left join public.lessons l on l.module_id = m.id and l.is_published
  where m.course_id = p_course_id
    and auth.uid() is not null
    and (c.is_published or public.is_admin())
  order by m.sort_order, m.created_at, l.sort_order, l.created_at;
$$;

-- Number of published lessons per course, for the catalogue (Explore).
-- Counts only; lesson content stays behind the enrolment policy.
create or replace function public.course_lesson_counts()
returns table (course_id uuid, lessons integer)
language sql
security definer
set search_path = public
stable
as $$
  select c.id, count(l.id)::integer
  from public.courses c
  left join public.course_modules m on m.course_id = c.id
  left join public.lessons l on l.module_id = m.id and l.is_published
  where auth.uid() is not null
    and (c.is_published or public.is_admin())
  group by c.id;
$$;

-- ---------------------------------------------------------------------------
-- Assessment helpers (internal — not callable from the browser)
-- ---------------------------------------------------------------------------

-- Lower-case, trimmed, single-spaced, typographic quotes straightened and
-- trailing punctuation dropped, so "It's done." matches "it’s done".
create or replace function public.normalize_answer(p_value text)
returns text
language sql
immutable
as $$
  select trim(regexp_replace(
           regexp_replace(
             lower(trim(translate(
               coalesce(p_value, ''),
               chr(8217) || chr(8216) || chr(8220) || chr(8221),
               chr(39) || chr(39) || chr(34) || chr(34)
             ))),
             '\s+', ' ', 'g'),
           '[.!?;:,]+$', ''));
$$;

create or replace function public.can_take_exercise(p_exercise_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.exercises x
    join public.lessons l on l.id = x.lesson_id
    where x.id = p_exercise_id
      and x.is_published
      and l.is_published
      and public.is_enrolled_in_lesson(x.lesson_id)
  );
$$;

-- Questions as a student may see them before submitting: no correct flags, no
-- accepted answers, and matching targets in a scrambled but stable order.
create or replace function public.exercise_questions_safe(p_exercise_id uuid)
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', q.id,
      'type', q.type,
      'prompt', q.prompt,
      'points', q.points,
      'options', case
        when q.type in ('multiple_choice', 'matching') then (
          select coalesce(jsonb_agg(
            jsonb_build_object('id', o.id, 'label', o.label)
            order by o.sort_order, o.created_at), '[]'::jsonb)
          from public.question_options o
          where o.question_id = q.id)
        else '[]'::jsonb
      end,
      'targets', case
        when q.type = 'matching' then (
          select coalesce(jsonb_agg(t.match_target order by md5(t.match_target || q.id::text)), '[]'::jsonb)
          from (
            select distinct o.match_target
            from public.question_options o
            where o.question_id = q.id and o.match_target is not null
          ) t)
        else '[]'::jsonb
      end
    )
    order by q.sort_order, q.created_at), '[]'::jsonb)
  from public.questions q
  where q.exercise_id = p_exercise_id;
$$;

-- Grades one attempt and closes it. Answers arrive as
--   { "<question id>": <answer> }
-- where <answer> is an option id (multiple choice), "true"/"false",
-- free text (fill in the blank, short answer), or for matching an object
-- { "<left option id>": "<chosen target>" }. Matching earns partial credit
-- per correct pair; every other type is all or nothing.
create or replace function public.grade_attempt(p_attempt_id uuid, p_answers jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempt public.exercise_attempts;
  v_exercise public.exercises;
  q record;
  v_answer jsonb;
  v_text text;
  v_option uuid;
  v_correct boolean;
  v_points numeric;
  v_total numeric := 0;
  v_max numeric := 0;
  v_pairs integer;
  v_right integer;
begin
  select * into v_attempt from public.exercise_attempts where id = p_attempt_id for update;
  if not found or v_attempt.submitted_at is not null then
    return;
  end if;
  select * into v_exercise from public.exercises where id = v_attempt.exercise_id;

  delete from public.exercise_answers where attempt_id = p_attempt_id;

  for q in
    select * from public.questions
    where exercise_id = v_attempt.exercise_id
    order by sort_order, created_at
  loop
    v_answer := p_answers -> q.id::text;
    v_text := null;
    v_option := null;
    v_correct := false;
    v_points := 0;

    if q.type = 'multiple_choice' then
      if jsonb_typeof(v_answer) = 'string'
         and (v_answer #>> '{}') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        select o.id, o.label, o.is_correct
          into v_option, v_text, v_correct
          from public.question_options o
          where o.id = (v_answer #>> '{}')::uuid and o.question_id = q.id;
        v_correct := coalesce(v_correct, false);
      end if;

    elsif q.type = 'true_false' then
      v_text := lower(v_answer #>> '{}');
      v_correct := coalesce(v_text in ('true', 'false') and v_text = lower(trim(q.correct_answer)), false);

    elsif q.type in ('fill_blank', 'short_answer') then
      v_text := left(v_answer #>> '{}', 2000);
      v_correct := public.normalize_answer(v_text) <> ''
        and exists (
          select 1
          from regexp_split_to_table(coalesce(q.correct_answer, ''), E'\n') as accepted
          where public.normalize_answer(accepted) <> ''
            and public.normalize_answer(accepted) = public.normalize_answer(v_text)
        );

    elsif q.type = 'matching' then
      select count(*),
             count(*) filter (
               where jsonb_typeof(v_answer) = 'object'
                 and (v_answer ->> o.id::text) = o.match_target)
        into v_pairs, v_right
        from public.question_options o
        where o.question_id = q.id;
      v_correct := v_pairs > 0 and v_right = v_pairs;
      if jsonb_typeof(v_answer) = 'object' then
        v_text := v_answer::text;
      end if;
    end if;

    if q.type = 'matching' then
      v_points := case when v_pairs > 0 then round(q.points * v_right / v_pairs, 2) else 0 end;
    else
      v_points := case when v_correct then q.points else 0 end;
    end if;

    insert into public.exercise_answers
      (attempt_id, question_id, response, selected_option_id, is_correct, points_awarded)
    values
      (p_attempt_id, q.id, v_text, v_option, v_correct, v_points);

    v_total := v_total + v_points;
    v_max := v_max + q.points;
  end loop;

  update public.exercise_attempts
     set submitted_at = now(),
         score = v_total,
         max_score = v_max,
         passed = v_max > 0 and (v_total / v_max * 100) >= v_exercise.passing_score
   where id = p_attempt_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Assessment API (called from js/exercises.js)
-- ---------------------------------------------------------------------------

-- Everything the exercise intro screen needs, without a single answer in it.
create or replace function public.exercise_overview(p_exercise_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_exercise public.exercises;
begin
  if auth.uid() is null
     or not (public.can_take_exercise(p_exercise_id) or public.is_admin()) then
    raise exception 'This exercise is not available to you.' using errcode = 'P0001';
  end if;

  select * into v_exercise from public.exercises where id = p_exercise_id;

  return jsonb_build_object(
    'id', v_exercise.id,
    'lesson_id', v_exercise.lesson_id,
    'title', v_exercise.title,
    'description', v_exercise.description,
    'kind', v_exercise.kind,
    'duration_minutes', v_exercise.duration_minutes,
    'passing_score', v_exercise.passing_score,
    'max_attempts', v_exercise.max_attempts,
    'question_count', (select count(*) from public.questions where exercise_id = v_exercise.id),
    'total_points', (select coalesce(sum(points), 0) from public.questions where exercise_id = v_exercise.id),
    'attempts_used', (
      select count(*) from public.exercise_attempts
      where exercise_id = v_exercise.id and student_id = auth.uid() and submitted_at is not null),
    'open_attempt', (
      select jsonb_build_object('id', a.id, 'started_at', a.started_at)
      from public.exercise_attempts a
      where a.exercise_id = v_exercise.id and a.student_id = auth.uid() and a.submitted_at is null
      order by a.started_at desc
      limit 1),
    'attempts', coalesce((
      select jsonb_agg(
               jsonb_build_object(
                 'id', a.id, 'submitted_at', a.submitted_at,
                 'score', a.score, 'max_score', a.max_score, 'passed', a.passed)
               order by a.submitted_at desc)
      from public.exercise_attempts a
      where a.exercise_id = v_exercise.id and a.student_id = auth.uid() and a.submitted_at is not null
    ), '[]'::jsonb)
  );
end;
$$;

-- Opens an attempt, or resumes the one already in progress, and returns the
-- answer-free questions. A timed attempt left open past its deadline (plus two
-- minutes' grace for a slow connection) is closed with whatever was submitted
-- — nothing, in that case — before a new one is allowed.
create or replace function public.start_exercise_attempt(p_exercise_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_exercise public.exercises;
  v_attempt_id uuid;
  v_started timestamptz;
  v_used integer;
begin
  if auth.uid() is null or not public.can_take_exercise(p_exercise_id) then
    raise exception 'This exercise is not available to you.' using errcode = 'P0001';
  end if;

  select * into v_exercise from public.exercises where id = p_exercise_id;

  select id, started_at into v_attempt_id, v_started
    from public.exercise_attempts
   where exercise_id = p_exercise_id and student_id = auth.uid() and submitted_at is null
   order by started_at desc
   limit 1;

  if v_attempt_id is not null
     and v_exercise.duration_minutes is not null
     and now() > v_started + make_interval(mins => v_exercise.duration_minutes) + interval '2 minutes' then
    perform public.grade_attempt(v_attempt_id, '{}'::jsonb);
    v_attempt_id := null;
  end if;

  if v_attempt_id is null then
    select count(*) into v_used
      from public.exercise_attempts
     where exercise_id = p_exercise_id and student_id = auth.uid() and submitted_at is not null;

    if v_exercise.max_attempts is not null and v_used >= v_exercise.max_attempts then
      raise exception 'You have used all % attempts for this exercise.', v_exercise.max_attempts
        using errcode = 'P0001';
    end if;

    if not exists (select 1 from public.questions where exercise_id = p_exercise_id) then
      raise exception 'This exercise has no questions yet.' using errcode = 'P0001';
    end if;

    insert into public.exercise_attempts (exercise_id, student_id)
    values (p_exercise_id, auth.uid())
    returning id, started_at into v_attempt_id, v_started;
  end if;

  return jsonb_build_object(
    'attempt_id', v_attempt_id,
    'started_at', v_started,
    'deadline', case
      when v_exercise.duration_minutes is null then null
      else v_started + make_interval(mins => v_exercise.duration_minutes)
    end,
    'server_now', now(),
    'questions', public.exercise_questions_safe(p_exercise_id)
  );
end;
$$;

-- Full review of a submitted attempt: the student's answers, the correct
-- answers and explanations. Owner or admin only, and never before submission.
create or replace function public.attempt_review(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempt public.exercise_attempts;
  v_exercise public.exercises;
begin
  select * into v_attempt from public.exercise_attempts where id = p_attempt_id;
  if not found
     or auth.uid() is null
     or (v_attempt.student_id is distinct from auth.uid() and not public.is_admin()) then
    raise exception 'That attempt could not be found.' using errcode = 'P0001';
  end if;
  if v_attempt.submitted_at is null then
    raise exception 'This attempt has not been submitted yet.' using errcode = 'P0001';
  end if;

  select * into v_exercise from public.exercises where id = v_attempt.exercise_id;

  return jsonb_build_object(
    'attempt', jsonb_build_object(
      'id', v_attempt.id,
      'student_id', v_attempt.student_id,
      'started_at', v_attempt.started_at,
      'submitted_at', v_attempt.submitted_at,
      'score', v_attempt.score,
      'max_score', v_attempt.max_score,
      'passed', v_attempt.passed),
    'exercise', jsonb_build_object(
      'id', v_exercise.id,
      'lesson_id', v_exercise.lesson_id,
      'title', v_exercise.title,
      'kind', v_exercise.kind,
      'passing_score', v_exercise.passing_score),
    'questions', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', q.id,
          'type', q.type,
          'prompt', q.prompt,
          'explanation', q.explanation,
          'points', q.points,
          'correct_answer', case
            when q.type in ('true_false', 'fill_blank', 'short_answer') then q.correct_answer
          end,
          'options', (
            select coalesce(jsonb_agg(
              jsonb_build_object(
                'id', o.id, 'label', o.label,
                'match_target', o.match_target, 'is_correct', o.is_correct)
              order by o.sort_order, o.created_at), '[]'::jsonb)
            from public.question_options o
            where o.question_id = q.id),
          'response', a.response,
          'selected_option_id', a.selected_option_id,
          'is_correct', a.is_correct,
          'points_awarded', a.points_awarded)
        order by q.sort_order, q.created_at)
      from public.questions q
      left join public.exercise_answers a
        on a.question_id = q.id and a.attempt_id = v_attempt.id
      where q.exercise_id = v_exercise.id
    ), '[]'::jsonb)
  );
end;
$$;

-- Grades and closes the caller's own attempt, then returns its review.
-- Answers arriving more than two minutes after a timed attempt's deadline are
-- discarded: the client submits on its own at zero, so only a deliberately
-- held-back submission is late.
create or replace function public.submit_exercise_attempt(p_attempt_id uuid, p_answers jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempt public.exercise_attempts;
  v_exercise public.exercises;
  v_answers jsonb := coalesce(p_answers, '{}'::jsonb);
begin
  select * into v_attempt from public.exercise_attempts where id = p_attempt_id;
  if not found or auth.uid() is null or v_attempt.student_id is distinct from auth.uid() then
    raise exception 'That attempt could not be found.' using errcode = 'P0001';
  end if;

  if v_attempt.submitted_at is null then
    select * into v_exercise from public.exercises where id = v_attempt.exercise_id;
    if jsonb_typeof(v_answers) <> 'object' then
      v_answers := '{}'::jsonb;
    end if;
    if v_exercise.duration_minutes is not null
       and now() > v_attempt.started_at + make_interval(mins => v_exercise.duration_minutes) + interval '2 minutes' then
      v_answers := '{}'::jsonb;
    end if;
    perform public.grade_attempt(p_attempt_id, v_answers);
  end if;

  return public.attempt_review(p_attempt_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Learning activity, XP and streaks (also migration 003)
-- ---------------------------------------------------------------------------
-- public.learning_activity is written only by the triggers and log_study_time()
-- below; students read it through learning_stats().

-- A database created before migration 003 lacks the table and profile
-- columns these functions use: say so plainly instead of failing on a
-- missing column halfway through.
do $$
begin
  if to_regclass('public.learning_activity') is null
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'profiles' and column_name = 'time_zone') then
    raise exception 'Run sql/migrations/003_learning_activity.sql first, then this file again (or skip it: the migration already contains these functions).';
  end if;
end;
$$;

-- The student's time zone if PostgreSQL knows it, otherwise UTC.
create or replace function public.student_time_zone(p_student uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select p.time_zone
       from public.profiles p
       join pg_timezone_names z on z.name = p.time_zone
      where p.id = p_student
      limit 1),
    'UTC');
$$;

-- The daily missions: one definition, used for today's list and for the
-- bonus XP of every past day. Changing a row here changes both.
create or replace function public.daily_missions()
returns table (key text, target integer, xp integer, sort integer)
language sql
immutable
as $$
  values
    ('lesson',    1, 15, 1),   -- complete a lesson or an exercise
    ('cards',    15, 10, 2),   -- practise 15 flashcards
    ('new_words', 5, 10, 3),   -- learn 5 new words
    ('minutes',  10, 10, 4);   -- study for 10 minutes
$$;

-- ---------------------------------------------------------------------------
-- Triggers that write the log
-- ---------------------------------------------------------------------------

-- 20 XP the first time a lesson is completed.
create or replace function public.log_lesson_completed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'completed' and (tg_op = 'INSERT' or old.status is distinct from 'completed') then
    insert into public.learning_activity (student_id, kind, source_id, xp)
    values (new.student_id, 'lesson_completed', new.lesson_id, 20)
    on conflict (student_id, source_id) where kind = 'lesson_completed' do nothing;
  end if;
  return null;
end;
$$;

drop trigger if exists log_lesson_completed on public.lesson_progress;
create trigger log_lesson_completed
  after insert or update of status on public.lesson_progress
  for each row execute function public.log_lesson_completed();

-- 10 XP plus up to 10 for the score. Retaking the same exercise later the
-- same day still counts as activity, but earns no more XP.
create or replace function public.log_exercise_submitted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pct integer := 0;
  v_tz  text;
  v_xp  integer;
begin
  if new.submitted_at is null or (tg_op = 'UPDATE' and old.submitted_at is not null) then
    return null;
  end if;

  if coalesce(new.max_score, 0) > 0 then
    v_pct := least(100, greatest(0, round(100 * new.score / new.max_score)::integer));
  end if;

  v_tz := public.student_time_zone(new.student_id);
  if exists (
    select 1 from public.learning_activity a
     where a.student_id = new.student_id
       and a.kind = 'exercise_submitted'
       and a.source_id = new.exercise_id
       and a.xp > 0
       and (a.occurred_at at time zone v_tz)::date = (now() at time zone v_tz)::date
  ) then
    v_xp := 0;
  else
    v_xp := 10 + round(v_pct / 10.0)::integer;
  end if;

  insert into public.learning_activity (student_id, kind, source_id, xp, amount)
  values (new.student_id, 'exercise_submitted', new.exercise_id, v_xp, v_pct);
  return null;
end;
$$;

drop trigger if exists log_exercise_submitted on public.exercise_attempts;
create trigger log_exercise_submitted
  after insert or update of submitted_at on public.exercise_attempts
  for each row execute function public.log_exercise_submitted();

-- 2 XP for a word seen for the first time, 1 XP for a review. A second
-- write for the same card within 10 seconds is not a new review.
create or replace function public.log_card_review()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_first boolean;
begin
  if new.last_reviewed_at is null then
    return null;
  end if;
  if tg_op = 'UPDATE' and new.last_reviewed_at is not distinct from old.last_reviewed_at then
    return null;
  end if;
  if exists (
    select 1 from public.learning_activity a
     where a.student_id = new.student_id
       and a.kind in ('card_new', 'card_review')
       and a.source_id = new.vocabulary_id
       and a.occurred_at > now() - interval '10 seconds'
  ) then
    return null;
  end if;

  v_first := tg_op = 'INSERT' or coalesce(old.reps, 0) = 0;
  insert into public.learning_activity (student_id, kind, source_id, xp)
  values (new.student_id, case when v_first then 'card_new' else 'card_review' end,
          new.vocabulary_id, case when v_first then 2 else 1 end);
  return null;
end;
$$;

drop trigger if exists log_card_review on public.vocabulary_progress;
create trigger log_card_review
  after insert or update of last_reviewed_at on public.vocabulary_progress
  for each row execute function public.log_card_review();

-- ---------------------------------------------------------------------------
-- Student API
-- ---------------------------------------------------------------------------

-- Active study time, sent by the app about once a minute while a lesson,
-- flashcards or an exercise are on screen and in use. The credit can never
-- exceed the wall-clock time since the previous report (so several tabs do
-- not add up), two minutes per call, or four hours a day. Earns no XP by
-- itself; it counts toward the "study for 10 minutes" mission.
create or replace function public.log_study_time(p_seconds integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid    uuid := auth.uid();
  v_credit integer := least(greatest(coalesce(p_seconds, 0), 0), 120);
  v_last   timestamptz;
  v_tz     text;
  v_today  integer;
begin
  if v_uid is null then
    return;
  end if;

  select max(occurred_at) into v_last
    from public.learning_activity
   where student_id = v_uid and kind = 'study_time';
  if v_last is not null then
    v_credit := least(v_credit, greatest(0, floor(extract(epoch from now() - v_last))::integer));
  end if;

  v_tz := public.student_time_zone(v_uid);
  select coalesce(sum(amount), 0)::integer into v_today
    from public.learning_activity
   where student_id = v_uid
     and kind = 'study_time'
     and (occurred_at at time zone v_tz)::date = (now() at time zone v_tz)::date;
  v_credit := least(v_credit, greatest(0, 14400 - v_today));

  if v_credit >= 5 then
    insert into public.learning_activity (student_id, kind, xp, amount)
    values (v_uid, 'study_time', 0, v_credit);
  end if;
end;
$$;

-- Everything Home, My Learning and Profile show about XP and streaks, for
-- the signed-in student, in their own time zone. A day's XP is the XP of
-- its activities plus the bonus of every mission completed that day. A
-- streak day is a day with any XP; the current streak is still alive if
-- the last such day was today or yesterday.
create or replace function public.learning_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid    uuid := auth.uid();
  v_tz     text;
  v_goal   integer;
  v_today  date;
  v_monday date;
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;

  v_tz := public.student_time_zone(v_uid);
  select daily_goal_xp into v_goal from public.profiles where id = v_uid;
  v_goal := coalesce(v_goal, 20);
  v_today := (now() at time zone v_tz)::date;
  v_monday := v_today - (extract(isodow from v_today)::integer - 1);

  with missions as (
    select * from public.daily_missions()
  ),
  daily as (
    select (a.occurred_at at time zone v_tz)::date as day,
           sum(a.xp)::integer as base_xp,
           count(*) filter (where a.kind = 'lesson_completed')::integer as lessons,
           count(*) filter (where a.kind = 'exercise_submitted')::integer as exercises,
           count(*) filter (where a.kind in ('card_new', 'card_review'))::integer as cards,
           count(*) filter (where a.kind = 'card_new')::integer as new_cards,
           coalesce(sum(a.amount) filter (where a.kind = 'study_time'), 0)::integer as seconds
      from public.learning_activity a
     where a.student_id = v_uid
     group by 1
  ),
  progress as (
    select d.day, m.key, m.target, m.xp,
           case m.key
             when 'lesson'    then d.lessons + d.exercises
             when 'cards'     then d.cards
             when 'new_words' then d.new_cards
             when 'minutes'   then d.seconds / 60
             else 0
           end as value
      from daily d
     cross join missions m
  ),
  days as (
    select d.day, d.base_xp + coalesce(b.bonus, 0) as xp
      from daily d
      left join (
        select day, sum(xp)::integer as bonus from progress where value >= target group by day
      ) b on b.day = d.day
  ),
  runs as (
    select max(day) as last_day, count(*)::integer as len
      from (
        select day, day - (row_number() over (order by day))::integer as grp
          from days
         where xp > 0
      ) s
     group by grp
  )
  select jsonb_build_object(
    'time_zone',    v_tz,
    'today',        v_today,
    'daily_goal',   v_goal,
    'total_xp',     coalesce((select sum(xp) from days), 0),
    'today_xp',     coalesce((select xp from days where day = v_today), 0),
    'active_today', exists (select 1 from days where day = v_today and xp > 0),
    'streak',       coalesce((select len from runs where last_day >= v_today - 1 order by last_day desc limit 1), 0),
    'best_streak',  coalesce((select max(len) from runs), 0),
    'goal_days',    (select count(*) from days where xp >= v_goal),
    'week', (
      select jsonb_agg(jsonb_build_object('date', g.day::date, 'xp', coalesce(d.xp, 0)) order by g.day)
        from generate_series(v_monday, v_monday + 6, interval '1 day') as g(day)
        left join days d on d.day = g.day::date
    ),
    'missions', (
      select jsonb_agg(jsonb_build_object(
               'key', m.key, 'target', m.target, 'xp', m.xp,
               'value', coalesce(p.value, 0), 'done', coalesce(p.value, 0) >= m.target)
             order by m.sort)
        from missions m
        left join progress p on p.key = m.key and p.day = v_today
    ),
    'lessons_completed', (select count(*) from public.learning_activity where student_id = v_uid and kind = 'lesson_completed'),
    'cards_learned',     (select count(*) from public.learning_activity where student_id = v_uid and kind = 'card_new'),
    'reviews',           (select count(*) from public.learning_activity where student_id = v_uid and kind = 'card_review'),
    'minutes_total',     coalesce((select sum(amount) / 60 from public.learning_activity where student_id = v_uid and kind = 'study_time'), 0),
    'exercises_passed',  (select count(*) from public.exercise_attempts where student_id = v_uid and passed),
    'perfect_scores',    (select count(*) from public.exercise_attempts
                           where student_id = v_uid and submitted_at is not null and max_score > 0 and score >= max_score)
  ) into v_result;

  return v_result;
end;
$$;

revoke execute on function public.student_time_zone(uuid)   from public, anon, authenticated;
revoke execute on function public.log_lesson_completed()    from public, anon, authenticated;
revoke execute on function public.log_exercise_submitted()  from public, anon, authenticated;
revoke execute on function public.log_card_review()         from public, anon, authenticated;
revoke execute on function public.daily_missions()          from public, anon;
revoke execute on function public.log_study_time(integer)   from public, anon;
revoke execute on function public.learning_stats()          from public, anon;

grant execute on function public.daily_missions()           to authenticated;
grant execute on function public.log_study_time(integer)    to authenticated;
grant execute on function public.learning_stats()           to authenticated;

-- ---------------------------------------------------------------------------
-- CEFR curriculum path (also migration 004)
-- ---------------------------------------------------------------------------

do $$
begin
  if to_regclass('public.practice_tasks') is null
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'profiles' and column_name = 'current_level_id') then
    raise exception 'Run sql/migrations/004_cefr_curriculum.sql first, then this file again (or skip it: the migration already contains these functions).';
  end if;
end;
$$;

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

revoke execute on function public.curriculum_topics(uuid, uuid)       from public, anon, authenticated;
revoke execute on function public.curriculum_path(uuid)               from public, anon;
grant execute on function public.curriculum_path(uuid)                to authenticated;

-- ---------------------------------------------------------------------------
-- Execute privileges
-- ---------------------------------------------------------------------------
-- Internal helpers are reachable only from inside the functions above, which
-- run as their owner. The API is for signed-in users only.

revoke execute on function public.grade_attempt(uuid, jsonb)        from public, anon, authenticated;
revoke execute on function public.exercise_questions_safe(uuid)     from public, anon, authenticated;
revoke execute on function public.can_take_exercise(uuid)           from public, anon;

revoke execute on function public.course_outline(uuid)              from public, anon;
revoke execute on function public.course_lesson_counts()           from public, anon;
revoke execute on function public.exercise_overview(uuid)           from public, anon;
revoke execute on function public.start_exercise_attempt(uuid)      from public, anon;
revoke execute on function public.submit_exercise_attempt(uuid, jsonb) from public, anon;
revoke execute on function public.attempt_review(uuid)              from public, anon;

grant execute on function public.can_take_exercise(uuid)            to authenticated;
grant execute on function public.course_outline(uuid)               to authenticated;
grant execute on function public.course_lesson_counts()            to authenticated;
grant execute on function public.exercise_overview(uuid)            to authenticated;
grant execute on function public.start_exercise_attempt(uuid)       to authenticated;
grant execute on function public.submit_exercise_attempt(uuid, jsonb) to authenticated;
grant execute on function public.attempt_review(uuid)               to authenticated;
