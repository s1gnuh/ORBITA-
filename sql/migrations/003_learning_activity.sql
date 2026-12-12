-- ORBITA — migration 003: learning activity, XP, streaks and daily missions
--
-- Adds the record that gamification is built on. Every row in
-- public.learning_activity is written by the database itself:
--   * a lesson marked complete          (trigger on lesson_progress)
--   * an exercise or test submitted     (trigger on exercise_attempts)
--   * a flashcard reviewed              (trigger on vocabulary_progress)
--   * active study time                 (log_study_time, clamped to wall time)
-- Students can read their own rows but have no insert, update or delete
-- path, so XP cannot be awarded through the normal API. learning_stats()
-- turns the log into XP, streaks, the daily goal and daily missions.
--
-- Existing history is backfilled once from lesson_progress,
-- exercise_attempts and vocabulary_progress, so students start with the XP
-- they have really earned. Safe to run more than once: nothing is duplicated.
--
-- The app works without this migration: Home simply leaves out the progress,
-- streak and mission sections until it has been run.

-- ---------------------------------------------------------------------------
-- Profile settings
-- ---------------------------------------------------------------------------
-- daily_goal_xp: the student's chosen daily target. time_zone: the device's
-- IANA zone, kept current by the app, so "today" and streak days follow the
-- student's own calendar rather than UTC.

alter table public.profiles add column if not exists daily_goal_xp smallint not null default 20;
alter table public.profiles add column if not exists time_zone text not null default 'UTC';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_daily_goal_xp_check') then
    alter table public.profiles
      add constraint profiles_daily_goal_xp_check check (daily_goal_xp in (10, 20, 30, 50));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_time_zone_check') then
    alter table public.profiles
      add constraint profiles_time_zone_check check (char_length(time_zone) between 1 and 64);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- The activity log
-- ---------------------------------------------------------------------------
-- Append-only, so it has created_at but no updated_at (the one exception to
-- the rule in project.md §8). source_id is the lesson, exercise or word the
-- row is about; amount is 1 for a card, the score percentage for an
-- exercise, and seconds for study time.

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

create index if not exists idx_activity_student on public.learning_activity (student_id, occurred_at desc);
create index if not exists idx_activity_source  on public.learning_activity (student_id, kind, source_id);
-- A lesson earns its XP once, however often it is un-ticked and ticked again.
create unique index if not exists uq_activity_lesson
  on public.learning_activity (student_id, source_id) where kind = 'lesson_completed';

alter table public.learning_activity enable row level security;

drop policy if exists activity_select_own on public.learning_activity;
create policy activity_select_own on public.learning_activity
  for select to authenticated
  using (student_id = auth.uid() or public.is_admin());

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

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
-- Backfill (existing history only; every insert is guarded against repeats)
-- ---------------------------------------------------------------------------

insert into public.learning_activity (student_id, kind, source_id, xp, occurred_at)
select lp.student_id, 'lesson_completed', lp.lesson_id, 20, coalesce(lp.completed_at, lp.last_viewed_at)
  from public.lesson_progress lp
 where lp.status = 'completed'
on conflict (student_id, source_id) where kind = 'lesson_completed' do nothing;

-- The first submission of an exercise on a given day earns XP; same-day
-- retakes earn none, as the trigger does from now on. Days are UTC here,
-- because no time zone was recorded before this migration.
insert into public.learning_activity (student_id, kind, source_id, xp, amount, occurred_at)
select s.student_id, 'exercise_submitted', s.exercise_id,
       case when s.nth = 1 then 10 + round(s.pct / 10.0)::integer else 0 end,
       s.pct, s.submitted_at
  from (
    select ea.student_id, ea.exercise_id, ea.submitted_at,
           case when coalesce(ea.max_score, 0) > 0
                then least(100, greatest(0, round(100 * ea.score / ea.max_score)::integer))
                else 0 end as pct,
           row_number() over (
             partition by ea.student_id, ea.exercise_id, (ea.submitted_at at time zone 'UTC')::date
             order by ea.submitted_at) as nth
      from public.exercise_attempts ea
     where ea.submitted_at is not null
  ) s
 where not exists (
   select 1 from public.learning_activity a
    where a.student_id = s.student_id
      and a.kind = 'exercise_submitted'
      and a.source_id = s.exercise_id
      and a.occurred_at = s.submitted_at
 );

-- Each word already studied was introduced once, when its card was created.
insert into public.learning_activity (student_id, kind, source_id, xp, occurred_at)
select vp.student_id, 'card_new', vp.vocabulary_id, 2, vp.created_at
  from public.vocabulary_progress vp
 where vp.reps > 0
   and not exists (
     select 1 from public.learning_activity a
      where a.student_id = vp.student_id and a.kind = 'card_new' and a.source_id = vp.vocabulary_id
   );

-- Only the most recent review of a card was ever stored; it is the one
-- review that can be backfilled honestly.
insert into public.learning_activity (student_id, kind, source_id, xp, occurred_at)
select vp.student_id, 'card_review', vp.vocabulary_id, 1, vp.last_reviewed_at
  from public.vocabulary_progress vp
 where vp.reps > 1
   and vp.last_reviewed_at is not null
   and vp.last_reviewed_at > vp.created_at + interval '10 seconds'
   and not exists (
     select 1 from public.learning_activity a
      where a.student_id = vp.student_id and a.kind = 'card_review' and a.source_id = vp.vocabulary_id
   );
