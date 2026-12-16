import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	exportAppearanceCsv,
	isExportScope,
	requireAdmin,
	resolveExportShow,
	type ExportScope
} from '$lib/export.server';

/**
 * Export the current cast filter: applied, considering, booked,
 * not_considering, or all. `?show=all` exports every show.
 */
export const GET: RequestHandler = async ({ cookies, url }) => {
	requireAdmin(cookies);

	const scopeParam = url.searchParams.get('scope');
	const scope: ExportScope =
		scopeParam === null
			? 'all'
			: isExportScope(scopeParam)
				? scopeParam
				: error(400, 'Unknown scope');

	const { shows, show } = await resolveExportShow(url);
	return exportAppearanceCsv(show, shows, scope);
};
