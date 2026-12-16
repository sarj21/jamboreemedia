import type { RequestHandler } from './$types';
import { exportAppearanceCsv, requireAdmin, resolveExportShow } from '$lib/export.server';

/**
 * The booked-list export, kept at its original URL.
 *
 * The per-filter export lives at /admin/export/cast; this route is the booked
 * scope of that same data.
 */
export const GET: RequestHandler = async ({ cookies, url }) => {
	requireAdmin(cookies);
	const { shows, show } = await resolveExportShow(url);
	return exportAppearanceCsv(show, shows, 'booked');
};
