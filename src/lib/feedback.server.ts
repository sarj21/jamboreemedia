/**
 * The password gate on the anonymous feedback form.
 *
 * Kept in a `.server.ts` file so SvelteKit refuses to bundle it for the
 * browser: a client-side check would mean shipping the password to everyone
 * who loads the page, which would not be much of a gate.
 *
 * Only the write side needs this, so it stays out of schema.ts, which the
 * client validates against.
 */
import { timingSafeEqual } from 'node:crypto';
import { env } from '$env/dynamic/private';

/**
 * Used when FEEDBACK_PASSWORD is unset, so a deploy that forgets the variable
 * still opens the form rather than rejecting every submission with no way to
 * tell why. Set the variable to change the password without a code deploy.
 */
const FALLBACK_PASSWORD = 'debateme';

/** The password the feedback form currently accepts. */
export function feedbackPassword(): string {
	return env.FEEDBACK_PASSWORD?.trim() || FALLBACK_PASSWORD;
}

/**
 * Constant-time comparison that tolerates differing lengths.
 *
 * Borrowed from the admin session code: a plain `===` returns early on the
 * first mismatch, which leaks how many leading characters were right.
 */
function safeEqual(a: string, b: string): boolean {
	const ab = Buffer.from(a);
	const bb = Buffer.from(b);
	if (ab.length !== bb.length) {
		// Still burn a comparison so length mismatches aren't a fast path.
		timingSafeEqual(ab, ab);
		return false;
	}
	return timingSafeEqual(ab, bb);
}

/**
 * Whether a submitted password opens the feedback form.
 *
 * The candidate is trimmed first because people paste it from a message and
 * pick up a trailing newline; the configured value is trimmed in
 * feedbackPassword for the same reason.
 */
export function checkFeedbackPassword(candidate: string): boolean {
	return safeEqual(candidate.trim(), feedbackPassword());
}
