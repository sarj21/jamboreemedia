import { error, redirect, type Cookies } from '@sveltejs/kit';
import { readSession, sessionCookie } from '$lib/admin';
import { toCsv } from '$lib/csv';
import { getSupabase } from '$lib/supabase';
import { listAllShows } from '$lib/shows-db';
import { findShowBySlug, showKey, showSlug, type Show } from '$lib/show';
import type { Appearance, Person } from '$lib/people';
import type { Booking } from '$lib/rows';

/**
 * Shared data loading and CSV shaping for the admin exports.
 *
 * The `+server.ts` endpoints are not covered by `/admin/+layout.server.ts`, so
 * every route calls `requireAdmin` before reading anything.
 */

export const ALL_SHOWS = 'all';
export const EXPORT_SCOPES = [
	'applied',
	'considering',
	'booked',
	'not_considering',
	'all'
] as const;
export type ExportScope = (typeof EXPORT_SCOPES)[number];

export function isExportScope(value: string | null): value is ExportScope {
	return value !== null && (EXPORT_SCOPES as readonly string[]).includes(value);
}

export function requireAdmin(cookies: Cookies): void {
	if (!readSession(cookies.get(sessionCookie.name))) {
		redirect(303, '/admin/login');
	}
}

/** Resolve `?show=` to a show, or to every show when omitted / `all`. */
export async function resolveExportShow(
	url: URL
): Promise<{ shows: Show[]; show: Show | undefined }> {
	const shows = await listAllShows();
	const requested = url.searchParams.get('show') ?? ALL_SHOWS;

	if (requested === ALL_SHOWS) return { shows, show: undefined };

	const show = findShowBySlug(shows, requested);
	if (!show) error(404, 'Show not found');

	return { shows, show };
}

function csvResponse(csv: string, filename: string): Response {
	return new Response(csv, {
		headers: {
			'Content-Type': 'text/csv; charset=utf-8',
			'Content-Disposition': `attachment; filename="${filename}"`,
			'Cache-Control': 'no-store',
			'X-Content-Type-Options': 'nosniff'
		}
	});
}

function todayStamp(): string {
	return new Date().toISOString().slice(0, 10);
}

const PERSON_COLUMNS =
	'id,name,instagram,pronouns,disciplines,notes,added_manually,added_by,created_at,updated_at';
const APPEARANCE_COLUMNS =
	'id,person_id,show_date,status,tier,busy,dropped,should_rebook,returning,reached_out_by,outreach_status,outcome_notes,outcome_notes_by,from_application,created_at,updated_at';
const BOOKING_COLUMNS =
	'id,show_date,name,pronouns,payment_handle,wants_to_defend,claim_description,created_at';

type AppearanceExportRow = {
	appearance: Appearance;
	person: Person;
	/** Missing only if the show itself has since been removed. */
	show: Show | undefined;
};

/**
 * Every field on the three records involved, flattened with a prefix so the
 * overlapping `id` / `notes` / `created_at` columns stay distinguishable.
 */
const APPEARANCE_EXPORT_COLUMNS: readonly {
	header: string;
	value: (row: AppearanceExportRow) => unknown;
}[] = [
	{ header: 'show_date', value: (row) => row.appearance.show_date },
	{ header: 'show_date_label', value: (row) => row.show?.date ?? '' },
	{ header: 'show_city', value: (row) => row.show?.city ?? '' },
	{ header: 'show_city_color', value: (row) => row.show?.cityColor ?? '' },
	{ header: 'show_venue', value: (row) => row.show?.venue ?? '' },
	{ header: 'show_time', value: (row) => row.show?.time ?? '' },
	{ header: 'show_ticket_url', value: (row) => row.show?.ticketUrl ?? '' },
	{ header: 'show_live', value: (row) => row.show?.live ?? '' },
	{ header: 'show_accepting_applications', value: (row) => row.show?.acceptingApplications ?? '' },
	{ header: 'show_booking_notes', value: (row) => row.show?.bookingNotes ?? '' },

	{ header: 'person_id', value: (row) => row.person.id },
	{ header: 'person_name', value: (row) => row.person.name },
	{ header: 'person_instagram', value: (row) => row.person.instagram },
	{ header: 'person_pronouns', value: (row) => row.person.pronouns },
	{ header: 'person_disciplines', value: (row) => row.person.disciplines },
	{ header: 'person_notes', value: (row) => row.person.notes },
	{ header: 'person_added_manually', value: (row) => row.person.added_manually },
	{ header: 'person_added_by', value: (row) => row.person.added_by },
	{ header: 'person_created_at', value: (row) => row.person.created_at },
	{ header: 'person_updated_at', value: (row) => row.person.updated_at },

	{ header: 'appearance_id', value: (row) => row.appearance.id },
	{ header: 'appearance_person_id', value: (row) => row.appearance.person_id },
	{ header: 'appearance_show_date', value: (row) => row.appearance.show_date },
	{ header: 'appearance_status', value: (row) => row.appearance.status },
	{ header: 'appearance_tier', value: (row) => row.appearance.tier },
	{ header: 'appearance_busy', value: (row) => row.appearance.busy },
	{ header: 'appearance_dropped', value: (row) => row.appearance.dropped },
	{ header: 'appearance_should_rebook', value: (row) => row.appearance.should_rebook },
	{ header: 'appearance_returning', value: (row) => row.appearance.returning },
	{ header: 'appearance_reached_out_by', value: (row) => row.appearance.reached_out_by },
	{ header: 'appearance_outreach_status', value: (row) => row.appearance.outreach_status },
	{ header: 'appearance_outcome_notes', value: (row) => row.appearance.outcome_notes },
	{ header: 'appearance_outcome_notes_by', value: (row) => row.appearance.outcome_notes_by },
	{ header: 'appearance_from_application', value: (row) => row.appearance.from_application },
	{ header: 'appearance_created_at', value: (row) => row.appearance.created_at },
	{ header: 'appearance_updated_at', value: (row) => row.appearance.updated_at }
];

/**
 * Export every appearance in one status filter, with the person and show
 * attached. `scope` of `all` is the whole cast list for the selected show.
 */
export async function exportAppearanceCsv(
	show: Show | undefined,
	shows: Show[],
	scope: ExportScope
): Promise<Response> {
	let query = getSupabase()
		.from('appearances')
		.select(`${APPEARANCE_COLUMNS}, person:people!inner(${PERSON_COLUMNS})`);

	if (scope !== 'all') query = query.eq('status', scope);
	if (show) query = query.eq('show_date', showKey(show));

	const { data, error: queryError } = await query.order('show_date', { ascending: true });

	if (queryError) {
		console.error('appearance export select failed:', queryError);
		error(500, 'Could not build the cast export');
	}

	type JoinedRow = Appearance & { person: Person | Person[] | null };

	const showByDate = new Map(shows.map((s) => [showKey(s), s]));

	const rows = ((data ?? []) as unknown as JoinedRow[])
		.map((row): AppearanceExportRow | null => {
			// PostgREST returns a to-one join as an object, but older versions
			// and some generated types use a one-element array.
			const person = Array.isArray(row.person) ? row.person[0] : row.person;
			if (!person) return null;

			const appearance = { ...row } as unknown as Record<string, unknown>;
			delete appearance.person;

			return {
				appearance: appearance as unknown as Appearance,
				person,
				show: showByDate.get(row.show_date)
			};
		})
		.filter((row): row is AppearanceExportRow => row !== null)
		.sort(
			(a, b) =>
				a.appearance.show_date.localeCompare(b.appearance.show_date) ||
				a.person.name.localeCompare(b.person.name)
		);

	const csv = toCsv([
		APPEARANCE_EXPORT_COLUMNS.map((column) => column.header),
		...rows.map((row) => APPEARANCE_EXPORT_COLUMNS.map((column) => column.value(row)))
	]);

	const label = scope === 'all' ? 'cast' : scope;
	const where = show ? showSlug(showKey(show)) : 'all-shows';

	return csvResponse(csv, `jamboree-${label}-${where}-${todayStamp()}.csv`);
}

type ClaimExportRow = {
	claim: Booking;
	/** Missing only if the show itself has since been removed. */
	show: Show | undefined;
};

/**
 * The claims form submissions for a show, including the fields the admin
 * cannot see on the cast list: payment handle and the claim itself.
 */
const CLAIM_EXPORT_COLUMNS: readonly {
	header: string;
	value: (row: ClaimExportRow) => unknown;
}[] = [
	{ header: 'show_date', value: (row) => row.claim.show_date },
	{ header: 'show_date_label', value: (row) => row.show?.date ?? '' },
	{ header: 'show_city', value: (row) => row.show?.city ?? '' },
	{ header: 'show_venue', value: (row) => row.show?.venue ?? '' },
	{ header: 'show_time', value: (row) => row.show?.time ?? '' },
	{ header: 'booking_id', value: (row) => row.claim.id },
	{ header: 'name', value: (row) => row.claim.name },
	{ header: 'pronouns', value: (row) => row.claim.pronouns },
	{ header: 'venmo', value: (row) => row.claim.payment_handle },
	{ header: 'wants_to_defend', value: (row) => row.claim.wants_to_defend },
	{ header: 'claim', value: (row) => row.claim.claim_description },
	{ header: 'submitted_at', value: (row) => row.claim.created_at }
];

export async function exportClaimsCsv(show: Show | undefined, shows: Show[]): Promise<Response> {
	let query = getSupabase().from('bookings').select(BOOKING_COLUMNS);

	if (show) query = query.eq('show_date', showKey(show));

	const { data, error: queryError } = await query
		.order('show_date', { ascending: true })
		.order('created_at', { ascending: true });

	if (queryError) {
		console.error('claims export select failed:', queryError);
		error(500, 'Could not build the claims export');
	}

	const showByDate = new Map(shows.map((s) => [showKey(s), s]));

	const rows = ((data ?? []) as Booking[]).map((claim) => ({
		claim,
		show: showByDate.get(claim.show_date)
	}));

	const csv = toCsv([
		CLAIM_EXPORT_COLUMNS.map((column) => column.header),
		...rows.map((row) => CLAIM_EXPORT_COLUMNS.map((column) => column.value(row)))
	]);

	const where = show ? showSlug(showKey(show)) : 'all-shows';

	return csvResponse(csv, `jamboree-claims-${where}-${todayStamp()}.csv`);
}
