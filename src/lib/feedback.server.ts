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
import { createHmac, timingSafeEqual } from 'node:crypto';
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

/** How long an unlocked browser may submit feedback without re-entering it. */
const GATE_DAYS = 7;

/**
 * Carries the unlocked state, so the password is entered once and the
 * feedback form simply appears afterwards.
 *
 * Signed with the feedback password itself: there is no extra secret to
 * configure, and changing the password invalidates every existing cookie for
 * free. Anyone who knows the password could mint one anyway, so this does not
 * weaken the gate.
 */
export const feedbackGateCookie = {
	name: 'jamboree_feedback_gate',
	attributes: {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: process.env.NODE_ENV === 'production',
		maxAge: GATE_DAYS * 24 * 60 * 60
	} as const
};

function gateKey(): string {
	return `feedback-gate:${feedbackPassword()}`;
}

function gateSignature(payload: string): string {
	return createHmac('sha256', gateKey()).update(payload).digest('base64url');
}

/** Token for one show, valid for GATE_DAYS. */
export function issueFeedbackGate(showDate: string): string {
	const expires = Date.now() + GATE_DAYS * 24 * 60 * 60 * 1000;
	const payload = `${showDate}.${expires}`;
	return `${payload}.${gateSignature(payload)}`;
}

/**
 * Whether a cookie still unlocks the feedback form for this show.
 *
 * Bound to the show date, so entering the password for one show does not
 * unlock another.
 */
export function verifyFeedbackGate(token: string | undefined, showDate: string): boolean {
	if (!token) return false;

	const parts = token.split('.');
	if (parts.length !== 3) return false;

	const [date, expires, mac] = parts;
	if (date !== showDate) return false;

	const expiresAt = Number(expires);
	if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) return false;

	return safeEqual(gateSignature(`${date}.${expires}`), mac);
}
