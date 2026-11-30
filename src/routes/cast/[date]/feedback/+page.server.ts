import { error, fail, redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import type { Actions, PageServerLoad } from './$types';
import { feedbackSchema } from '$lib/schema';
import { checkFeedbackPassword } from '$lib/feedback.server';
import { getSupabase } from '$lib/supabase';
import { findShow } from '$lib/shows-db';
import { showKey } from '$lib/show';

export const load: PageServerLoad = async ({ params }) => {
	// Same month-and-day slug as the booking page, so /cast/nov21/feedback
	// reads the same way as /cast/nov21.
	const show = await findShow(params.date);
	if (!show) {
		error(404, 'Show not found');
	}

	return {
		form: await superValidate(zod4(feedbackSchema)),
		date: show.date,
		slug: params.date,
		city: show.city,
		cityColor: show.cityColor,
		venue: show.venue
	};
};

export const actions: Actions = {
	default: async (event) => {
		const show = await findShow(event.params.date);
		if (!show) {
			error(404, 'Show not found');
		}

		const form = await superValidate(event, zod4(feedbackSchema));

		if (!form.valid) {
			// fail() rather than a bare object, so the invalid submit reports as a
			// failure with a 400 rather than a success with errors in the payload.
			return fail(400, { form, submitError: null });
		}

		if (!checkFeedbackPassword(form.data.password)) {
			// Cleared so the rejected password is not echoed back into the field.
			form.data.password = '';
			return fail(400, { form, submitError: 'That password is not right.' });
		}

		// Nothing but the show and the message is stored: no name, no handle, no
		// password, and the request is never logged with an IP attached to it.
		const { error: insertError } = await getSupabase()
			.from('feedback')
			.insert({
				show_date: showKey(show),
				message: form.data.message
			});

		if (insertError) {
			console.error('feedback insert error:', insertError);
			return { form, submitError: insertError.message };
		}

		redirect(303, `/cast/${event.params.date}/feedback/sent`);
	}
};
