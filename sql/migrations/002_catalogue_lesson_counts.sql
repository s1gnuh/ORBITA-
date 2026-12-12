-- ORBITA — migration 002: lesson counts for the course catalogue
--
-- Explore shows how many lessons each published course has. Students cannot
-- read public.lessons before enrolling (RLS), so the count comes from this
-- SECURITY DEFINER function, which returns numbers only, never content.
--
-- Safe to run more than once. The app works without it: Explore simply
-- leaves the count off until this has been run.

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

revoke execute on function public.course_lesson_counts() from public, anon;
grant execute on function public.course_lesson_counts() to authenticated;
