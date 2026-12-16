<script lang="ts">
	import type { PageProps } from './$types';
	import type { BookedCastMember, ClaimSubmission } from '$lib/rows';
	import type { PersonHistory, OutreachStatus, PersonWithAppearance, Status } from '$lib/people';
	import {
		OUTREACH_LABEL,
		OUTREACH_SHORT_LABEL,
		STATUS_LABEL,
		STATUS_SHORT_LABEL,
		TIER_LABEL,
		instagramUrl,
		isPastShow
	} from '$lib/people';
	import { showKey, showSlug } from '$lib/show';
	import type { Show } from '$lib/show';
	import { normalizeName } from '$lib/name-match';
	import AdminTabs from '$lib/AdminTabs.svelte';

	import { enhance } from '$app/forms';
	import { flip } from 'svelte/animate';
	import { prefersReducedMotion } from 'svelte/motion';
	import { slide } from 'svelte/transition';

	type AddResult = {
		addError?: string;
		actionError?: string;
		editError?: string;
		field?: string;
		added?: boolean;
		alreadyExisted?: boolean;
		addedTo?: string | null;
		edited?: boolean;
		name?: string;
		instagram?: string;
	};

	let { data, form }: PageProps = $props();

	let adding = $state(false);
	let editing = $state<number | null>(null);
	let transferring = $state<number | null>(null);
	/** Which cast card on `?show=all` has its edit form open. */
	let editingCast = $state<number | null>(null);
	/** Which cast card on `?show=all` has its "add to show" form open. */
	let addingToShow = $state<number | null>(null);
	/** Whether the Claims tab is showing submissions or just payment handles. */
	let claimsView = $state<'claims' | 'venmos'>('claims');
	/** Briefly true after the copy button succeeds. */
	let venmoCopied = $state(false);
	let venmoCopyTimer: ReturnType<typeof setTimeout> | null = null;
	/** Show chosen in the add form while the cast list is open. */
	let addShowTarget = $state('');

	const addErrors = $derived((form as AddResult | null)?.addError ?? null);
	const actionError = $derived((form as AddResult | null)?.actionError ?? null);
	const editError = $derived((form as AddResult | null)?.editError ?? null);

	const bookings = $derived(data.bookings as ClaimSubmission[]);
	/** Anonymous notes for the selected show, on the Feedback tab. */
	const feedback = $derived(data.feedback);
	/** Booked cast with no matching submission, shown under the claims list. */
	const missingClaims = $derived(data.missingClaims as BookedCastMember[]);
	const bookedTotal = $derived(data.bookedTotal as number);
	const people = $derived(data.people as PersonWithAppearance[]);
	/** The cast list, populated only when no show is selected. */
	const cast = $derived(data.cast as PersonHistory[]);
	const q = $derived((data.q as string) ?? '');
	/** The last add/edit attempt, typed: the action union arrives as `{}`. */
	const actionResult = $derived(form as AddResult | null);
	const loadError = $derived(data.loadError as string | null);
	const tableMissing = $derived(data.tableMissing as boolean);
	const selected = $derived(data.selected as string);
	const tab = $derived(data.tab as 'bookings' | 'people' | 'feedback');
	const scope = $derived(
		data.scope as 'applied' | 'considering' | 'booked' | 'not_considering' | 'all'
	);
	const counts = $derived(data.counts as Record<'all' | Status, number>);
	const page = $derived(data.page as number);
	const total = $derived(data.total as number);
	const pageSize = $derived(data.pageSize as number);
	const pageCount = $derived(Math.max(1, Math.ceil(total / pageSize)));
	const rangeStart = $derived(total === 0 ? 0 : (page - 1) * pageSize + 1);
	const rangeEnd = $derived(Math.min(page * pageSize, total));

	const defenders = $derived(bookings.filter((b) => b.wants_to_defend));

	/**
	 * Unique payment handles for this show's claims. Grouping is case- and
	 * @-insensitive, so someone who submitted twice (or typed their handle
	 * with a different case) appears once. The names show who used it.
	 */
	type VenmoGroup = {
		key: string;
		handle: string;
		names: string[];
		submissions: number;
	};

	const venmoGroups = $derived.by(() => {
		// A null-prototype object rather than a Map: the grouping is local to
		// this derivation, and handles are arbitrary text (including "__proto__").
		const groups: Record<string, VenmoGroup> = Object.create(null);
		for (const booking of bookings) {
			const handle = (booking.payment_handle ?? '').trim();
			const key = handle.replace(/^@+/, '').toLowerCase();
			if (!key) continue;
			const existing = groups[key];
			if (existing) {
				existing.submissions += 1;
				if (!existing.names.includes(booking.name)) existing.names.push(booking.name);
			} else {
				groups[key] = { key, handle, names: [booking.name], submissions: 1 };
			}
		}
		return Object.values(groups).sort((a, b) => a.key.localeCompare(b.key));
	});

	// Shows come from the database so they can be added without a deploy.
	const showList = $derived(data.showList as Show[]);
	// Archived shows stay in the tab bar but are not destinations for a new
	// appearance. The current show is excluded too: it is already on screen.
	const activeShows = $derived((data.activeShowList as Show[] | undefined) ?? []);
	const targetShows = $derived(activeShows.filter((s) => showSlug(showKey(s)) !== selected));

	// Configured admin names for the attribution pickers, and how long the
	// reorder/removal animations run (none when reduced motion is requested).
	const users = $derived((data.users as string[] | undefined) ?? []);
	const motionDuration = $derived(prefersReducedMotion.current ? 0 : 220);

	const selectedShow = $derived(showList.find((s) => showSlug(s.showDate ?? s.date) === selected));

	/** Page title: the cast list, or one of the per-show views. */
	const heading = $derived(
		selected === 'all'
			? 'Cast'
			: tab === 'people'
				? 'Booking'
				: tab === 'bookings'
					? 'Claims'
					: 'Feedback'
	);

	const pageNumbers = $derived.by(() => {
		if (pageCount <= 7) return Array.from({ length: pageCount }, (_, i) => i + 1);
		const nums: (number | '…')[] = [1];
		const start = Math.max(2, page - 1);
		const end = Math.min(pageCount - 1, page + 1);
		if (start > 2) nums.push('…');
		for (let n = start; n <= end; n++) nums.push(n);
		if (end < pageCount - 1) nums.push('…');
		nums.push(pageCount);
		return nums;
	});

	/** Short absolute timestamp, e.g. "Oct 15, 7:42 PM". */
	function submittedAt(iso: string): string {
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return '';
		const day = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
		const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
		return `${day}, ${time}`;
	}

	/** "steven" -> "Steven", for the attribution dropdowns. */
	function displayUser(name: string): string {
		return name.charAt(0).toUpperCase() + name.slice(1);
	}

	/** A match worth flagging: the submitted name is not the cast name. */
	function isFuzzyMatch(booking: ClaimSubmission): boolean {
		return (
			booking.matched_person !== null &&
			normalizeName(booking.matched_person.name) !== normalizeName(booking.name)
		);
	}

	/** Whether a stored attribution refers to this account, ignoring case. */
	function matchesUser(value: string | null, user: string): boolean {
		return (value ?? '').trim().toLowerCase() === user.toLowerCase();
	}

	/**
	 * A stored attribution that is not a configured account, so an older value
	 * stays selectable instead of silently resetting when the row is saved.
	 */
	function legacyUser(value: string | null): string | null {
		const text = (value ?? '').trim();
		if (!text) return null;
		return users.some((user) => matchesUser(text, user)) ? null : text;
	}

	/** Border/background tone for a row, by status and dropped flag. */
	function rowTone(p: PersonWithAppearance): string {
		if (p.appearance.dropped) return 'border-[var(--red)] bg-[var(--red)]/10';
		if (p.appearance.status === 'booked') return 'border-[#7dc36e] bg-[#7dc36e]/10';
		if (p.appearance.status === 'considering') return 'border-[var(--yellow)] bg-white/10';
		return 'border-white/10 bg-white/5';
	}

	function pageUrl(next: number): string {
		return `/admin?show=${selected}&tab=people&scope=${scope}&page=${next}`;
	}

	function scopeUrl(nextScope: string): string {
		return `/admin?show=${selected}&tab=people&scope=${nextScope}&page=1`;
	}

	/** Link for one of the per-show views, carrying the selected show with it. */
	function viewUrl(nextTab: 'people' | 'bookings' | 'feedback'): string {
		return nextTab === 'people'
			? `/admin?show=${selected}&tab=people&scope=${scope}`
			: `/admin?show=${selected}&tab=${nextTab}`;
	}

	/** Close any open drawer before another opens, so they never stack. */
	function toggleEdit(id: number) {
		editing = editing === id ? null : id;
		transferring = null;
	}
	function toggleTransfer(id: number) {
		transferring = transferring === id ? null : id;
		editing = null;
	}

	/** Cast-list drawers are mutually exclusive, like the per-show ones. */
	function toggleCastEdit(id: number) {
		editingCast = editingCast === id ? null : id;
		addingToShow = null;
	}
	function toggleAddToShow(id: number) {
		addingToShow = addingToShow === id ? null : id;
		editingCast = null;
	}

	/** Active shows this person is not already part of. */
	function showsNotOn(person: PersonHistory): Show[] {
		return targetShows.filter(
			(show) => !person.appearances.some((a) => a.show_date === showKey(show))
		);
	}

	/** Copy the deduped handles, one per line, for pasting into Venmo. */
	async function copyVenmos() {
		if (venmoGroups.length === 0) return;
		try {
			await navigator.clipboard.writeText(venmoGroups.map((group) => group.handle).join('\n'));
			venmoCopied = true;
			if (venmoCopyTimer) clearTimeout(venmoCopyTimer);
			venmoCopyTimer = setTimeout(() => {
				venmoCopied = false;
				venmoCopyTimer = null;
			}, 1500);
		} catch (err) {
			console.error('copy payment handles failed:', err);
		}
	}
</script>

<svelte:head>
	<title>Admin - Jamboree Media</title>
</svelte:head>

<main class="min-h-dvh w-full bg-[#07213a] px-[20px] py-[25px] text-white">
	<header class="mx-auto flex w-full max-w-[900px] flex-col gap-5">
		<div class="flex flex-wrap items-start justify-between gap-4">
			<div>
				<h1
					class="brand-title m-0 text-[clamp(32px,7vw,72px)] leading-[0.85] font-normal tracking-[-0.045em] uppercase text-shadow-[4px_4px_0_rgba(0,0,0,0.2)]"
				>
					{heading}
				</h1>
				<p class="mt-2 mb-0 text-sm text-white/70">
					{#if selected === 'all'}
						{total}
						{total === 1 ? 'person' : 'people'} on the cast
					{:else if tab === 'people'}
						{total}
						{total === 1 ? 'person' : 'people'} in this list &middot; {counts.booked}
						{counts.booked === 1 ? 'booked' : 'booked'} overall
					{:else if tab === 'feedback'}
						{total}
						{total === 1 ? 'note' : 'notes'} &middot; anonymous, no names stored
					{:else}
						{total}
						{total === 1 ? 'person' : 'people'} &middot; {defenders.length}
						{defenders.length === 1 ? 'defender' : 'defenders'}
					{/if}
				</p>
			</div>

			<!-- The one button left in the bar: everything else is a tab or an icon. -->
			<form method="POST" action="?/logout">
				<button type="submit" class="page-btn hover:!border-[var(--red)] hover:!text-[var(--red)]">
					Sign out{#if data.username}&nbsp;<span class="opacity-60">{data.username}</span>{/if}
				</button>
			</form>
		</div>

		<!-- Date picker: one tab per show, All, then the icon links. -->
		<AdminTabs shows={showList} {selected} />

		<nav class="flex flex-wrap gap-2" aria-label="View">
			<a
				href={viewUrl('people')}
				aria-current={tab === 'people' ? 'true' : undefined}
				class="view-tab {tab === 'people' ? 'view-tab-active' : ''}"
			>
				Cast
			</a>
			{#if selected !== 'all'}
				<!-- Claims and feedback are per show, so these tabs only exist once
				one is picked. -->
				<a
					href={viewUrl('bookings')}
					aria-current={tab === 'bookings' ? 'true' : undefined}
					class="view-tab {tab === 'bookings' ? 'view-tab-active' : ''}"
				>
					Claims
				</a>
				<a
					href={viewUrl('feedback')}
					aria-current={tab === 'feedback' ? 'true' : undefined}
					class="view-tab {tab === 'feedback' ? 'view-tab-active' : ''}"
				>
					Feedback
				</a>
			{/if}
		</nav>

		{#if tab === 'people' && selected !== 'all'}
			<nav class="flex flex-wrap gap-2" aria-label="Filter by status">
				{#each [['applied', 'Applied'], ['considering', 'Considering'], ['booked', 'Booked'], ['not_considering', 'No'], ['all', 'All']] as const as [key, label] (key)}
					<a
						href={scopeUrl(key)}
						aria-current={scope === key ? 'true' : undefined}
						class="view-tab status-tab-{key} {scope === key ? 'view-tab-active' : ''}"
					>
						{label} <span class="tab-count">{counts[key]}</span>
					</a>
				{/each}
			</nav>

			<div class="flex justify-end">
				<a
					href={`/admin/export/cast?show=${selected}&scope=${scope}`}
					class="page-btn"
					download
					title="Download this filtered list as a CSV"
				>
					Download CSV
				</a>
			</div>
		{/if}
	</header>

	{#snippet pagination(top: boolean)}
		{#if pageCount > 1}
			<nav
				class="flex flex-wrap items-center justify-between gap-2 {top ? 'mb-3' : 'mt-4'}"
				aria-label={top ? 'Pagination, top' : 'Pagination, bottom'}
			>
				{#if page > 1}
					<a href={pageUrl(page - 1)} class="page-btn">&larr; Prev</a>
				{:else}
					<span class="page-btn opacity-30">&larr; Prev</span>
				{/if}

				<div class="flex flex-wrap items-center gap-1">
					{#each pageNumbers as n, i (i)}
						{#if n === '…'}
							<span class="px-1 text-xs text-white/40">&hellip;</span>
						{:else}
							<a
								href={pageUrl(n)}
								aria-current={n === page ? 'page' : undefined}
								aria-label="Page {n}"
								class="page-num {n === page ? 'page-num-active' : ''}"
							>
								{n}
							</a>
						{/if}
					{/each}
				</div>

				<span class="order-last w-full text-xs text-white/60 sm:order-none sm:w-auto">
					{rangeStart}&ndash;{rangeEnd} of {total}
				</span>

				{#if page < pageCount}
					<a href={pageUrl(page + 1)} class="page-btn">Next &rarr;</a>
				{:else}
					<span class="page-btn opacity-30">Next &rarr;</span>
				{/if}
			</nav>
		{/if}
	{/snippet}

	<!-- One toggle for an independent boolean flag on an appearance. -->
	{#snippet flagButton(
		appearanceId: number,
		field: string,
		on: boolean,
		label: string,
		onClass: string
	)}
		<form method="POST" action="?/flag" use:enhance class="flex">
			<input type="hidden" name="appearance" value={appearanceId} />
			<input type="hidden" name="show" value={selected} />
			<input type="hidden" name="field" value={field} />
			<input type="hidden" name="value" value={String(!on)} />
			<button
				type="submit"
				aria-pressed={on}
				aria-label="{on ? 'Undo' : 'Mark'} {label} for this person"
				title={label}
				class="tri tri-labelled {on ? onClass : ''}"
			>
				{label}
			</button>
		</form>
	{/snippet}

	<section class="mx-auto mt-8 w-full max-w-[900px]">
		{#if loadError}
			<p
				class="m-0 border-2 border-[var(--red)] bg-[var(--red)]/20 px-4 py-3 text-sm font-semibold"
			>
				{loadError}
			</p>
		{:else if tableMissing}
			<div class="border-l-4 border-[var(--yellow)] bg-white/5 p-5">
				<p class="m-0 text-sm font-bold text-[var(--yellow)]">People tables are missing.</p>
				<p class="m-0 mt-2 text-sm leading-relaxed text-white/70">
					Run this in the Supabase SQL Editor:
				</p>
				<ul class="mt-2 mb-0 list-disc pl-5 text-sm leading-relaxed text-white/70">
					<li><code class="text-white">supabase/migrations/steps/01_people.sql</code></li>
					<li><code class="text-white">supabase/migrations/steps/02_appearances.sql</code></li>
					<li><code class="text-white">supabase/migrations/steps/07_people.sql</code></li>
					<li><code class="text-white">supabase/migrations/steps/08_appearances.sql</code></li>
				</ul>
			</div>
		{:else if tab === 'people'}
			{@render pagination(true)}
			<div class="flex flex-col gap-6">
				{#if actionError}
					<p
						class="m-0 border-2 border-[var(--red)] bg-[var(--red)]/20 px-4 py-3 text-sm font-semibold"
					>
						{actionError}
					</p>
				{/if}

				{#if actionResult?.added}
					<p class="m-0 border-l-4 border-[#7dc36e] bg-white/5 px-4 py-3 text-sm text-white/70">
						{#if actionResult.alreadyExisted}
							They were already on the cast{actionResult.addedTo
								? `, and were added to ${actionResult.addedTo}`
								: ', so their record was left as it was'}.
						{:else}
							Added to the cast{actionResult.addedTo ? ` and to ${actionResult.addedTo}` : ''}.
						{/if}
					</p>
				{/if}

				{#if actionResult?.addedTo && !actionResult.added}
					<p class="m-0 border-l-4 border-[#7dc36e] bg-white/5 px-4 py-3 text-sm text-white/70">
						Added to {actionResult.addedTo}. Their other shows are unchanged.
					</p>
				{/if}

				{#if actionResult?.edited}
					<p class="m-0 border-l-4 border-[#7dc36e] bg-white/5 px-4 py-3 text-sm text-white/70">
						Saved.
					</p>
				{/if}

				<!-- Add someone by hand -->
				<div class="border-2 border-dashed border-white/20 p-4">
					{#if adding}
						<form
							method="POST"
							action="?/add"
							use:enhance={() => {
								return async ({ result, update }) => {
									await update({ reset: result.type === 'success' });
									if (result.type === 'success') {
										adding = false;
										addShowTarget = '';
									}
								};
							}}
							class="flex flex-col gap-3"
						>
							<h2 class="m-0 text-xs font-extrabold tracking-[2px] text-white/70 uppercase">
								Add someone
							</h2>

							<div class="grid gap-3 sm:grid-cols-2">
								<div class="flex flex-col gap-1">
									<label
										for="add-name"
										class="text-xs font-extrabold tracking-[2px] text-white/70 uppercase"
									>
										Name
									</label>
									<input
										type="text"
										id="add-name"
										name="name"
										value={(form as AddResult | null)?.name ?? ''}
										placeholder="Name"
										class="field"
									/>
									{#if addErrors}
										<p class="m-0 text-xs font-semibold text-[var(--red)]">{addErrors}</p>
									{/if}
								</div>

								<div class="flex flex-col gap-1">
									<label
										for="add-instagram"
										class="text-xs font-extrabold tracking-[2px] text-white/70 uppercase"
									>
										Instagram
									</label>
									<input
										type="text"
										id="add-instagram"
										name="instagram"
										value={(form as AddResult | null)?.instagram ?? ''}
										placeholder="@handle"
										class="field"
									/>
									<p class="m-0 text-[11px] text-white/35">
										{selectedShow
											? 'If they already exist this adds them to the show instead.'
											: 'If they already exist we reuse their record.'}
									</p>
								</div>

								<div class="flex flex-col gap-1">
									<label
										for="add-pronouns"
										class="text-xs font-extrabold tracking-[2px] text-white/70 uppercase"
									>
										Pronouns
									</label>
									<input
										type="text"
										id="add-pronouns"
										name="pronouns"
										placeholder="they/them"
										class="field"
									/>
								</div>

								<div class="flex flex-col gap-1">
									<label
										for="added-by"
										class="text-xs font-extrabold tracking-[2px] text-white/70 uppercase"
									>
										Added by
									</label>
									<div class="select-wrap">
										<select id="added-by" name="added_by" class="field select">
											<option value="">Not set</option>
											{#each users as user (user)}
												<option value={user} selected={data.username === user}>
													{displayUser(user)}
												</option>
											{/each}
										</select>
									</div>
								</div>
							</div>

							<div class="flex flex-col gap-1">
								<label
									for="add-disciplines"
									class="text-xs font-extrabold tracking-[2px] text-white/70 uppercase"
								>
									Disciplines
								</label>
								<input
									type="text"
									id="add-disciplines"
									name="disciplines"
									placeholder="Stand up, improv"
									class="field"
								/>
							</div>

							<div class="flex flex-col gap-1">
								<label
									for="add-notes"
									class="text-xs font-extrabold tracking-[2px] text-white/70 uppercase"
								>
									Notes
								</label>
								<textarea id="add-notes" name="notes" rows="2" class="field"></textarea>
							</div>

							{#if selected === 'all'}
								<div class="grid gap-3 sm:grid-cols-2">
									<div class="flex flex-col gap-1">
										<label
											for="add-show"
											class="text-xs font-extrabold tracking-[2px] text-white/70 uppercase"
										>
											Add to show
										</label>
										<div class="select-wrap">
											<select
												id="add-show"
												name="add_show"
												bind:value={addShowTarget}
												class="field select"
											>
												<option value="">No show &mdash; cast only</option>
												{#each activeShows as target (showSlug(showKey(target)))}
													<option value={showSlug(showKey(target))}>
														{target.date} &middot; {target.city}
													</option>
												{/each}
											</select>
										</div>
										<p class="m-0 text-[11px] text-white/35">
											Adding a show leaves every other appearance alone.
										</p>
									</div>

									{#if addShowTarget}
										<div class="flex flex-col gap-1">
											<label
												for="add-status-all"
												class="text-xs font-extrabold tracking-[2px] text-white/70 uppercase"
											>
												Status
											</label>
											<div class="select-wrap">
												<select id="add-status-all" name="status" class="field select">
													{#each Object.entries(STATUS_LABEL) as [value, label] (value)}
														<option {value}>{label}</option>
													{/each}
												</select>
											</div>
										</div>
									{/if}
								</div>
							{:else if selectedShow}
								<label class="flex items-center gap-2 text-sm text-white/80">
									<input type="checkbox" name="on_this_show" value="true" checked class="h-4 w-4" />
									Put them on {selectedShow.city}
								</label>

								<div class="grid gap-3 sm:grid-cols-2">
									<div class="flex flex-col gap-1">
										<label
											for="add-status"
											class="text-xs font-extrabold tracking-[2px] text-white/70 uppercase"
										>
											Status
										</label>
										<div class="select-wrap">
											<select id="add-status" name="status" class="field select">
												{#each Object.entries(STATUS_LABEL) as [value, label] (value)}
													<option {value}>{label}</option>
												{/each}
											</select>
										</div>
									</div>
									<div class="flex flex-col gap-1">
										<label
											for="add-tier"
											class="text-xs font-extrabold tracking-[2px] text-white/70 uppercase"
										>
											Tier
										</label>
										<div class="select-wrap">
											<select id="add-tier" name="tier" class="field select">
												<option value="">Not set</option>
												{#each Object.entries(TIER_LABEL) as [value, label] (value)}
													<option {value}>{label}</option>
												{/each}
											</select>
										</div>
									</div>
								</div>

								<div class="flex flex-col gap-1">
									<label
										for="add-outreach"
										class="text-xs font-extrabold tracking-[2px] text-white/70 uppercase"
									>
										Outreach
									</label>
									<div class="select-wrap">
										<select id="add-outreach" name="outreach_status" class="field select">
											{#each Object.entries(OUTREACH_LABEL) as [value, label] (value)}
												<option {value}>{label}</option>
											{/each}
										</select>
									</div>
									<p class="m-0 text-[11px] text-white/35">
										Marking reached out or confirmed records the signed-in person.
									</p>
								</div>
							{/if}

							<input type="hidden" name="show" value={selected} />

							<div class="flex gap-2">
								<button
									type="submit"
									class="bg-[var(--yellow)] px-4 py-2 text-xs font-extrabold tracking-[2px] text-black uppercase transition-opacity hover:opacity-85"
								>
									Add
								</button>
								<button type="button" onclick={() => (adding = false)} class="page-btn">
									Cancel
								</button>
							</div>
						</form>
					{:else}
						<button
							type="button"
							onclick={() => (adding = true)}
							class="add-toggle flex w-full items-center justify-between py-2 text-left"
						>
							<span class="text-xs font-extrabold tracking-[2px] text-white/70 uppercase">
								Add someone manually
							</span>
							<span class="text-lg font-bold text-[var(--yellow)]" aria-hidden="true">+</span>
						</button>
					{/if}
				</div>

				{#key `${selected}-${scope}-${page}-${q}`}
					{#if selected === 'all'}
						<!-- The cast list: search, then one card per person. -->
						<form method="GET" action="/admin" class="flex flex-wrap gap-2">
							<input type="hidden" name="show" value="all" />
							<input
								type="search"
								name="q"
								value={q}
								placeholder="Search name or Instagram"
								aria-label="Search the cast"
								class="min-w-0 flex-1 border-2 border-white/20 bg-black/30 px-3 py-2 text-base text-white placeholder-white/40 outline-none focus:border-[var(--yellow)]"
							/>
							<button
								type="submit"
								class="bg-[var(--yellow)] px-4 py-2 text-xs font-extrabold tracking-[2px] text-black uppercase transition-opacity hover:opacity-85"
							>
								Search
							</button>
							{#if q}
								<a href="/admin?show=all" class="page-btn">Clear</a>
							{/if}
						</form>

						{#if cast.length === 0}
							<p
								class="m-0 border-l-4 border-[var(--yellow)] bg-white/5 px-4 py-6 text-sm text-white/70"
							>
								{q ? `Nobody matches "${q}".` : 'Nobody on the cast yet.'}
							</p>
						{:else}
							<ul class="m-0 flex list-none flex-col gap-3 p-0">
								{#each cast as person (person.id)}
									<li class="border-2 border-white/10 bg-white/5 px-3 py-3">
										<div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
											<div class="flex flex-wrap items-center gap-x-2 gap-y-1">
												<span class="text-lg font-extrabold tracking-[-0.02em] uppercase">
													{person.name}
												</span>
												{#if person.pronouns}
													<span class="text-xs text-white/50">({person.pronouns})</span>
												{/if}
												{#if person.added_manually}
													<span class="state-tag tag-manual"
														>Added by {person.added_by ?? 'us'}</span
													>
												{/if}
											</div>

											<div class="flex shrink-0 gap-1">
												<button
													type="button"
													onclick={() => toggleAddToShow(person.id)}
													aria-expanded={addingToShow === person.id}
													class="page-btn"
												>
													+ Add to show
												</button>
												<button
													type="button"
													onclick={() => toggleCastEdit(person.id)}
													aria-expanded={editingCast === person.id}
													class="page-btn"
												>
													✎ Edit
												</button>
											</div>
										</div>

										{#if person.instagram}
											<a
												href={instagramUrl(person.instagram)}
												target="_blank"
												rel="noopener noreferrer"
												class="mt-1 inline-block text-sm text-white/60 underline decoration-white/25 underline-offset-2 transition-colors hover:text-[var(--yellow)]"
											>
												@{person.instagram}
											</a>
										{/if}

										{#if person.disciplines}
											<div class="mt-0.5 text-xs text-white/40">{person.disciplines}</div>
										{/if}

										{#if person.appearances.length > 0}
											<div class="mt-2 flex flex-wrap gap-1.5">
												{#each person.appearances as a (a.id)}
													<span
														class="show-chip status-{a.status}"
														class:chip-past={isPastShow(a.show_date)}
														title="{a.show_date}
														{a.city ?? ''} {a.venue ?? ''}"
													>
														<span class="chip-date">{a.show_date}</span>
														{#if a.city}<span class="chip-city">{a.city}</span>{/if}
														<span class="chip-status">{STATUS_LABEL[a.status]}</span>
														{#if a.tier}<span class="chip-tier">{a.tier}</span>{/if}
														{#if a.busy}<span class="chip-flag chip-busy">Busy</span>{/if}
														{#if a.dropped}<span class="chip-flag chip-dropped">Dropped</span>{/if}
														{#if a.should_rebook}<span class="chip-flag chip-back">To rebook</span
															>{/if}
														{#if a.returning}<span class="chip-flag chip-returning">Returning</span
															>{/if}
														{#if a.outreach_status === 'reached_out' || a.outreach_status === 'confirmed'}
															<span class="chip-flag chip-outreach-{a.outreach_status}">
																{OUTREACH_LABEL[a.outreach_status]}
															</span>
														{/if}
													</span>
												{/each}
											</div>
										{:else}
											<div class="mt-2 text-xs text-white/35">Not on any show yet.</div>
										{/if}

										<!--
											Add to one more show: this inserts a new appearance and
											leaves every show they are already on untouched.
										-->
										{#if addingToShow === person.id}
											{@const available = showsNotOn(person)}
											<div class="mt-3 flex flex-col gap-2 border-t-2 border-white/10 pt-3">
												<h3
													class="m-0 text-[11px] font-extrabold tracking-[2px] text-white/60 uppercase"
												>
													Add {person.name} to a show
												</h3>

												{#if available.length === 0}
													<p class="m-0 text-sm text-white/50">
														They are already on every active show.
													</p>
												{:else}
													<form
														method="POST"
														action="?/addToShow"
														use:enhance={() => {
															return async ({ result, update }) => {
																await update({ reset: false });
																if (result.type === 'success') addingToShow = null;
															};
														}}
														class="flex flex-col gap-3"
													>
														<div class="grid gap-3 sm:grid-cols-2">
															<div class="flex flex-col gap-1">
																<label for="addshow-show-{person.id}" class="lbl">Show</label>
																<div class="select-wrap">
																	<select
																		id="addshow-show-{person.id}"
																		name="target"
																		class="field select"
																	>
																		{#each available as target (showSlug(showKey(target)))}
																			<option value={showSlug(showKey(target))}>
																				{target.date} &middot; {target.city}
																			</option>
																		{/each}
																	</select>
																</div>
															</div>
															<div class="flex flex-col gap-1">
																<label for="addshow-status-{person.id}" class="lbl">Status</label>
																<div class="select-wrap">
																	<select
																		id="addshow-status-{person.id}"
																		name="status"
																		class="field select"
																	>
																		{#each Object.entries(STATUS_LABEL) as [value, label] (value)}
																			<option {value}>{label}</option>
																		{/each}
																	</select>
																</div>
															</div>
														</div>

														<p class="m-0 text-[11px] text-white/35">
															This adds a show; it never moves them off one they are already on.
														</p>

														<input type="hidden" name="person" value={person.id} />

														<div class="flex gap-2">
															<button
																type="submit"
																class="bg-[var(--yellow)] px-4 py-2 text-xs font-extrabold tracking-[2px] text-black uppercase transition-opacity hover:opacity-85"
															>
																Add to show
															</button>
															<button
																type="button"
																onclick={() => (addingToShow = null)}
																class="page-btn"
															>
																Cancel
															</button>
														</div>
													</form>
												{/if}
											</div>
										{/if}

										{#if person.notes}
											<details class="mt-2">
												<summary
													class="cursor-pointer text-[11px] font-extrabold tracking-[2px] text-white/45 uppercase"
												>
													Notes
												</summary>
												<div
													class="mt-2 border-l-4 border-[var(--yellow)] bg-black/20 p-3 text-sm leading-relaxed whitespace-pre-wrap"
												>
													{person.notes}
												</div>
											</details>
										{/if}

										<!-- Person only: per-show state is edited on that show's own list. -->
										{#if editingCast === person.id}
											<form
												method="POST"
												action="?/editPerson"
												use:enhance={() => {
													return async ({ result, update }) => {
														await update({ reset: false });
														if (result.type === 'success') editingCast = null;
													};
												}}
												class="mt-3 flex flex-col gap-3 border-t-2 border-white/10 pt-3"
											>
												<h3
													class="m-0 text-[11px] font-extrabold tracking-[2px] text-white/60 uppercase"
												>
													Edit {person.name}
												</h3>

												{#if editError}
													<p
														class="m-0 border-2 border-[var(--red)] bg-[var(--red)]/20 px-3 py-2 text-sm font-semibold"
													>
														{editError}
													</p>
												{/if}

												<div class="grid gap-3 sm:grid-cols-2">
													<div class="flex flex-col gap-1">
														<label for="c-name-{person.id}" class="lbl">Name</label>
														<input
															type="text"
															id="c-name-{person.id}"
															name="name"
															value={person.name}
															class="field"
														/>
													</div>
													<div class="flex flex-col gap-1">
														<label for="c-ig-{person.id}" class="lbl">Instagram</label>
														<input
															type="text"
															id="c-ig-{person.id}"
															name="instagram"
															value={person.instagram ?? ''}
															placeholder="@handle"
															class="field"
														/>
													</div>
													<div class="flex flex-col gap-1">
														<label for="c-pr-{person.id}" class="lbl">Pronouns</label>
														<input
															type="text"
															id="c-pr-{person.id}"
															name="pronouns"
															value={person.pronouns ?? ''}
															placeholder="they/them"
															class="field"
														/>
													</div>
													<div class="flex flex-col gap-1">
														<label for="c-disc-{person.id}" class="lbl">Disciplines</label>
														<input
															type="text"
															id="c-disc-{person.id}"
															name="disciplines"
															value={person.disciplines ?? ''}
															placeholder="Stand up, improv"
															class="field"
														/>
													</div>
													<div class="flex flex-col gap-1">
														<label for="c-addedby-{person.id}" class="lbl">Added by</label>
														<div class="select-wrap">
															<select
																id="c-addedby-{person.id}"
																name="added_by"
																class="field select"
															>
																<option value="" selected={!person.added_by}>Not set</option>
																{#each users as user (user)}
																	<option
																		value={user}
																		selected={matchesUser(person.added_by, user)}
																	>
																		{displayUser(user)}
																	</option>
																{/each}
																{#if legacyUser(person.added_by)}
																	<option value={person.added_by} selected>
																		{person.added_by}
																	</option>
																{/if}
															</select>
														</div>
													</div>
												</div>

												<div class="flex flex-col gap-1">
													<label for="c-notes-{person.id}" class="lbl">Notes</label>
													<textarea id="c-notes-{person.id}" name="notes" rows="3" class="field"
														>{person.notes ?? ''}</textarea
													>
												</div>

												<label class="flex items-center gap-2 text-sm text-white/80">
													<input
														type="checkbox"
														name="added_manually"
														value="true"
														checked={person.added_manually}
														class="h-4 w-4"
													/>
													Added manually
												</label>

												<input type="hidden" name="person" value={person.id} />

												<div class="flex gap-2">
													<button
														type="submit"
														class="bg-[var(--yellow)] px-4 py-2 text-xs font-extrabold tracking-[2px] text-black uppercase transition-opacity hover:opacity-85"
													>
														Save
													</button>
													<button
														type="button"
														onclick={() => (editingCast = null)}
														class="page-btn">Cancel</button
													>
												</div>
											</form>
										{/if}
									</li>
								{/each}
							</ul>
						{/if}
					{:else if people.length === 0}
						<p
							class="m-0 border-l-4 border-[var(--yellow)] bg-white/5 px-4 py-6 text-sm text-white/70"
						>
							{#if scope === 'booked'}
								Nobody booked on this show yet.
							{:else if scope === 'considering'}
								Nobody being considered.
							{:else}
								Nobody in this list.
							{/if}
						</p>
					{:else}
						<ul class="m-0 flex list-none flex-col gap-3 p-0">
							{#each people as p (p.appearance.id)}
								<li
									animate:flip={{ duration: motionDuration }}
									out:slide={{ duration: motionDuration }}
									class="border-2 px-3 py-3 motion-safe:transition-colors motion-safe:duration-200 {rowTone(
										p
									)}"
								>
									<div class="row-layout">
										<!--
										Name first on a phone, then controls, then notes. On desktop
										the controls move into a right-hand column so the row reads
										like a table instead of leaving dead space on the right.
									-->
										<div class="row-header">
											<!--
											items-center, not items-baseline: the tags are inline-flex
											boxes, and a flex box baselines from its content rather than
											its edge, so a 9px tag sat visibly high against an 18px
											name.
										-->
											<div class="flex flex-wrap items-center gap-x-2 gap-y-1">
												<span class="text-lg font-extrabold tracking-[-0.02em] uppercase">
													{p.name}
												</span>
												{#if p.pronouns}
													<span class="text-xs text-white/50">({p.pronouns})</span>
												{/if}
												{#if p.appearance.busy}
													<span class="state-tag tag-busy">Busy</span>
												{/if}
												{#if p.appearance.dropped}
													<span class="state-tag tag-dropped">Dropped</span>
												{/if}
												{#if p.appearance.should_rebook}
													<span class="state-tag tag-back">To rebook</span>
												{/if}
												{#if p.appearance.returning}
													<span class="state-tag tag-returning">Returning</span>
												{/if}
												{#if p.added_manually}
													<span class="state-tag tag-manual">Added by {p.added_by ?? 'us'}</span>
												{/if}
												{#if !p.appearance.from_application}
													<span class="state-tag tag-manual">Added by hand</span>
												{/if}
											</div>

											{#if p.instagram}
												<a
													href={instagramUrl(p.instagram)}
													target="_blank"
													rel="noopener noreferrer"
													class="mt-0.5 inline-block text-sm text-white/60 underline decoration-white/25 underline-offset-2 transition-colors hover:text-[var(--yellow)]"
												>
													@{p.instagram}
												</a>
											{/if}

											<div class="mt-0.5 text-[11px] text-white/35">
												{#if p.appearance.reached_out_by}
													{p.appearance.outreach_status === 'confirmed'
														? 'Confirmed by'
														: 'Reached out by'}
													{displayUser(p.appearance.reached_out_by)} &middot;
												{/if}
												{submittedAt(p.appearance.created_at)}
											</div>
										</div>

										<div class="row-controls">
											<div class="controls-line">
												<div class="control-group">
													<!--
														The four statuses, labelled rather than initialed: "A"
														and "B" side by side are ambiguous about which is which.
														Short labels so the group fits a phone; the full name
														stays in the aria-label and tooltip.
													-->
													<form method="POST" action="?/status" use:enhance class="flex gap-1">
														<input type="hidden" name="appearance" value={p.appearance.id} />
														<input type="hidden" name="show" value={selected} />
														{#each Object.entries(STATUS_LABEL) as [value, label] (value)}
															<button
																type="submit"
																name="status"
																{value}
																aria-pressed={p.appearance.status === value}
																aria-label="{label} for {p.name}"
																title={label}
																class="tri tri-labelled {p.appearance.status === value
																	? `tri-on tri-${value}`
																	: ''}"
															>
																{STATUS_SHORT_LABEL[value as Status]}
															</button>
														{/each}
													</form>
												</div>

												<div class="control-group">
													<form method="POST" action="?/tier" use:enhance class="flex gap-1">
														<input type="hidden" name="appearance" value={p.appearance.id} />
														<input type="hidden" name="show" value={selected} />
														<button
															type="submit"
															name="tier"
															value="big"
															aria-pressed={p.appearance.tier === 'big'}
															aria-label="Big name for {p.name}"
															class="tri tri-labelled {p.appearance.tier === 'big'
																? 'tri-on tri-big'
																: ''}">👑 Big</button
														>
														<button
															type="submit"
															name="tier"
															value="small"
															aria-pressed={p.appearance.tier === 'small'}
															aria-label="Small name for {p.name}"
															class="tri tri-labelled {p.appearance.tier === 'small'
																? 'tri-on tri-small'
																: ''}">🐭 Small</button
														>
													</form>
												</div>
											</div>

											<div class="controls-line">
												<!--
													All four flags are always available. Dropping is not
													only a post-show thing: someone booked for a show can
													drop out a week beforehand, and hiding the button until
													the date had passed would make that unrecordable.
												-->
												<div class="control-group">
													{@render flagButton(
														p.appearance.id,
														'busy',
														p.appearance.busy,
														'Busy',
														'tri-busy'
													)}
													{@render flagButton(
														p.appearance.id,
														'dropped',
														p.appearance.dropped,
														'Dropped',
														'tri-dropped'
													)}
													{@render flagButton(
														p.appearance.id,
														'should_rebook',
														p.appearance.should_rebook,
														'To rebook',
														'tri-back'
													)}
													{@render flagButton(
														p.appearance.id,
														'returning',
														p.appearance.returning,
														'Returning',
														'tri-returning'
													)}
												</div>
											</div>

											<div class="controls-line">
												<div class="control-group">
													<span class="control-label">Outreach</span>
													<form method="POST" action="?/outreach" use:enhance class="flex gap-1">
														<input type="hidden" name="appearance" value={p.appearance.id} />
														<input type="hidden" name="show" value={selected} />
														{#each Object.entries(OUTREACH_LABEL) as [value, label] (value)}
															<button
																type="submit"
																name="outreach_status"
																{value}
																aria-pressed={p.appearance.outreach_status === value}
																aria-label="{label} for {p.name}"
																title={label}
																class="tri tri-labelled {p.appearance.outreach_status === value
																	? `tri-on tri-${value}`
																	: ''}"
															>
																{OUTREACH_SHORT_LABEL[value as OutreachStatus]}
															</button>
														{/each}
													</form>
												</div>

												<div class="ml-auto flex shrink-0 gap-1">
													<button
														type="button"
														onclick={() => toggleEdit(p.appearance.id)}
														aria-expanded={editing === p.appearance.id}
														class="tri tri-labelled"
														class:tri-on={editing === p.appearance.id}>✎ Edit</button
													>
													<button
														type="button"
														onclick={() => toggleTransfer(p.appearance.id)}
														aria-expanded={transferring === p.appearance.id}
														class="tri tri-labelled"
														class:tri-on={transferring === p.appearance.id}>⇄ Move</button
													>
												</div>
											</div>
										</div>

										<div class="row-details">
											{#if p.disciplines}
												<div class="text-xs text-white/40">{p.disciplines}</div>
											{/if}

											{#if p.notes}
												<details class="mt-2">
													<summary
														class="cursor-pointer text-[11px] font-extrabold tracking-[2px] text-white/45 uppercase"
													>
														Notes
													</summary>
													<div
														class="mt-2 border-l-4 border-[var(--yellow)] bg-black/20 p-3 text-sm leading-relaxed whitespace-pre-wrap"
													>
														{p.notes}
													</div>
												</details>
											{/if}

											{#if p.appearance.outcome_notes}
												<div
													class="mt-2 border-l-4 border-[var(--red)] bg-black/20 p-3 text-sm leading-relaxed whitespace-pre-wrap"
												>
													<span
														class="mb-1 flex flex-wrap items-baseline gap-x-2 text-[10px] font-extrabold tracking-[2px] uppercase"
													>
														<span class="text-[var(--red)]">Our notes</span>
														{#if p.appearance.outcome_notes_by}
															<span class="font-semibold tracking-normal text-white/40 normal-case">
																by {displayUser(p.appearance.outcome_notes_by)}
															</span>
														{/if}
													</span>
													{p.appearance.outcome_notes}
												</div>
											{/if}
										</div>
									</div>

									<!-- Edit drawer: every field on the person and this appearance. -->
									{#if editing === p.appearance.id}
										<form
											method="POST"
											action="?/edit"
											use:enhance={() => {
												return async ({ result, update }) => {
													await update({ reset: false });
													if (result.type === 'success') editing = null;
												};
											}}
											class="mt-3 flex flex-col gap-3 border-t-2 border-white/10 pt-3"
										>
											<h3
												class="m-0 text-[11px] font-extrabold tracking-[2px] text-white/60 uppercase"
											>
												Edit {p.name}
											</h3>

											{#if editError}
												<p
													class="m-0 border-2 border-[var(--red)] bg-[var(--red)]/20 px-3 py-2 text-sm font-semibold"
												>
													{editError}
												</p>
											{/if}

											<div class="grid gap-3 sm:grid-cols-2">
												<div class="flex flex-col gap-1">
													<label for="e-name-{p.appearance.id}" class="lbl">Name</label>
													<input
														type="text"
														id="e-name-{p.appearance.id}"
														name="name"
														value={p.name}
														class="field"
													/>
												</div>
												<div class="flex flex-col gap-1">
													<label for="e-ig-{p.appearance.id}" class="lbl">Instagram</label>
													<input
														type="text"
														id="e-ig-{p.appearance.id}"
														name="instagram"
														value={p.instagram ?? ''}
														placeholder="@handle"
														class="field"
													/>
												</div>
												<div class="flex flex-col gap-1">
													<label for="e-pr-{p.appearance.id}" class="lbl">Pronouns</label>
													<input
														type="text"
														id="e-pr-{p.appearance.id}"
														name="pronouns"
														value={p.pronouns ?? ''}
														class="field"
													/>
												</div>
												<div class="flex flex-col gap-1">
													<label for="e-disc-{p.appearance.id}" class="lbl">Disciplines</label>
													<input
														type="text"
														id="e-disc-{p.appearance.id}"
														name="disciplines"
														value={p.disciplines ?? ''}
														class="field"
													/>
												</div>
												<div class="flex flex-col gap-1">
													<label for="e-status-{p.appearance.id}" class="lbl">Status</label>
													<div class="select-wrap">
														<select
															id="e-status-{p.appearance.id}"
															name="status"
															class="field select"
														>
															{#each Object.entries(STATUS_LABEL) as [value, label] (value)}
																<option {value} selected={p.appearance.status === value}
																	>{label}</option
																>
															{/each}
														</select>
													</div>
												</div>
												<div class="flex flex-col gap-1">
													<label for="e-tier-{p.appearance.id}" class="lbl">Tier</label>
													<div class="select-wrap">
														<select id="e-tier-{p.appearance.id}" name="tier" class="field select">
															<option value="" selected={p.appearance.tier === null}>Not set</option
															>
															{#each Object.entries(TIER_LABEL) as [value, label] (value)}
																<option {value} selected={p.appearance.tier === value}
																	>{label}</option
																>
															{/each}
														</select>
													</div>
												</div>
												<div class="flex flex-col gap-1">
													<label for="e-outreach-{p.appearance.id}" class="lbl">Outreach</label>
													<div class="select-wrap">
														<select
															id="e-outreach-{p.appearance.id}"
															name="outreach_status"
															class="field select"
														>
															{#each Object.entries(OUTREACH_LABEL) as [value, label] (value)}
																<option {value} selected={p.appearance.outreach_status === value}
																	>{label}</option
																>
															{/each}
														</select>
													</div>
													{#if p.appearance.reached_out_by}
														<p class="m-0 text-[11px] text-white/35">
															{p.appearance.outreach_status === 'confirmed'
																? 'Confirmed by'
																: 'Reached out by'}
															{displayUser(p.appearance.reached_out_by)}
														</p>
													{/if}
												</div>
												<div class="flex flex-col gap-1">
													<label for="e-addedby-{p.appearance.id}" class="lbl">Added by</label>
													<div class="select-wrap">
														<select
															id="e-addedby-{p.appearance.id}"
															name="added_by"
															class="field select"
														>
															<option value="" selected={!p.added_by}>Not set</option>
															{#each users as user (user)}
																<option value={user} selected={matchesUser(p.added_by, user)}>
																	{displayUser(user)}
																</option>
															{/each}
															{#if legacyUser(p.added_by)}
																<option value={p.added_by} selected>{p.added_by}</option>
															{/if}
														</select>
													</div>
												</div>
											</div>

											<div class="flex flex-col gap-1">
												<label for="e-notes-{p.appearance.id}" class="lbl">Notes</label>
												<textarea id="e-notes-{p.appearance.id}" name="notes" rows="3" class="field"
													>{p.notes ?? ''}</textarea
												>
											</div>

											<div class="flex flex-col gap-1">
												<label for="e-outcome-{p.appearance.id}" class="lbl">Our notes</label>
												<textarea
													id="e-outcome-{p.appearance.id}"
													name="outcome_notes"
													rows="2"
													class="field">{p.appearance.outcome_notes ?? ''}</textarea
												>
												{#if p.appearance.outcome_notes_by}
													<p class="m-0 text-[11px] text-white/35">
														Written by {displayUser(p.appearance.outcome_notes_by)}
													</p>
												{:else if p.appearance.outcome_notes}
													<p class="m-0 text-[11px] text-white/35">Author not recorded</p>
												{/if}
											</div>

											<div class="flex flex-wrap gap-4">
												<label class="flex items-center gap-2 text-sm text-white/80">
													<input
														type="checkbox"
														name="dropped"
														value="true"
														checked={p.appearance.dropped}
														class="h-4 w-4"
													/>
													Dropped out
												</label>
												<label class="flex items-center gap-2 text-sm text-white/80">
													<input
														type="checkbox"
														name="should_rebook"
														value="true"
														checked={p.appearance.should_rebook}
														class="h-4 w-4"
													/>
													To rebook
												</label>
												<label class="flex items-center gap-2 text-sm text-white/80">
													<input
														type="checkbox"
														name="returning"
														value="true"
														checked={p.appearance.returning}
														class="h-4 w-4"
													/>
													Returning
												</label>
												<label class="flex items-center gap-2 text-sm text-white/80">
													<input
														type="checkbox"
														name="busy"
														value="true"
														checked={p.appearance.busy}
														class="h-4 w-4"
													/>
													Busy that date
												</label>
												<label class="flex items-center gap-2 text-sm text-white/80">
													<input
														type="checkbox"
														name="added_manually"
														value="true"
														checked={p.added_manually}
														class="h-4 w-4"
													/>
													Added manually
												</label>
											</div>

											<input type="hidden" name="person" value={p.id} />
											<input type="hidden" name="appearance" value={p.appearance.id} />
											<input type="hidden" name="show" value={selected} />

											<div class="flex gap-2">
												<button
													type="submit"
													class="bg-[var(--yellow)] px-4 py-2 text-xs font-extrabold tracking-[2px] text-black uppercase transition-opacity hover:opacity-85"
												>
													Save
												</button>
												<button type="button" onclick={() => (editing = null)} class="page-btn"
													>Cancel</button
												>
											</div>
										</form>
									{/if}

									<!-- Move / copy to another show -->
									{#if transferring === p.appearance.id}
										<div class="mt-3 flex flex-col gap-2 border-t-2 border-white/10 pt-3">
											<h3
												class="m-0 text-[11px] font-extrabold tracking-[2px] text-white/60 uppercase"
											>
												Move {p.name} to another show
											</h3>

											{#if targetShows.length === 0}
												<p class="m-0 text-sm text-white/50">
													There is no other show to move them to yet.
												</p>
											{:else}
												{#each targetShows as target (showSlug(showKey(target)))}
													<div class="flex flex-wrap items-center gap-2">
														<span class="text-sm text-white/75">
															{target.date} &middot; {target.city}
														</span>
														<form method="POST" action="?/transfer" use:enhance class="shrink-0">
															<input type="hidden" name="appearance" value={p.appearance.id} />
															<input type="hidden" name="show" value={selected} />
															<input type="hidden" name="target" value={showSlug(target.date)} />
															<input type="hidden" name="mode" value="move" />
															<button type="submit" class="tri tri-labelled">⇄ Move</button>
														</form>
														<form method="POST" action="?/transfer" use:enhance class="shrink-0">
															<input type="hidden" name="appearance" value={p.appearance.id} />
															<input type="hidden" name="show" value={selected} />
															<input type="hidden" name="target" value={showSlug(target.date)} />
															<input type="hidden" name="mode" value="copy" />
															<button type="submit" class="tri tri-labelled">⧉ Copy</button>
														</form>
													</div>
												{/each}
											{/if}

											<button
												type="button"
												onclick={() => (transferring = null)}
												class="page-btn self-start"
											>
												Cancel
											</button>
										</div>
									{/if}
								</li>
							{/each}
						</ul>
					{/if}
				{/key}
			</div>
			{@render pagination(false)}
		{:else if tab === 'feedback'}
			{#if feedback.length === 0}
				<p class="m-0 border-l-4 border-[var(--yellow)] bg-white/5 px-4 py-6 text-sm text-white/70">
					No feedback for this show yet.
				</p>
			{:else}
				<ul class="m-0 flex list-none flex-col gap-3 p-0">
					{#each feedback as note (note.id)}
						<li class="border-2 border-white/10 bg-white/5 p-4">
							<div class="text-[11px] text-white/35">{submittedAt(note.created_at)}</div>
							<p class="mt-1 mb-0 text-sm leading-relaxed whitespace-pre-wrap text-white/85">
								{note.message}
							</p>
						</li>
					{/each}
				</ul>
			{/if}
		{:else}
			{#if bookings.length === 0}
				<p class="m-0 border-l-4 border-[var(--yellow)] bg-white/5 px-4 py-6 text-sm text-white/70">
					No responses yet.
				</p>
			{:else}
				<div class="mb-4 flex flex-wrap items-center justify-between gap-2">
					<p class="m-0 text-xs text-white/45">
						{bookings.length}
						{bookings.length === 1 ? 'submission' : 'submissions'} &middot;
						{venmoGroups.length}
						{venmoGroups.length === 1 ? 'unique payment handle' : 'unique payment handles'}
					</p>
					<div class="flex flex-wrap gap-2">
						{#if claimsView === 'venmos'}
							<button type="button" onclick={copyVenmos} class="page-btn">
								{venmoCopied ? 'Copied' : 'Copy handles'}
							</button>
						{/if}
						<button
							type="button"
							onclick={() => (claimsView = claimsView === 'venmos' ? 'claims' : 'venmos')}
							aria-pressed={claimsView === 'venmos'}
							class="page-btn"
						>
							{claimsView === 'venmos' ? '← Back to claims' : 'Venmos only'}
						</button>
						<a
							href={`/admin/export/claims?show=${selected}`}
							class="page-btn"
							download
							title="Download these claims as a CSV"
						>
							Download claims CSV
						</a>
					</div>
				</div>

				{#if claimsView === 'venmos'}
					{#if venmoGroups.length === 0}
						<p
							class="m-0 border-l-4 border-[var(--yellow)] bg-white/5 px-4 py-6 text-sm text-white/70"
						>
							No payment handles on these submissions.
						</p>
					{:else}
						<ul class="m-0 flex list-none flex-col gap-1.5 p-0">
							{#each venmoGroups as group (group.key)}
								<li
									class="flex flex-wrap items-center justify-between gap-2 border-2 border-white/10 bg-white/5 px-3 py-2"
								>
									<div class="min-w-0">
										<div class="text-[15px] leading-tight font-extrabold tracking-[-0.02em]">
											{group.handle}
										</div>
										<div class="mt-0.5 text-[11px] text-white/40">
											{group.names.join(' · ')}
										</div>
									</div>
									{#if group.submissions > 1}
										<span class="state-tag tag-manual">
											{group.submissions} submissions
										</span>
									{/if}
								</li>
							{/each}
						</ul>
					{/if}
				{:else}
					<ul class="m-0 flex list-none flex-col gap-1.5 p-0">
						{#each bookings as b (b.id)}
							<li class="border-2 border-white/10 bg-white/5 px-3 py-2">
								<div class="min-w-0 flex-1">
									<div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
										<span
											class="text-[15px] leading-tight font-extrabold tracking-[-0.02em] uppercase"
										>
											{b.name}
										</span>
										{#if b.pronouns}
											<span class="text-xs text-white/50">({b.pronouns})</span>
										{/if}
										<span class="text-xs text-white/50">{b.payment_handle}</span>
										{#if b.matched_person && isFuzzyMatch(b)}
											<span class="state-tag tag-match" title="Fuzzy matched to the booked cast">
												✓ Matched {b.matched_person.name}
											</span>
										{:else if !b.matched_person}
											<span
												class="state-tag tag-unmatched"
												title="No booked cast member matched this name"
											>
												No cast match
											</span>
										{/if}
									</div>

									<div class="mt-0.5 text-[11px] text-white/35">
										{submittedAt(b.created_at)}
									</div>

									{#if b.wants_to_defend}
										<div
											class="mt-1 border-l-2 border-[var(--yellow)] pl-2 text-[13px] leading-snug whitespace-pre-wrap text-white/80"
										>
											{b.claim_description || '—'}
										</div>
									{:else}
										<div class="mt-1 text-[10px] font-bold tracking-[2px] text-white/25 uppercase">
											Not defending
										</div>
									{/if}
								</div>
							</li>
						{/each}
					</ul>
				{/if}
			{/if}

			<!-- Who we booked but have not heard from. A fuzzy match above removes
			someone from this list, so a wrong name pairing can hide a person. -->
			{#if claimsView === 'claims' && bookedTotal > 0}
				<div class="mt-6 flex flex-col gap-3 border-t-2 border-white/10 pt-6">
					<div class="flex flex-wrap items-baseline justify-between gap-2">
						<h2 class="m-0 text-xs font-extrabold tracking-[2px] text-white/70 uppercase">
							Haven't submitted yet
						</h2>
						<span class="text-xs text-white/45">
							{missingClaims.length} of {bookedTotal} still to submit
						</span>
					</div>

					{#if missingClaims.length === 0}
						<p class="m-0 border-l-4 border-[#7dc36e] bg-white/5 px-4 py-3 text-sm text-white/70">
							Everyone booked has submitted a claim.
						</p>
					{:else}
						<p class="m-0 text-sm leading-relaxed text-white/50">
							Booked on the cast, with no name match in the responses above. If someone used a
							different name, they may still show up here.
						</p>
						<ul class="m-0 flex list-none flex-col gap-1.5 p-0">
							{#each missingClaims as person (person.id)}
								<li
									class="flex flex-wrap items-center justify-between gap-2 border-2 border-[var(--red)]/40 bg-[var(--red)]/10 px-3 py-2"
								>
									<div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
										<span
											class="text-[15px] leading-tight font-extrabold tracking-[-0.02em] uppercase"
										>
											{person.name}
										</span>
										{#if person.pronouns}
											<span class="text-xs text-white/50">({person.pronouns})</span>
										{/if}
									</div>
									{#if person.instagram}
										<a
											href={instagramUrl(person.instagram)}
											target="_blank"
											rel="noopener noreferrer"
											class="text-xs text-white/60 underline decoration-white/25 underline-offset-2 transition-colors hover:text-[var(--yellow)]"
										>
											@{person.instagram}
										</a>
									{/if}
								</li>
							{/each}
						</ul>
					{/if}
				</div>
			{/if}
		{/if}
	</section>
</main>

<style>
	.tri {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border: 1px solid rgba(255, 255, 255, 0.2);
		color: rgba(255, 255, 255, 0.35);
		background: transparent;
		line-height: 1;
		transition:
			border-color 120ms ease,
			color 120ms ease,
			background 120ms ease;
	}

	.tri-labelled {
		height: 24px;
		padding: 0 7px;
		gap: 4px;
		font-size: 10px;
		font-weight: 800;
		letter-spacing: 1px;
		text-transform: uppercase;
		white-space: nowrap;
	}

	.tri:hover {
		border-color: rgba(255, 255, 255, 0.5);
		color: rgba(255, 255, 255, 0.8);
	}

	.tri-on {
		color: var(--black);
		border-color: transparent;
	}

	/* Status colours, shared by the tri buttons and the tab counts. */
	.tri-applied {
		background: rgba(255, 255, 255, 0.7);
	}

	.tri-considering {
		background: var(--yellow);
	}

	/* A decided no: muted, so it recedes rather than competing with the funnel. */
	.tri-not_considering {
		background: rgba(255, 255, 255, 0.4);
	}

	.tri-booked {
		background: #7dc36e;
	}

	.tri-big {
		background: var(--yellow);
	}

	.tri-small {
		background: rgba(255, 255, 255, 0.75);
	}

	.tri-dropped {
		background: var(--red);
		color: var(--white);
	}

	.tri-back {
		background: #7dc36e;
	}

	.tri-returning {
		background: #5ec8e5;
	}

	/* Outreach is a separate, quieter track from the booking status. */
	.tri-need_to_reach_out {
		background: rgba(255, 255, 255, 0.4);
	}

	.tri-reached_out {
		background: #5ec8e5;
	}

	.tri-confirmed {
		background: #7dc36e;
	}

	.tri-busy {
		background: var(--yellow);
	}

	.page-btn {
		display: inline-flex;
		align-items: center;
		height: 32px;
		padding: 0 12px;
		border: 2px solid rgba(255, 255, 255, 0.18);
		color: rgba(255, 255, 255, 0.7);
		font-size: 11px;
		font-weight: 800;
		letter-spacing: 2px;
		text-transform: uppercase;
		text-decoration: none;
	}

	.page-btn:hover {
		border-color: var(--yellow);
		color: var(--yellow);
	}

	.page-num {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 30px;
		height: 30px;
		padding: 0 6px;
		border: 2px solid rgba(255, 255, 255, 0.18);
		color: rgba(255, 255, 255, 0.7);
		font-size: 11px;
		font-weight: 800;
		letter-spacing: 1px;
		text-decoration: none;
	}

	.page-num:hover {
		border-color: rgba(255, 255, 255, 0.5);
		color: #fff;
	}

	.page-num-active {
		border-color: var(--yellow);
		background: var(--yellow);
		color: var(--black);
	}

	.tab-count {
		margin-left: 6px;
		padding: 2px 5px;
		background: rgba(255, 255, 255, 0.12);
		font-size: 10px;
		letter-spacing: 0;
		opacity: 0.85;
	}

	.view-tab-active .tab-count {
		background: var(--black);
		color: var(--yellow);
		opacity: 1;
	}

	.view-tab {
		display: inline-flex;
		align-items: center;
		height: 32px;
		padding: 0 14px;
		border: 2px solid rgba(255, 255, 255, 0.18);
		color: rgba(255, 255, 255, 0.55);
		font-size: 12px;
		line-height: 1;
		font-weight: 800;
		letter-spacing: 2px;
		text-transform: uppercase;
		text-decoration: none;
		transition:
			border-color 150ms ease,
			color 150ms ease;
	}

	.view-tab:hover {
		border-color: rgba(255, 255, 255, 0.45);
		color: rgba(255, 255, 255, 0.8);
	}

	.view-tab-active {
		border-color: var(--yellow);
		color: var(--yellow);
	}

	.state-tag {
		display: inline-flex;
		align-items: center;
		padding: 2px 6px;
		font-size: 9px;
		font-weight: 800;
		letter-spacing: 1px;
		text-transform: uppercase;
	}

	.tag-dropped {
		background: var(--red);
		color: var(--white);
	}

	.tag-back {
		background: #7dc36e;
		color: var(--black);
	}

	/* The cast member a claim was fuzzy matched to. */
	.tag-match {
		border: 1px solid rgba(125, 195, 110, 0.6);
		color: #a6e39b;
	}

	/* A submission with no booked cast member behind it. */
	.tag-unmatched {
		border: 1px solid rgba(255, 255, 255, 0.25);
		color: rgba(255, 255, 255, 0.45);
	}

	.tag-returning {
		background: #5ec8e5;
		color: var(--black);
	}

	.tag-manual {
		border: 1px solid rgba(255, 255, 255, 0.25);
		color: rgba(255, 255, 255, 0.5);
	}

	.tag-busy {
		background: var(--yellow);
		color: var(--black);
	}

	/*
	 * One chip per show a person on the cast list has been involved in.
	 *
	 * The parts wrap rather than being kept on one line: a chip like
	 * "2026-12-02 New York Considering big Dropped" is wider than a 320px
	 * viewport once the row padding is taken off, and `nowrap` made it spill
	 * out of the page.
	 */
	.show-chip {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		max-width: 100%;
		padding: 3px 7px;
		border: 1px solid rgba(255, 255, 255, 0.2);
		font-size: 10px;
		font-weight: 800;
		letter-spacing: 1px;
		text-transform: uppercase;
		overflow-wrap: anywhere;
	}

	.status-applied {
		border-color: rgba(255, 255, 255, 0.22);
		color: rgba(255, 255, 255, 0.55);
	}

	/* A decided no, shown muted so it reads as closed rather than pending. */
	.status-not_considering {
		border-color: rgba(255, 255, 255, 0.12);
		color: rgba(255, 255, 255, 0.3);
	}

	.status-considering {
		border-color: var(--yellow);
		color: var(--yellow);
	}

	.status-booked {
		border-color: #7dc36e;
		color: #7dc36e;
	}

	/* Past shows read as history rather than something still to action. */
	.chip-past {
		opacity: 0.55;
	}

	.chip-date {
		color: rgba(255, 255, 255, 0.75);
	}

	.chip-city {
		color: rgba(255, 255, 255, 0.45);
	}

	.chip-status {
		opacity: 0.9;
	}

	.chip-tier {
		padding: 1px 4px;
		background: rgba(255, 255, 255, 0.14);
	}

	.chip-flag {
		padding: 1px 4px;
	}

	.chip-dropped {
		background: var(--red);
		color: var(--white);
	}

	.chip-back {
		background: #7dc36e;
		color: var(--black);
	}

	.chip-returning {
		background: #5ec8e5;
		color: var(--black);
	}

	.chip-outreach-reached_out {
		background: #5ec8e5;
		color: var(--black);
	}

	.chip-outreach-confirmed {
		background: #7dc36e;
		color: var(--black);
	}

	.chip-busy {
		background: var(--yellow);
		color: var(--black);
	}

	/*
	 * A set of related controls: status, tier, flags, outreach. Boxing them
	 * rather than only spacing them apart means the boundaries still read when
	 * the row wraps onto a second line on a phone.
	 */
	.control-group {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		max-width: 100%;
		gap: 6px;
		padding: 4px 6px;
		border: 1px solid rgba(255, 255, 255, 0.12);
		background: rgba(0, 0, 0, 0.2);
	}

	/* The status/tier/outreach forms wrap inside their group on narrow phones. */
	.control-group form {
		flex-wrap: wrap;
		max-width: 100%;
	}

	.control-label {
		font-size: 9px;
		font-weight: 800;
		letter-spacing: 1px;
		text-transform: uppercase;
		color: rgba(255, 255, 255, 0.35);
	}

	/*
	 * Mobile reads top to bottom: name, controls, notes. On desktop the controls
	 * move to a right-hand column with a divider, using the dead space that used
	 * to sit to the right of the notes.
	 */
	.row-layout {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.row-header,
	.row-details {
		min-width: 0;
	}

	.row-controls {
		display: flex;
		flex-direction: column;
		gap: 8px;
		border-top: 1px solid rgba(255, 255, 255, 0.08);
		padding-top: 10px;
	}

	.controls-line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}

	@media (min-width: 1024px) {
		.row-layout {
			display: grid;
			grid-template-columns: minmax(0, 1fr) minmax(360px, 420px);
			grid-template-areas:
				'header controls'
				'details controls';
			align-items: start;
			gap: 8px 20px;
		}

		.row-header {
			grid-area: header;
		}

		.row-controls {
			grid-area: controls;
			align-self: stretch;
			border-top: 0;
			border-left: 1px solid rgba(255, 255, 255, 0.1);
			padding-top: 0;
			padding-left: 16px;
		}

		.row-details {
			grid-area: details;
		}

		.controls-line {
			justify-content: flex-end;
		}
	}

	.field {
		width: 100%;
		border: 2px solid rgba(255, 255, 255, 0.2);
		background: rgba(0, 0, 0, 0.3);
		padding: 8px 10px;
		color: #fff;
		font-size: 15px;
		outline: none;
	}

	.field:focus {
		border-color: var(--yellow);
	}

	/*
	 * Dropdowns: the native arrow is removed and replaced with our own so the
	 * control reads as a dropdown on every platform, including iOS where the
	 * native arrow is faint. The wrapper's arrow is pointer-events:none so taps
	 * still land on the select, and padding-right keeps text clear of it.
	 */
	.select-wrap {
		position: relative;
		display: block;
		width: 100%;
	}

	.select {
		appearance: none;
		-webkit-appearance: none;
		cursor: pointer;
		padding-right: 34px;
	}

	.select-wrap::after {
		content: '';
		position: absolute;
		top: 50%;
		right: 14px;
		width: 0;
		height: 0;
		border-top: 6px solid rgba(255, 255, 255, 0.7);
		border-right: 5px solid transparent;
		border-left: 5px solid transparent;
		transform: translateY(-30%);
		pointer-events: none;
	}

	/* Tint the arrow while its select has focus. */
	.select-wrap:focus-within::after {
		border-top-color: var(--yellow);
	}

	.lbl {
		font-size: 10px;
		font-weight: 800;
		letter-spacing: 2px;
		text-transform: uppercase;
		color: rgba(255, 255, 255, 0.7);
	}

	/*
	 * Phone tap targets.
	 *
	 * On a desktop these stay compact, which matters when scanning a long list.
	 * On a phone the same controls are finger-operated, so every button and tab
	 * grows to the 44px accessibility minimum. The controls are also wrapped in
	 * their own row by the row layout, so the extra height costs no width.
	 */
	@media (max-width: 700px) {
		.page-btn,
		.view-tab,
		.page-num {
			height: 44px;
		}

		.tri-labelled {
			height: 44px;
			min-width: 42px;
			padding: 0 4px;
			font-size: 10px;
			letter-spacing: 0.5px;
		}

		.control-group {
			gap: 4px;
			padding: 4px;
		}

		.page-num {
			min-width: 44px;
		}

		/* The full-width "Add someone manually" toggle. */
		.add-toggle {
			min-height: 44px;
		}
	}
</style>
