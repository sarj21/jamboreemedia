import { redirect, error } from '@sveltejs/kit';
import type { PageServerLoad, Actions } from './$types';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { applicationSchema } from '$lib/schema';
import { getSupabase } from '$lib/supabase';
import { findShow } from '$lib/shows-db';
import { isAcceptingApplications, showKey, showLogistics } from '$lib/show';
import { normalizeHandle } from '$lib/people';

/**
 * Match a handle exactly, ignoring case.
 *
 * Handles routinely contain `_`, which is a LIKE wildcard, so it and the other
 * wildcard characters are escaped. Without this, applying as `a_b` could match
 * an existing person stored as `axb`.
 */
function exactHandlePattern(handle: string): string {
	return handle.replace(/[\\%_*]/g, '\\$&');
}

export const load: PageServerLoad = async ({ params }) => {
	const show = await findShow(params.date);
	if (!show || !isAcceptingApplications(show)) {
		error(404, 'Show not open for applications');
	}

	const logistics = showLogistics(show);
	const form = await superValidate(zod4(applicationSchema));
	return {
		form,
		date: show.date,
		city: show.city,
		cityColor: show.cityColor,
		venue: show.venue,
		notes: show.bookingNotes ?? '',
		...logistics
	};
};

export const actions: Actions = {
	default: async (event) => {
		const show = await findShow(event.params.date);
		if (!show || !isAcceptingApplications(show)) {
			error(404, 'Show not open for applications');
		}

		const form = await superValidate(event, zod4(applicationSchema));

		if (!form.valid) {
			return { form, submitError: null };
		}

		const { name, instagram, disciplines, notes } = form.data;
		const supabase = getSupabase();
		const handle = normalizeHandle(instagram);
		const cleanDisciplines = disciplines?.trim() ? disciplines.trim() : null;
		const cleanNotes = notes?.trim() ? notes : null;

		// Reuse the person when we already know this handle, so applying to a
		// second show adds an appearance rather than creating a duplicate person.
		let personId: number | null = null;
		if (handle) {
			const { data: existing, error: lookupError } = await supabase
				.from('people')
				.select('id')
				.ilike('instagram', exactHandlePattern(handle))
				.limit(1);

			if (lookupError) {
				console.error('people lookup error:', lookupError);
				return { form, submitError: lookupError.message };
			}

			personId = (existing?.[0]?.id as number | undefined) ?? null;
		}

		if (personId === null) {
			const { data: created, error: personError } = await supabase
				.from('people')
				.insert({
					name,
					instagram: handle,
					disciplines: cleanDisciplines,
					notes: cleanNotes,
					added_manually: false
				})
				.select('id')
				.single();

			if (personError) {
				console.error('people insert error:', personError);
				return { form, submitError: personError.message };
			}

			personId = created.id as number;
		}

		// The application is a new appearance on this show. Ignore a duplicate:
		// submitting twice should not reset a person we have already triaged.
		const { error: appearanceError } = await supabase.from('appearances').upsert(
			{
				person_id: personId,
				show_date: showKey(show),
				status: 'applied',
				from_application: true
			},
			{ onConflict: 'person_id,show_date', ignoreDuplicates: true }
		);

		if (appearanceError) {
			console.error('appearances insert error:', appearanceError);
			return { form, submitError: appearanceError.message };
		}

		redirect(303, `/apply/${event.params.date}/success`);
	}
};
