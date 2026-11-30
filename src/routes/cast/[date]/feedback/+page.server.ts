import { error, fail, redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import type { Actions, PageServerLoad } from './$types';
import { feedbackSchema } from '$lib/schema';
import {
	checkFeedbackPassword,
	feedbackGateCookie,
	issueFeedbackGate,
	verifyFeedbackGate
} from '$lib/feedback.server';
import { getSupabase } from '$lib/supabase';
import { findShow } from '$lib/shows-db';
import { showKey } from '$lib/show';

export const load: PageServerLoad = async ({ params, cookies }) => {
	// Same month-and-day slug as the booking page, so /cast/nov21/feedback
	// reads the same way as /cast/nov21.
	const show = await findShow(params.date);
	if (!show) {
		error(404, 'Show not found');
	}

	return {
		form: await superValidate(zod4(feedbackSchema)),
		// The form only renders once the password has been entered, so the
		// gate and the form can share one URL without exposing the message box
		// to someone who has not been given the password.
		unlocked: verifyFeedbackGate(cookies.get(feedbackGateCookie.name), showKey(show)),
		date: show.date,
		slug: params.date,
		city: show.city,
		cityColor: show.cityColor,
		venue: show.venue
	};
};

export const actions: Actions = {
	/** Check the password once, then remember it in a signed cookie. */
	unlock: async ({ request, params, cookies }) => {
		const show = await findShow(params.date);
		if (!show) {
			error(404, 'Show not found');
		}

		const data = await request.formData();
		const password = String(data.get('password') ?? '');

		if (password.trim() === '') {
			return fail(400, { gateError: 'Password is required.' });
		}

		if (!checkFeedbackPassword(password)) {
			return fail(400, { gateError: 'That password is not right.' });
		}

		cookies.set(
			feedbackGateCookie.name,
			issueFeedbackGate(showKey(show)),
			feedbackGateCookie.attributes
		);

		redirect(303, `/cast/${params.date}/feedback`);
	},

	/** Write the feedback, only for a browser that has passed the gate. */
	send: async (event) => {
		const show = await findShow(event.params.date);
		if (!show) {
			error(404, 'Show not found');
		}

		// A form rendered before the cookie expired could still be submitted,
		// so the write is gated too rather than trusting the hidden form.
		if (!verifyFeedbackGate(event.cookies.get(feedbackGateCookie.name), showKey(show))) {
			redirect(303, `/cast/${event.params.date}/feedback`);
		}

		const form = await superValidate(event, zod4(feedbackSchema));

		if (!form.valid) {
			// fail() rather than a bare object, so the invalid submit reports as a
			// failure with a 400 rather than a success with errors in the payload.
			return fail(400, { form, submitError: null });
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
