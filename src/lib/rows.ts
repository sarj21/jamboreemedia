/**
 * Row shapes returned by the admin load function.
 *
 * Only bookings remain here. Applications moved to the people/appearances
 * tables (see src/lib/people.ts), which are shaped differently.
 */

export type Booking = {
	id: number;
	show_date: string;
	name: string;
	pronouns: string | null;
	payment_handle: string;
	wants_to_defend: boolean;
	claim_description: string | null;
	created_at: string;
};

/**
 * A claim submission with the booked cast member it was fuzzy matched to, if
 * any. The admin displays the match so a wrong one is easy to spot.
 */
export type ClaimSubmission = Booking & {
	matched_person: { id: number; name: string } | null;
};

/**
 * A booked cast member on one show, for the "hasn't submitted yet" list.
 * Instagram is stored without the leading @.
 */
export type BookedCastMember = {
	id: number;
	name: string;
	pronouns: string | null;
	instagram: string | null;
	dropped: boolean;
};
