-- Anonymous feedback submitted from /cast/<slug>/feedback.
--
-- One row per submission, keyed to the show it was written about so the admin
-- list can say which night each note is about. Deliberately stores no author:
-- there is no name, handle, or IP column, because the form never asks for one
-- and the point is that nobody can be traced back from a row here.
--
-- `show_date` is not a foreign key. The form only ever writes a date that
-- resolved to a real show through findShow, and shows are archived rather
-- than deleted, so there is no cascade to keep in sync. Skipping the
-- constraint also keeps this migration independent of the column type on
-- `shows.show_date`.

create table if not exists public.feedback (
	id bigint generated always as identity primary key,
	show_date date not null,
	message text not null,
	created_at timestamptz not null default now()
);

create index if not exists feedback_show_date_created_at_idx
	on public.feedback (show_date desc, created_at desc);

comment on table public.feedback is
	'Anonymous feedback written from the per-show feedback form. Stores no author.';
comment on column public.feedback.show_date is
	'The show the feedback is about, in the same ISO key as shows.show_date.';

-- Row level security on, with no policies: the anon and authenticated roles can
-- read nothing here. The form and the admin both go through the service role,
-- which bypasses RLS, so the only way in is the server itself.
alter table public.feedback enable row level security;

-- Ask PostgREST to pick up the new table immediately.
notify pgrst, 'reload schema';
