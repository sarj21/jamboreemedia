import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getSupabase } from '$lib/supabase';
import { sessionCookie } from '$lib/admin';
import { listAllShows } from '$lib/shows-db';
import { showKey, showSlug } from '$lib/show';

const PAGE_SIZE = 25;

type FeedbackRow = {
	id: number;
	show_date: string;
	message: string;
	created_at: string;
};

/** Show metadata for a label, so an archived show still names itself. */
type ShowMeta = {
	slug: string;
	date: string;
	city: string;
	cityColor: string;
	venue: string;
};

/** PostgREST reports an unknown table as PGRST205 / 42703. */
function isMissingTable(error: { code?: string } | null): boolean {
	return error?.code === 'PGRST205' || error?.code === '42703';
}

/**
 * Rendered on the server, so it is the host's timezone. The abbreviation is
 * included rather than left implicit, otherwise a time with no zone reads as
 * local wherever it is opened.
 */
function submittedAt(iso: string): string {
	const parsed = new Date(iso);
	if (Number.isNaN(parsed.getTime())) return iso;
	return parsed.toLocaleString('en-US', {
		month: 'short',
		day: 'numeric',
		year: 'numeric',
		hour: 'numeric',
		minute: '2-digit',
		timeZoneName: 'short'
	});
}

export const load: PageServerLoad = async ({ url }) => {
	const requestedPage = Math.max(1, Number(url.searchParams.get('page')) || 1);

	const {
		data,
		error: queryError,
		count
	} = await getSupabase()
		.from('feedback')
		.select('id,show_date,message,created_at', { count: 'exact' })
		// Newest first: what was just said leads, which is the whole point of
		// checking this page.
		.order('created_at', { ascending: false })
		.range((requestedPage - 1) * PAGE_SIZE, requestedPage * PAGE_SIZE - 1);

	if (queryError) {
		if (!isMissingTable(queryError)) console.error('feedback select failed:', queryError);
		return {
			items: [],
			loadError: isMissingTable(queryError) ? null : queryError.message,
			tableMissing: isMissingTable(queryError),
			page: 1,
			total: 0,
			pageCount: 1
		};
	}

	const allShows = await listAllShows();
	const meta = new Map<string, ShowMeta>(
		allShows.map((show) => {
			const key = showKey(show);
			return [
				key,
				{
					slug: showSlug(key),
					date: show.date,
					city: show.city,
					cityColor: show.cityColor,
					venue: show.venue
				}
			];
		})
	);

	const items = ((data ?? []) as FeedbackRow[]).map((row) => ({
		id: row.id,
		showDate: row.show_date,
		message: row.message,
		submittedAt: submittedAt(row.created_at),
		show: meta.get(row.show_date) ?? null
	}));

	const total = count ?? 0;

	return {
		items,
		// The shared date picker, so this page navigates like the rest of the admin.
		showList: allShows,
		loadError: null as string | null,
		tableMissing: false,
		page: requestedPage,
		total,
		pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE))
	};
};

export const actions: Actions = {
	logout: async ({ cookies }) => {
		cookies.delete(sessionCookie.name, { path: '/' });
		redirect(303, '/admin/login');
	}
};
