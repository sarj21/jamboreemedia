<script lang="ts">
	/**
	 * The admin bar shared by every /admin screen: the date picker (one tab per
	 * show, plus All), then the two icon links, then whatever page you are on.
	 *
	 * Extracted so the shows and feedback pages navigate back to the cast list
	 * the same way the cast list does, without each one growing its own copy of
	 * the markup and the styles.
	 */
	import { isLive, showSlug, type Show } from '$lib/show';

	let {
		shows,
		selected = null,
		active = null
	}: {
		/** Every show, archived ones included, so an old date stays clickable. */
		shows: Show[];
		/** The selected tab: a show slug, 'all', or null when none applies. */
		selected?: string | null;
		/** Which icon link marks the page you are already on. */
		active?: 'shows' | 'feedback' | null;
	} = $props();

	function slugFor(show: Show): string {
		return showSlug(show.showDate ?? show.date);
	}
</script>

<nav class="bar" aria-label="Filter by show">
	{#each shows as show (slugFor(show))}
		<a
			href="/admin?show={slugFor(show)}"
			aria-current={selected === slugFor(show) ? 'true' : undefined}
			style={`--city-color: ${show.cityColor}`}
			class="show-tab {selected === slugFor(show) ? 'show-tab-active' : ''}"
		>
			<span class="show-tab-dot" aria-hidden="true"></span>
			<span class="show-tab-date">{show.date}</span>
			<span class="show-tab-city">{show.city}</span>
			{#if !isLive(show)}
				<span class="show-tab-flag">Not live</span>
			{/if}
		</a>
	{/each}

	<a
		href="/admin?show=all"
		aria-current={selected === 'all' ? 'true' : undefined}
		class="show-tab {selected === 'all' ? 'show-tab-active' : ''}"
	>
		<span class="show-tab-dot" aria-hidden="true"></span>
		<span class="show-tab-date">All</span>
	</a>

	<span class="icon-cluster">
		<a
			href="/admin/shows"
			class="icon-btn {active === 'shows' ? 'icon-btn-active' : ''}"
			title="Edit shows"
			aria-label="Edit shows"
		>
			<svg
				width="15"
				height="15"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2.5"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
			>
				<path d="M12 20h9"></path>
				<path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"></path>
			</svg>
		</a>
		<a
			href="/admin/feedback"
			class="icon-btn {active === 'feedback' ? 'icon-btn-active' : ''}"
			title="Feedback"
			aria-label="Feedback"
		>
			<svg
				width="15"
				height="15"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2.5"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
			>
				<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
			</svg>
		</a>
	</span>
</nav>

<style>
	.bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}

	.show-tab {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		height: 34px;
		padding: 0 12px;
		border: 2px solid rgba(255, 255, 255, 0.18);
		color: rgba(255, 255, 255, 0.55);
		text-decoration: none;
		transition:
			border-color 150ms ease,
			color 150ms ease;
	}

	.show-tab:hover {
		border-color: rgba(255, 255, 255, 0.45);
		color: rgba(255, 255, 255, 0.8);
	}

	.show-tab-active {
		border-color: var(--city-color, var(--yellow));
		color: var(--white);
	}

	.show-tab-dot {
		width: 10px;
		height: 10px;
		flex-shrink: 0;
		background: var(--city-color, var(--red));
	}

	.show-tab-date {
		font-size: 12px;
		line-height: 1;
		font-weight: 800;
		letter-spacing: 1px;
		text-transform: uppercase;
	}

	.show-tab-city {
		font-size: 11px;
		line-height: 1;
		font-weight: 700;
		letter-spacing: 1px;
		text-transform: uppercase;
		opacity: 0.6;
	}

	.show-tab-flag {
		padding: 2px 6px;
		background: rgba(255, 255, 255, 0.12);
		color: inherit;
		font-size: 9px;
		line-height: 1;
		font-weight: 800;
		letter-spacing: 1px;
		text-transform: uppercase;
		opacity: 0.7;
	}

	/*
	 * The two icon links sit at the end of the date picker rather than in the
	 * button row, so the top bar keeps exactly one button: sign out.
	 */
	.icon-cluster {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		margin-left: auto;
	}

	.icon-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 34px;
		height: 34px;
		border: 2px solid rgba(255, 255, 255, 0.18);
		color: rgba(255, 255, 255, 0.55);
		text-decoration: none;
		transition:
			border-color 150ms ease,
			color 150ms ease;
	}

	.icon-btn:hover,
	.icon-btn-active {
		border-color: var(--yellow);
		color: var(--yellow);
	}

	/* Phone tap targets: every control grows to the 44px minimum. */
	@media (max-width: 700px) {
		.show-tab,
		.icon-btn {
			height: 44px;
		}

		.icon-btn {
			width: 44px;
		}
	}
</style>
