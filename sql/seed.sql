-- ORBITA — reference data
-- Run after sql/policies.sql. Safe to re-run.
-- Only the CEFR levels: every course, lesson and question is authored by an
-- administrator through the application, never seeded.

insert into public.levels (code, name, description, sort_order) values
  ('Pre-A1', 'Foundation',        'First contact with English: the alphabet, sounds, numbers and a handful of everyday words.', 1),
  ('A1',     'Beginner',          'Understands and uses familiar everyday expressions and very simple phrases.',                 2),
  ('A2',     'Elementary',        'Handles simple, routine exchanges about familiar matters.',                                   3),
  ('B1',     'Intermediate',      'Copes with most situations while travelling, and describes experiences and plans.',           4),
  ('B2',     'Upper Intermediate','Interacts with fluency and spontaneity, and argues a point of view in detail.',               5),
  ('C1',     'Advanced',          'Expresses ideas fluently and precisely, and uses language flexibly for academic work.',       6),
  ('C2',     'Proficiency',       'Understands virtually everything heard or read, and expresses shades of meaning precisely.',  7)
on conflict (code) do update
  set name        = excluded.name,
      description = excluded.description,
      sort_order  = excluded.sort_order;

-- Promoting the first administrator
-- ---------------------------------
-- Accounts are created through the normal signup screen, which always produces
-- a student. Register your own account first, then run this once with your
-- email to gain access to the admin interface:
--
--   update public.profiles set role = 'admin' where email = 'you@example.com';
