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
as $
  select c.id, count(l.id)::integer
  from public.courses c
  left join public.course_modules m on m.course_id = c.id
  left join public.lessons l on l.module_id = m.id and l.is_published
  where auth.uid() is not null
    and (c.is_published or public.is_admin())
  group by c.id;
$;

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
