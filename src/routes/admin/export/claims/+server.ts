import type { RequestHandler } from './$types';
import { exportClaimsCsv, requireAdmin, resolveExportShow } from '$lib/export.server';

/**
 * The claims submitted for one show, or for every show with `?show=all`.
 *
 * This is the raw form submission: name, pronouns, payment handle, and the
 * claim itself, alongside the booking metadata.
 */
export const GET: RequestHandler = async ({ cookies, url }) => {
	requireAdmin(cookies);
	const { shows, show } = await resolveExportShow(url);
	return exportClaimsCsv(show, shows);
};
