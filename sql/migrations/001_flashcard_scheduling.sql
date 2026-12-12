-- ORBITA — migration 001: Anki-style flashcard scheduling
-- For a database created before this change. A fresh install gets the same
-- columns from sql/schema.sql and does not need this file. Safe to re-run.

alter table public.vocabulary_progress
  add column if not exists state text not null default 'new',
  add column if not exists step smallint not null default 0,
  add column if not exists ease numeric(4, 2) not null default 2.50,
  add column if not exists interval_days integer not null default 0,
  add column if not exists due_at timestamptz,
  add column if not exists reps integer not null default 0,
  add column if not exists lapses integer not null default 0,
  add column if not exists last_reviewed_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'vocabulary_progress_srs_check') then
    alter table public.vocabulary_progress
      add constraint vocabulary_progress_srs_check check (
        state in ('new', 'learning', 'review', 'relearning')
        and step >= 0 and ease >= 1.30 and interval_days >= 0
        and reps >= 0 and lapses >= 0);
  end if;
end;
$$;

create index if not exists idx_vocab_progress_due on public.vocabulary_progress (student_id, due_at);

-- Words already marked Learned under the old flashcards become review cards
-- due now, so they are checked once and then spaced out. Words marked
-- "still learning" go back to new.
update public.vocabulary_progress
   set state = 'review', interval_days = 1, due_at = now()
 where is_learned and state = 'new' and reps = 0;
