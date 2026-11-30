/**
 * Loose name matching for the admin Claims tab.
 *
 * People type their name differently in the claim form than they appear on
 * the booked cast: a shortened first name, a spelling slip, a missing accent,
 * or a middle name we never stored. Exact matching would report people as
 * missing after they had already submitted, so names are compared on a few
 * forgiving signals instead.
 *
 * False positives are worse than false negatives here, because a wrong match
 * hides someone from the "hasn't submitted" list. The scoring below only
 * crosses the threshold when the names are genuinely close, and the admin
 * shows which cast member each submission matched so it can be eyeballed.
 */

/** Lowercase, strip accents and punctuation, collapse whitespace. */
export function normalizeName(raw: string): string {
	return raw
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();
}

/** Levenshtein edit distance, iterative with one row of memory. */
function editDistance(a: string, b: string): number {
	if (a === b) return 0;
	if (!a.length) return b.length;
	if (!b.length) return a.length;

	let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
	for (let i = 1; i <= a.length; i++) {
		const current = [i];
		for (let j = 1; j <= b.length; j++) {
			const cost = a[i - 1] === b[j - 1] ? 0 : 1;
			current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + cost);
		}
		previous = current;
	}
	return previous[b.length];
}

/** 0..1 similarity: 1 is identical, 0 is nothing in common. */
function similarity(a: string, b: string): number {
	if (!a || !b) return 0;
	return 1 - editDistance(a, b) / Math.max(a.length, b.length);
}

/**
 * How likely two names are the same person, from 0 to 1.
 *
 * Signals, strongest first:
 * - the normalized names are identical;
 * - the whole names are close, which covers spelling slips and extra words;
 * - the first names are equal or one is a prefix of the other ("Sam" /
 *   "Samantha", "Steve" / "Steven");
 * - the surnames match and the first names are compatible ("Jon Smith" /
 *   "John Smith"), including an initial ("J Smith").
 *
 * A shared surname is not enough on its own: "Jane Doe" and "John Doe" stay
 * apart.
 */
export function nameSimilarity(a: string, b: string): number {
	const left = normalizeName(a);
	const right = normalizeName(b);
	if (!left || !right) return 0;
	if (left === right) return 1;

	const leftParts = left.split(' ');
	const rightParts = right.split(' ');
	const leftFirst = leftParts[0];
	const rightFirst = rightParts[0];
	const leftLast = leftParts.length > 1 ? leftParts[leftParts.length - 1] : '';
	const rightLast = rightParts.length > 1 ? rightParts[rightParts.length - 1] : '';

	let best = similarity(left, right);

	const hasLeftSurname = leftParts.length > 1;
	const hasRightSurname = rightParts.length > 1;
	const oneWord = !hasLeftSurname || !hasRightSurname;
	const first = similarity(leftFirst, rightFirst);
	const firstInitial =
		(leftFirst.length === 1 && rightFirst.startsWith(leftFirst)) ||
		(rightFirst.length === 1 && leftFirst.startsWith(rightFirst));
	const firstPrefix =
		leftFirst.length >= 3 &&
		rightFirst.length >= 3 &&
		(leftFirst.startsWith(rightFirst) || rightFirst.startsWith(leftFirst));
	const namesMatch = hasLeftSurname && hasRightSurname && similarity(leftLast, rightLast) >= 0.85;

	if (oneWord) {
		// A one-word submission is usually just the first name, so compare
		// first names even when the other side has a surname.
		best = Math.max(best, first);
		if (firstPrefix) best = Math.max(best, 0.9);
	} else if (namesMatch) {
		// Same surname plus a compatible first name. "Jon Smith" / "John
		// Smith" counts; "Jane Doe" / "John Doe" deliberately does not.
		if (first >= 0.7) best = Math.max(best, 0.7 + 0.25 * first);
		else if (firstInitial) best = Math.max(best, 0.82);
		if (firstPrefix) best = Math.max(best, 0.9);
	} else {
		// An initial standing in for the surname: "Sarah K" / "Sarah Klein".
		const surnameInitial =
			hasLeftSurname &&
			hasRightSurname &&
			((leftLast.length === 1 && rightLast.startsWith(leftLast)) ||
				(rightLast.length === 1 && leftLast.startsWith(rightLast)));
		if (surnameInitial && first >= 0.7) best = Math.max(best, 0.8);
	}

	return best;
}

/** Above this score, two names are treated as the same person. */
const MATCH_THRESHOLD = 0.76;

/**
 * The closest candidate at or above the threshold, or null.
 *
 * Ties resolve to the first candidate, so the caller can keep a stable order
 * (the cast query sorts by name) rather than flipping between matches.
 */
export function bestNameMatch<T extends { name: string }>(
	name: string,
	candidates: readonly T[]
): { candidate: T; score: number } | null {
	let best: { candidate: T; score: number } | null = null;

	for (const candidate of candidates) {
		const score = nameSimilarity(name, candidate.name);
		if (score < MATCH_THRESHOLD) continue;
		if (!best || score > best.score) best = { candidate, score };
	}

	return best;
}
