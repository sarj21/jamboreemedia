-- Outreach progress and internal-note attribution for the per-show admin.
--
-- `outreach_status` is separate from the booking status: a person can be
-- booked while still needing a confirmation, or confirmed while merely
-- considering. `reached_out_by` now records the signed-in admin who marked
-- reached out or confirmed; the old manual picker is gone.
--
-- `outcome_notes_by` attributes the internal note (shown as "Our notes") to
-- the admin who last changed it. Existing notes predate this column, so they
-- stay unattributed rather than guessing.

alter table public.appearances
	add column if not exists outreach_status text not null default 'need_to_reach_out',
	add column if not exists outcome_notes_by text;

alter table public.appearances drop constraint if exists appearances_outreach_status_check;
alter table public.appearances
	add constraint appearances_outreach_status_check
	check (outreach_status in ('need_to_reach_out', 'reached_out', 'confirmed'));

-- Rows that already had a manual reached-out attribution become reached out.
update public.appearances
set outreach_status = 'reached_out'
where reached_out_by is not null
	and outreach_status = 'need_to_reach_out';

-- Usernames are stored lowercase by the login code.
update public.appearances
set reached_out_by = lower(reached_out_by)
where reached_out_by is not null
	and reached_out_by <> lower(reached_out_by);

comment on column public.appearances.outreach_status is
	'Outreach progress: need_to_reach_out | reached_out | confirmed.';
comment on column public.appearances.outcome_notes_by is
	'Admin username who last wrote outcome_notes (shown as Our notes).';

-- Ask PostgREST to pick up the new columns immediately.
notify pgrst, 'reload schema';
