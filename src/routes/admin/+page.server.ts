import { error, fail, redirect, type Cookies } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getSupabase } from '$lib/supabase';
import { readSession, sessionCookie } from '$lib/admin';
import { listActiveShows, listAllShows } from '$lib/shows-db';
import { findShowBySlug, showKey, showSlug, type Show } from '$lib/show';
import type { Booking, BookedCastMember, ClaimSubmission } from '$lib/rows';
import { bestNameMatch } from '$lib/name-match';
import {
	isOutreachStatus,
	normalizeHandle,
	STATUSES,
	toOutreachStatus,
	toStatus,
	toTier,
	type Appearance,
	type Person,
	type PersonHistory,
	type PersonWithAppearance,
	type Status
} from '$lib/people';
import { findOrCreatePerson, updatePerson } from '$lib/people.server';

const PAGE_SIZE = 25;

/**
 * The pseudo-show that means "every show": the default view, and the tab that
 * replaces the old /admin/people index.
 */
const ALL = 'all';

/** Admin tabs are named after what they read: cast | claims | feedback. */
type Tab = 'people' | 'bookings' | 'feedback';

function isTab(value: string | null): value is Tab {
	return value === 'bookings' || value === 'people' || value === 'feedback';
}

/** Sub-filter on the per-show list. Defaults to the working list. */
type Scope = 'applied' | 'considering' | 'booked' | 'not_considering' | 'all';

const SCOPES: readonly Scope[] = ['applied', 'considering', 'booked', 'not_considering', 'all'];

function isScope(value: string | null): value is Scope {
	return value !== null && (SCOPES as readonly string[]).includes(value);
}

/** PostgREST reports an unknown relation/column as PGRST205 / 42703. */
function isMissingColumn(error: { code?: string } | null): boolean {
	return error?.code === 'PGRST205' || error?.code === '42703';
}

const PERSON_COLUMNS =
	'id,name,instagram,pronouns,disciplines,notes,added_manually,added_by,created_at';
const APPEARANCE_COLUMNS =
	'id,person_id,show_date,status,tier,busy,dropped,should_rebook,returning,reached_out_by,outreach_status,outcome_notes,outcome_notes_by,from_application,created_at';

/** One anonymous note on the Feedback tab. */
type FeedbackNote = {
	id: number;
	message: string;
	created_at: string;
};

const empty = {
	bookings: [] as ClaimSubmission[],
	/** Anonymous notes for the selected show, on the Feedback tab. */
	feedback: [] as FeedbackNote[],
	/** Booked cast with no matching claim submission, for the bottom of the tab. */
	missingClaims: [] as BookedCastMember[],
	people: [] as PersonWithAppearance[],
	/** The cast list, only populated when a show is not selected. */
	cast: [] as PersonHistory[],
	/** Search box value for the cast list. */
	q: '',
	loadError: null as string | null,
	tableMissing: false,
	page: 1,
	total: 0,
	counts: { all: 0, applied: 0, considering: 0, booked: 0, not_considering: 0 },
	scope: 'applied' as Scope,
	pageSize: PAGE_SIZE,
	bookedTotal: 0,
	consideringTotal: 0
};

/**
 * Resolve which show a request refers to.
 *
 * Form actions post to `?/action`, which drops the query string, so the slug is
 * carried in a hidden field. The query string is only a fallback.
 *
 * A missing choice now means `all` rather than the first show: the cast list is
 * the default view, so an empty URL lands there instead of on an arbitrary
 * date. `show` is undefined for `all`, and callers decide whether that is valid
 * for what they are about to do.
 */
async function resolveShow(
	url: URL,
	form: FormData | null,
	preloaded?: Show[]
): Promise<{ slug: string; show: Show | undefined }> {
	const allShows = preloaded ?? (await listAllShows());
	const posted = form?.get('show');
	const slug =
		typeof posted === 'string' && posted ? posted : (url.searchParams.get('show') ?? ALL);
	return { slug, show: slug === ALL ? undefined : findShowBySlug(allShows, slug) };
}

function clampPage(raw: string | null): number {
	const n = Number(raw);
	return Number.isInteger(n) && n > 0 ? n : 1;
}

/** An appearance id from the form, validated as a positive integer. */
function appearanceIdFrom(form: FormData): number {
	return Number(form.get('appearance'));
}

/** The signed-in admin, for note and outreach attribution. */
function currentUsername(cookies: Cookies): string | null {
	return readSession(cookies.get(sessionCookie.name))?.username ?? null;
}

/** Read one appearance for the edit action, so we can detect real changes. */
async function findAppearance(
	show: Show,
	appearanceId: number
): Promise<{ appearance: Appearance | null; error: string | null }> {
	if (!Number.isInteger(appearanceId) || appearanceId <= 0) {
		return { appearance: null, error: 'Invalid appearance id' };
	}

	const { data, error } = await getSupabase()
		.from('appearances')
		.select(APPEARANCE_COLUMNS)
		.eq('id', appearanceId)
		.eq('show_date', showKey(show))
		.maybeSingle();

	if (error) {
		console.error('appearance read failed:', error);
		return { appearance: null, error: error.message };
	}

	return { appearance: (data as Appearance | null) ?? null, error: null };
}

/** What the admin page renders, before the show list is added. */
type AdminPageData = typeof empty & {
	tab: Tab;
	selected: string;
	scope: Scope;
	counts: Record<'all' | Status, number>;
};

export const load: PageServerLoad = async ({ url }) => {
	// Fetched once and handed to both the resolver and the page, so the show
	// tabs and the move targets are rendered from the same read. The active
	// list is separate: archived shows stay clickable in the tab bar, but they
	// are not valid destinations for a new appearance.
	const [allShows, activeShows] = await Promise.all([listAllShows(), listActiveShows()]);
	const result = await loadAdmin(url, allShows);
	return { ...result, showList: allShows, activeShowList: activeShows };
};

async function loadAdmin(url: URL, allShows: Show[]): Promise<AdminPageData> {
	const { slug, show } = await resolveShow(url, null, allShows);

	const tabParam = url.searchParams.get('tab');
	const tab: Tab = isTab(tabParam) ? tabParam : 'people';

	/*
	 * The cast list. Claims only mean anything against one show, so `all`
	 * always lands here regardless of the tab in the URL.
	 */
	if (slug === ALL) {
		return { ...(await loadCast(url, allShows)), tab: 'people', selected: ALL };
	}

	// An unknown slug matches nothing rather than erroring.
	const showDate = show ? showKey(show) : '1970-01-01';

	if (tab === 'bookings') {
		const [bookingsResult, castResult] = await Promise.all([
			getSupabase()
				.from('bookings')
				.select(
					'id,show_date,name,pronouns,payment_handle,wants_to_defend,claim_description,created_at'
				)
				.eq('show_date', showDate)
				.order('created_at', { ascending: true }),
			// Who we actually booked, so submissions can be matched back to
			// the cast and the ones still outstanding can be listed.
			getSupabase()
				.from('appearances')
				.select('dropped, person:people!inner(id,name,pronouns,instagram)')
				.eq('show_date', showDate)
				.eq('status', 'booked')
		]);

		if (bookingsResult.error) {
			console.error('bookings select failed:', bookingsResult.error);
			return { ...empty, tab, selected: slug, loadError: bookingsResult.error.message };
		}

		if (castResult.error) {
			// The submissions are still worth showing; only the "not submitted
			// yet" panel depends on the cast read.
			console.error('booked cast select failed:', castResult.error);
		}

		type CastPersonRow = Pick<Person, 'id' | 'name' | 'pronouns' | 'instagram'>;
		type BookedRow = {
			dropped: boolean;
			person: CastPersonRow | CastPersonRow[] | null;
		};

		const bookedCast = ((castResult.data ?? []) as unknown as BookedRow[])
			.map((row): BookedCastMember | null => {
				const person = Array.isArray(row.person) ? row.person[0] : row.person;
				if (!person) return null;
				return { ...person, dropped: row.dropped };
			})
			.filter((person): person is BookedCastMember => person !== null)
			.sort((a, b) => a.name.localeCompare(b.name));

		const bookings = (bookingsResult.data ?? []) as Booking[];
		const matchedIds = new Set<number>();

		const submissions: ClaimSubmission[] = bookings.map((booking) => {
			const match = bestNameMatch(booking.name, bookedCast);
			if (match) matchedIds.add(match.candidate.id);
			return {
				...booking,
				matched_person: match ? { id: match.candidate.id, name: match.candidate.name } : null
			};
		});

		// Dropped people are not expected to submit; everyone else booked is.
		const activeCast = bookedCast.filter((person) => !person.dropped);
		const missingClaims = activeCast.filter((person) => !matchedIds.has(person.id));

		return {
			...empty,
			tab,
			selected: slug,
			bookings: submissions,
			missingClaims,
			bookedTotal: activeCast.length,
			// The header reads total for the bookings count; this tab isn't paginated.
			total: submissions.length
		};
	}

	if (tab === 'feedback') {
		const { data, error } = await getSupabase()
			.from('feedback')
			.select('id,message,created_at')
			.eq('show_date', showDate)
			// Newest first: the freshest note is the one worth reading.
			.order('created_at', { ascending: false });

		if (error) {
			console.error('feedback select failed:', error);
			return { ...empty, tab, selected: slug, loadError: error.message };
		}

		const feedback = (data ?? []) as FeedbackNote[];
		return {
			...empty,
			tab,
			selected: slug,
			feedback,
			// The header reads total for the note count; this tab isn't paginated.
			total: feedback.length
		};
	}

	// People: paginated, filtered to one status, newest first.
	const requestedPage = clampPage(url.searchParams.get('page'));

	const scopeParam = url.searchParams.get('scope');
	const scope: Scope = isScope(scopeParam) ? scopeParam : 'applied';

	// Counts for the tab labels, so they reflect the whole show rather than the
	// rows on this page.
	const countFor = async (status: Status | 'all') => {
		let query = getSupabase()
			.from('appearances')
			.select('id', { count: 'exact', head: true })
			.eq('show_date', showDate);
		if (status !== 'all') query = query.eq('status', status);
		const { count } = await query;
		return count ?? 0;
	};

	const [allCount, appliedCount, consideringCount, bookedCount, noCount] = await Promise.all([
		countFor('all'),
		countFor('applied'),
		countFor('considering'),
		countFor('booked'),
		countFor('not_considering')
	]);

	// Appearances are the paginated unit; people are joined in behind them.
	let appearanceQuery = getSupabase()
		.from('appearances')
		.select(`${APPEARANCE_COLUMNS}, person:people!inner(${PERSON_COLUMNS})`, {
			count: 'exact'
		})
		.eq('show_date', showDate)
		// Most committed first, then newest: who needs a decision surfaces at
		// the top of the default tab.
		.order('status', { ascending: true })
		.order('created_at', { ascending: false })
		.range((requestedPage - 1) * PAGE_SIZE, requestedPage * PAGE_SIZE - 1);

	if (scope !== 'all') appearanceQuery = appearanceQuery.eq('status', scope);

	const { data, error, count } = await appearanceQuery;

	if (error) {
		if (!isMissingColumn(error)) console.error('appearances select failed:', error);
		return {
			...empty,
			tab,
			selected: slug,
			scope,
			loadError: isMissingColumn(error) ? null : error.message,
			tableMissing: isMissingColumn(error)
		};
	}

	const total = count ?? 0;
	const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
	const page = Math.min(requestedPage, pageCount);

	const rows = (data ?? []) as unknown as (Appearance & {
		person: Person | Person[] | null;
	})[];

	/** Flatten PostgREST's to-one join, which arrives as object or array. */
	const flatten = (row: (typeof rows)[number]): PersonWithAppearance | null => {
		const joined = Array.isArray(row.person) ? row.person[0] : row.person;
		if (!joined) return null;
		// Drop the join key so the remaining fields are the appearance itself.
		const appearance = { ...row } as Record<string, unknown>;
		delete appearance.person;
		return { ...(joined as Person), appearance: appearance as Appearance };
	};

	if (page !== requestedPage) {
		// Past the end (stale link, or rows deleted): fall back to the last page.
		const last = await appearanceQuery.range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
		const lastRows = (last.data ?? []) as unknown as (Appearance & {
			person: Person | Person[] | null;
		})[];
		return {
			...empty,
			tab,
			selected: slug,
			scope,
			counts: {
				all: allCount,
				applied: appliedCount,
				considering: consideringCount,
				booked: bookedCount,
				not_considering: noCount
			},
			people: lastRows.map(flatten).filter((p): p is PersonWithAppearance => p !== null),
			total,
			page
		};
	}

	return {
		...empty,
		tab,
		selected: slug,
		scope,
		counts: {
			all: allCount,
			applied: appliedCount,
			considering: consideringCount,
			booked: bookedCount,
			not_considering: noCount
		},
		people: rows.map(flatten).filter((p): p is PersonWithAppearance => p !== null),
		total,
		page
	};
}

/** Look up city/venue per ISO date so the cast list can label history. */
function showMetaByDate(
	allShows: Show[]
): Map<string, { slug: string; city: string; venue: string }> {
	return new Map(
		allShows.map((s) => [
			showKey(s),
			{ slug: showSlug(showKey(s)), city: s.city, venue: s.venue || 'TBC' }
		])
	);
}

/**
 * Reduce a search box value to something safe to splice into a raw PostgREST
 * filter. Anything that is filter syntax is dropped, so a value like
 * `', name.ilike.*` can only ever search for those literal characters rather
 * than altering the filter.
 *
 * Apostrophes are excluded even though names may contain them: they terminate
 * the value inside PostgREST's filter grammar and return a 500. Searching for
 * "O'Brien" therefore matches nothing, which is acceptable next to the filter
 * erroring out.
 *
 * Returns null when nothing usable is left, so an input of pure punctuation
 * lists everyone rather than building a filter out of nothing.
 */
function searchTerm(raw: string): string | null {
	const cleaned = raw
		.replace(/[^a-z0-9 _@.-]/gi, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	return cleaned === '' ? null : cleaned;
}

/**
 * The cast list: one card per person, newest-free name order, with every show
 * they have been on attached.
 *
 * This is the old /admin/people index, now reachable as `?show=all` so the
 * whole admin is one page with a date picker rather than a page you have to
 * navigate to. Search and pagination ride along in the query string.
 */
async function loadCast(url: URL, allShows: Show[]): Promise<AdminPageData> {
	const meta = showMetaByDate(allShows);

	const q = (url.searchParams.get('q') ?? '').trim();
	const requestedPage = clampPage(url.searchParams.get('page'));

	// People are the unit here, so a person with no appearance still lists:
	// someone added by hand from this screen is not on any show yet.
	let query = getSupabase()
		.from('people')
		.select(`${PERSON_COLUMNS}, appearances(${APPEARANCE_COLUMNS})`, { count: 'exact' })
		.order('name', { ascending: true })
		.range((requestedPage - 1) * PAGE_SIZE, requestedPage * PAGE_SIZE - 1);

	const term = searchTerm(q);
	if (term) {
		// PostgREST needs the conditions comma-separated but unparenthesised:
		// supabase-js wraps the filter in its own parentheses, so adding a
		// second pair produces `or=((...))`, which PostgREST rejects.
		query = query.or(`name.ilike.*${term}*,instagram.ilike.*${term}*`);
	}

	const { data, error, count } = await query;

	if (error) {
		if (!isMissingColumn(error)) console.error('people index query failed:', error);
		return {
			...empty,
			tab: 'people',
			selected: ALL,
			q,
			page: 1,
			loadError: isMissingColumn(error) ? null : error.message,
			tableMissing: isMissingColumn(error)
		};
	}

	type Row = Person & { appearances: Appearance[] | null };

	const cast = ((data ?? []) as unknown as Row[]).map((p) => ({
		...p,
		instagram: normalizeHandle(p.instagram),
		// Embedded `order()` inside a nested select is rejected by this
		// PostgREST version, so appearances come back unordered and are sorted
		// here, most recent show first.
		appearances: (p.appearances ?? [])
			.map((a) => ({
				...a,
				city: meta.get(a.show_date)?.city ?? null,
				venue: meta.get(a.show_date)?.venue ?? null
			}))
			.sort((a, b) => b.show_date.localeCompare(a.show_date))
	}));

	const total = count ?? 0;

	return {
		...empty,
		tab: 'people',
		selected: ALL,
		cast,
		q,
		page: requestedPage,
		total,
		pageSize: PAGE_SIZE
	};
}

/**
 * Apply a patch to one appearance, scoped by show as well as id so a stale tab
 * can't edit another show's row. Returns a failure to pass to `fail()`, or null.
 */
async function patchAppearance(
	action: string,
	show: Show,
	appearanceId: number,
	patch: Record<string, unknown>
): Promise<{ status: number; actionError: string } | null> {
	if (!Number.isInteger(appearanceId) || appearanceId <= 0) {
		return { status: 400, actionError: 'Invalid appearance id' };
	}

	const { data, error } = await getSupabase()
		.from('appearances')
		.update(patch)
		.eq('id', appearanceId)
		.eq('show_date', showKey(show))
		.select('id');

	if (error) {
		console.error(`appearances ${action} update failed:`, error);
		return { status: 500, actionError: error.message };
	}

	// PostgREST reports success even when the filters matched nothing.
	if (!data || data.length === 0) {
		console.error(`${action}: no appearance id=${appearanceId} for show ${show.date}`);
		return { status: 404, actionError: 'That row no longer exists. Reload to refresh the list.' };
	}

	return null;
}

async function runPatch(
	action: string,
	show: Show,
	appearanceId: number,
	patch: Record<string, unknown>
): Promise<{ actionOk: true } | ReturnType<typeof fail>> {
	const failure = await patchAppearance(action, show, appearanceId, patch);
	return failure ? fail(failure.status, failure) : { actionOk: true };
}

export const actions: Actions = {
	logout: async ({ cookies }) => {
		cookies.delete(sessionCookie.name, { path: '/' });
		redirect(303, '/admin/login');
	},

	/** Move someone to a status on this show. */
	status: async ({ request, url }) => {
		const form = await request.formData();
		const { show } = await resolveShow(url, form);
		if (!show) error(404, 'Show not found');

		const raw = String(form.get('status') ?? '');
		if (!STATUSES.includes(raw as Status)) {
			return fail(400, { actionError: 'Invalid status' });
		}

		return runPatch('status', show, appearanceIdFrom(form), { status: raw });
	},

	/** Flag a big/small name, or clear the tier. */
	tier: async ({ request, url }) => {
		const form = await request.formData();
		const { show } = await resolveShow(url, form);
		if (!show) error(404, 'Show not found');

		return runPatch('tier', show, appearanceIdFrom(form), { tier: toTier(form.get('tier')) });
	},

	/** Toggle an independent post-show flag: dropped out / would come back. */
	flag: async ({ request, url }) => {
		const form = await request.formData();
		const { show } = await resolveShow(url, form);
		if (!show) error(404, 'Show not found');

		const field = form.get('field');
		if (
			field !== 'dropped' &&
			field !== 'busy' &&
			field !== 'should_rebook' &&
			field !== 'returning'
		) {
			return fail(400, { actionError: 'Invalid field' });
		}

		const value = form.get('value') === 'true';
		return runPatch('flag', show, appearanceIdFrom(form), { [field]: value });
	},

	/** Move outreach progress forward, recording who marked reached out. */
	outreach: async ({ request, url, cookies }) => {
		const form = await request.formData();
		const { show } = await resolveShow(url, form);
		if (!show) error(404, 'Show not found');

		const raw = form.get('outreach_status');
		if (!isOutreachStatus(raw)) {
			return fail(400, { actionError: 'Invalid outreach status' });
		}

		const username = currentUsername(cookies);
		if (!username) return fail(401, { actionError: 'Sign in again to update outreach' });

		return runPatch('outreach', show, appearanceIdFrom(form), {
			outreach_status: raw,
			reached_out_by: raw === 'need_to_reach_out' ? null : username,
			updated_at: new Date().toISOString()
		});
	},

	/** Edit every field on the person and their appearance for this show. */
	edit: async ({ request, url, cookies }) => {
		const form = await request.formData();
		const { show } = await resolveShow(url, form);
		if (!show) error(404, 'Show not found');

		const username = currentUsername(cookies);
		if (!username) return fail(401, { actionError: 'Sign in again to edit' });

		const personId = Number(form.get('person'));
		if (!Number.isInteger(personId) || personId <= 0) {
			return fail(400, { actionError: 'Invalid person id' });
		}

		const name = String(form.get('name') ?? '').trim();
		if (!name) return fail(400, { editError: 'Name is required', field: 'name' });

		const trimmed = (v: FormDataEntryValue | null) => {
			const s = String(v ?? '').trim();
			return s === '' ? null : s;
		};

		const appearanceId = appearanceIdFrom(form);
		let appearancePatch: Record<string, unknown> | null = null;
		if (Number.isInteger(appearanceId) && appearanceId > 0) {
			const { appearance, error: readError } = await findAppearance(show, appearanceId);
			if (readError) return fail(500, { actionError: readError });
			if (!appearance) {
				return fail(404, {
					actionError: 'That row no longer exists. Reload to refresh the list.'
				});
			}

			const nextNotes = trimmed(form.get('outcome_notes'));
			const notesChanged = (nextNotes ?? '') !== (appearance.outcome_notes ?? '');
			const nextOutreach = toOutreachStatus(
				form.get('outreach_status'),
				appearance.outreach_status
			);
			const outreachChanged = nextOutreach !== appearance.outreach_status;

			appearancePatch = {
				status: toStatus(form.get('status')),
				tier: toTier(form.get('tier')),
				outreach_status: nextOutreach,
				outcome_notes: nextNotes,
				dropped: form.get('dropped') === 'true',
				busy: form.get('busy') === 'true',
				should_rebook: form.get('should_rebook') === 'true',
				returning: form.get('returning') === 'true',
				updated_at: new Date().toISOString()
			};

			// Attribute the note only when its text really changed, so saving
			// unrelated fields leaves the original author in place.
			if (notesChanged) appearancePatch.outcome_notes_by = nextNotes ? username : null;
			if (outreachChanged) {
				appearancePatch.reached_out_by = nextOutreach === 'need_to_reach_out' ? null : username;
			}
		}

		const { error: personError } = await updatePerson(personId, {
			name,
			instagram: normalizeHandle(form.get('instagram')),
			pronouns: trimmed(form.get('pronouns')),
			disciplines: trimmed(form.get('disciplines')),
			notes: trimmed(form.get('notes')),
			addedManually: form.get('added_manually') === 'true',
			addedBy: trimmed(form.get('added_by'))
		});

		if (personError) {
			return fail(500, { actionError: personError });
		}

		if (appearancePatch) {
			const failure = await patchAppearance('edit', show, appearanceId, appearancePatch);
			if (failure) return fail(failure.status, failure);
		}

		return { actionOk: true };
	},

	/**
	 * Move this appearance to another show, or copy it there and leave this one
	 * alone. `mode` is 'move' or 'copy'.
	 */
	transfer: async ({ request, url }) => {
		const form = await request.formData();
		const { show } = await resolveShow(url, form);
		if (!show) error(404, 'Show not found');

		const targetSlug = String(form.get('target') ?? '');
		// Archived shows are hidden everywhere else, so they are not valid
		// destinations either.
		const target = findShowBySlug(await listActiveShows(), targetSlug);
		if (!target) return fail(400, { actionError: 'Pick a show to move to' });
		if (target.showDate === show.showDate) {
			return fail(400, { actionError: 'That is the show they are already on' });
		}

		const mode = form.get('mode') === 'copy' ? 'copy' : 'move';
		const appearanceId = appearanceIdFrom(form);
		if (!Number.isInteger(appearanceId) || appearanceId <= 0) {
			return fail(400, { actionError: 'Invalid appearance id' });
		}

		const targetDate = target.showDate ?? showKey(target);

		// Read first so a copy carries the same state onto the new show.
		const { data: rows, error: readError } = await getSupabase()
			.from('appearances')
			.select(APPEARANCE_COLUMNS)
			.eq('id', appearanceId)
			.eq('show_date', showKey(show));

		if (readError) {
			console.error('appearance read failed:', readError);
			return fail(500, { actionError: readError.message });
		}
		const source = (rows ?? [])[0] as Appearance | undefined;
		if (!source) return fail(404, { actionError: 'That row no longer exists.' });

		if (mode === 'copy') {
			const { error: copyError } = await getSupabase().from('appearances').insert({
				person_id: source.person_id,
				show_date: targetDate,
				status: source.status,
				tier: source.tier,
				dropped: source.dropped,
				busy: source.busy,
				should_rebook: source.should_rebook,
				returning: source.returning,
				reached_out_by: source.reached_out_by,
				outreach_status: source.outreach_status,
				outcome_notes: source.outcome_notes,
				outcome_notes_by: source.outcome_notes_by,
				from_application: source.from_application
			});

			if (copyError) {
				// The unique (person_id, show_date) index makes a second copy fail.
				console.error('appearance copy failed:', copyError);
				return fail(400, { actionError: `They are already on ${target.city}.` });
			}
		} else {
			// Move: re-point this appearance at the other show. On conflict means
			// they are already listed there, so this would create a duplicate.
			const { error: moveError } = await getSupabase()
				.from('appearances')
				.update({ show_date: targetDate, updated_at: new Date().toISOString() })
				.eq('id', appearanceId);

			if (moveError) {
				if (moveError.code === '23505') {
					return fail(400, { actionError: `They are already on ${target.city}.` });
				}
				console.error('appearance move failed:', moveError);
				return fail(500, { actionError: moveError.message });
			}
		}

		return { actionOk: true, movedTo: targetSlug, mode };
	},

	/**
	 * Add someone by hand.
	 *
	 * From the cast list the show picker decides whether they also go straight
	 * onto a show; from a show's own list the checkbox does. Either way this
	 * only inserts: an existing person keeps every appearance they already
	 * have.
	 */
	add: async ({ request, url, cookies }) => {
		const form = await request.formData();
		const { slug, show } = await resolveShow(url, form);

		if (!show && slug !== ALL) error(404, 'Show not found');

		const onThisShow = form.get('on_this_show') === 'true';

		// On the cast list there is no show in the URL, so a target picked in
		// the form stands in for it. On a show's own page the checkbox decides.
		let target = show;
		if (!show && slug === ALL) {
			const targetSlug = String(form.get('add_show') ?? '').trim();
			if (targetSlug) {
				target = findShowBySlug(await listActiveShows(), targetSlug);
				if (!target) return fail(400, { actionError: 'Pick a show from the list' });
			}
		}

		const attach = show ? onThisShow : Boolean(target);

		const name = String(form.get('name') ?? '').trim();
		if (!name) return fail(400, { addError: 'Name is required', field: 'name' });

		const trimmed = (v: FormDataEntryValue | null) => {
			const s = String(v ?? '').trim();
			return s === '' ? null : s;
		};

		const {
			personId,
			created,
			error: personError
		} = await findOrCreatePerson({
			name,
			instagram: normalizeHandle(form.get('instagram')),
			pronouns: trimmed(form.get('pronouns')),
			disciplines: trimmed(form.get('disciplines')),
			notes: trimmed(form.get('notes')),
			addedBy: trimmed(form.get('added_by')),
			addedManually: true
		});

		if (personError || !personId) {
			return fail(500, { actionError: personError ?? 'Could not add that person' });
		}

		if (attach && target) {
			const username = currentUsername(cookies);
			if (!username) return fail(401, { actionError: 'Sign in again to add someone' });

			const status = toStatus(form.get('status'));
			const outreachStatus = toOutreachStatus(form.get('outreach_status'));
			const outcomeNotes = trimmed(form.get('outcome_notes'));

			const { error: appearanceError } = await getSupabase()
				.from('appearances')
				.insert({
					person_id: personId,
					show_date: showKey(target),
					status,
					tier: toTier(form.get('tier')),
					outreach_status: outreachStatus,
					reached_out_by: outreachStatus === 'need_to_reach_out' ? null : username,
					outcome_notes: outcomeNotes,
					outcome_notes_by: outcomeNotes ? username : null,
					from_application: false
				});

			if (appearanceError) {
				console.error('appearances insert failed:', appearanceError);
				return fail(400, { actionError: `They are already on ${target.city}.` });
			}
		}

		return {
			added: true,
			alreadyExisted: !created,
			addedTo: attach && target ? target.city : null
		};
	},

	/**
	 * Add an existing person to one more show.
	 *
	 * A person can be on any number of shows, so this always inserts a new
	 * appearance and never touches the ones they already have. The unique
	 * (person_id, show_date) index turns a repeat into a friendly message.
	 */
	addToShow: async ({ request, cookies }) => {
		const form = await request.formData();

		const username = currentUsername(cookies);
		if (!username) return fail(401, { actionError: 'Sign in again to add someone' });

		const personId = Number(form.get('person'));
		if (!Number.isInteger(personId) || personId <= 0) {
			return fail(400, { actionError: 'Invalid person id' });
		}

		const targetSlug = String(form.get('target') ?? '');
		const target = findShowBySlug(await listActiveShows(), targetSlug);
		if (!target) return fail(400, { actionError: 'Pick a show to add them to' });

		const { error: insertError } = await getSupabase()
			.from('appearances')
			.insert({
				person_id: personId,
				show_date: showKey(target),
				status: toStatus(form.get('status')),
				from_application: false
			});

		if (insertError) {
			if (insertError.code === '23505') {
				return fail(400, { actionError: `They are already on ${target.city}.` });
			}
			console.error('appearance add-to-show failed:', insertError);
			return fail(500, { actionError: insertError.message });
		}

		return { addedTo: target.city };
	},

	/**
	 * Edit a person from the cast list, where there is no show in play.
	 *
	 * Separate from `edit` above because that one also patches an appearance
	 * and refuses to run without an appearance id, which a card on `?show=all`
	 * does not have. The person half is the same write either way.
	 */
	editPerson: async ({ request, cookies }) => {
		const form = await request.formData();

		const username = currentUsername(cookies);
		if (!username) return fail(401, { editError: 'Sign in again to edit' });

		const personId = Number(form.get('person'));
		if (!Number.isInteger(personId) || personId <= 0) {
			return fail(400, { editError: 'Invalid person id' });
		}

		const name = String(form.get('name') ?? '').trim();
		if (!name) return fail(400, { editError: 'Name is required', field: 'name' });

		const trimmed = (v: FormDataEntryValue | null) => {
			const s = String(v ?? '').trim();
			return s === '' ? null : s;
		};

		const { error: personError } = await updatePerson(personId, {
			name,
			instagram: normalizeHandle(form.get('instagram')),
			pronouns: trimmed(form.get('pronouns')),
			disciplines: trimmed(form.get('disciplines')),
			notes: trimmed(form.get('notes')),
			addedManually: form.get('added_manually') === 'true',
			addedBy: trimmed(form.get('added_by'))
		});

		if (personError) return fail(500, { editError: personError });

		return { edited: true };
	}
};
