/**
 * Server-side writes for the `people` table, shared by the per-show admin and
 * the cast list. Keeping the duplicate-handle rule in one place means adding
 * someone from either screen behaves the same way.
 *
 * Kept in a `.server.ts` file so SvelteKit refuses to bundle it for the
 * browser: it imports the service-role client.
 */
import { getSupabase } from '$lib/supabase';

/** Every editable field on a person. The caller decides the values. */
export type PersonFields = {
	name: string;
	instagram: string | null;
	pronouns: string | null;
	disciplines: string | null;
	notes: string | null;
	/** Which admin is recorded as having added them. */
	addedBy: string | null;
	/** Whether we added them rather than them applying. */
	addedManually: boolean;
};

export type PersonWriteResult = {
	personId: number | null;
	/** False when an existing person with the same handle was reused. */
	created: boolean;
	error: string | null;
};

/**
 * Create a person, or hand back the existing one when the handle matches.
 *
 * Reusing rather than inserting means adding someone twice enriches one
 * record instead of splitting their history across two.
 */
export async function findOrCreatePerson(fields: PersonFields): Promise<PersonWriteResult> {
	if (fields.instagram) {
		const { data: existing, error: readError } = await getSupabase()
			.from('people')
			.select('id')
			.eq('instagram', fields.instagram)
			.maybeSingle();

		if (readError) {
			// Reported rather than swallowed: falling through to an insert here
			// would quietly create a duplicate when the lookup was the failure.
			console.error('people select failed:', readError);
			return { personId: null, created: false, error: readError.message };
		}

		if (existing) return { personId: existing.id as number, created: false, error: null };
	}

	const { data: created, error: insertError } = await getSupabase()
		.from('people')
		.insert({
			name: fields.name,
			instagram: fields.instagram,
			pronouns: fields.pronouns,
			disciplines: fields.disciplines,
			notes: fields.notes,
			added_manually: fields.addedManually,
			added_by: fields.addedBy
		})
		.select('id')
		.single();

	if (insertError) {
		console.error('people insert failed:', insertError);
		return { personId: null, created: false, error: insertError.message };
	}

	return { personId: created.id as number, created: true, error: null };
}

/**
 * Patch the person record itself. Per-show state lives on the appearance and
 * is written by the per-show admin, not here.
 */
export async function updatePerson(
	personId: number,
	fields: PersonFields
): Promise<{ error: string | null }> {
	const { error } = await getSupabase()
		.from('people')
		.update({
			name: fields.name,
			instagram: fields.instagram,
			pronouns: fields.pronouns,
			disciplines: fields.disciplines,
			notes: fields.notes,
			added_manually: fields.addedManually,
			added_by: fields.addedBy,
			updated_at: new Date().toISOString()
		})
		.eq('id', personId);

	if (error) {
		console.error('people update failed:', error);
		return { error: error.message };
	}
	return { error: null };
}
