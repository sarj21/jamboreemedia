import { redirect, type Handle } from '@sveltejs/kit';

/**
 * Old page paths:
 *
 *   /booking/apply      -> /apply
 *   /booking/apply/...  -> /apply/...
 *   /booking/...        -> /cast/...
 *   /booked/...         -> /cast/...
 *
 * Links to these were pasted into chats and may still be open in tabs, so keep
 * the old paths working. `/booked` is the newer rename and gets the same
 * treatment: every show URL people already have keeps resolving.
 *
 * One rewrite per request rather than a chain, so an old link cannot spend its
 * redirect budget bouncing between prefixes before it lands.
 */
const OLD_PREFIXES = ['/booking', '/booked'];

const handle: Handle = async ({ event, resolve }) => {
	const { pathname } = event.url;

	// The people index became the "All" tab of the main admin page. The old
	// URL is bookmarked in the admin, so keep the search and page it landed on.
	if (pathname === '/admin/people') {
		const params = new URLSearchParams(event.url.search);
		params.set('show', 'all');
		redirect(308, `/admin?${params}`);
	}

	for (const prefix of OLD_PREFIXES) {
		if (pathname !== prefix && !pathname.startsWith(`${prefix}/`)) continue;

		const rest = pathname.slice(prefix.length);

		// /apply is checked first: it is a literal path, not a show slug.
		if (rest === '/apply' || rest.startsWith('/apply/')) {
			redirect(308, rest);
		}

		redirect(308, `/cast${rest}`);
	}

	return resolve(event);
};

export { handle };
