<script lang="ts">
	import type { PageProps } from './$types';
	import type { Show } from '$lib/show';
	import AdminTabs from '$lib/AdminTabs.svelte';

	let { data }: PageProps = $props();

	const items = $derived(data.items as (typeof data.items)[number][]);
	const showList = $derived(data.showList as Show[]);
	const page = $derived(data.page as number);
	const pageCount = $derived(data.pageCount as number);
	const total = $derived(data.total as number);
	const loadError = $derived(data.loadError as string | null);
	const tableMissing = $derived(data.tableMissing as boolean);
</script>

<svelte:head>
	<title>Feedback - Jamboree Media</title>
</svelte:head>

<main class="min-h-dvh w-full bg-[#07213a] px-[20px] py-[25px] text-white">
	<header class="mx-auto flex w-full max-w-[900px] flex-col gap-5">
		<div class="flex flex-wrap items-start justify-between gap-4">
			<div>
				<h1
					class="brand-title m-0 text-[clamp(32px,7vw,72px)] leading-[0.85] font-normal tracking-[-0.045em] uppercase text-shadow-[4px_4px_0_rgba(0,0,0,0.2)]"
				>
					Feedback
				</h1>
				<p class="mt-2 mb-0 text-sm text-white/70">
					{total}
					{total === 1 ? 'note' : 'notes'}, anonymous · no names stored
				</p>
			</div>

			<!-- The one button left in the bar: everything else is a tab or an icon. -->
			<form method="POST" action="?/logout">
				<button type="submit" class="page-btn hover:!border-[var(--red)] hover:!text-[var(--red)]">
					Sign out{#if data.username}&nbsp;<span class="opacity-60">{data.username}</span>{/if}
				</button>
			</form>
		</div>

		<AdminTabs shows={showList} selected={null} active="feedback" />
	</header>

	<section class="mx-auto mt-8 w-full max-w-[900px]">
		{#if loadError}
			<p
				class="m-0 border-2 border-[var(--red)] bg-[var(--red)]/20 px-4 py-3 text-sm font-semibold"
			>
				{loadError}
			</p>
		{:else if tableMissing}
			<p class="m-0 border-l-4 border-[var(--yellow)] bg-white/5 px-4 py-6 text-sm text-white/70">
				The feedback table doesn't exist yet. Run
				<code class="text-white/90">supabase/migrations/20261125_feedback.sql</code> in the Supabase SQL
				editor.
			</p>
		{:else if items.length === 0}
			<p class="m-0 border-l-4 border-[var(--yellow)] bg-white/5 px-4 py-6 text-sm text-white/70">
				No feedback yet.
			</p>
		{:else}
			<ul class="m-0 flex list-none flex-col gap-3 p-0">
				{#each items as item (item.id)}
					<li class="border-2 border-white/10 bg-white/5 p-4">
						<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
							{#if item.show}
								<a
									href="/admin?show={item.show.slug}"
									class="show-tag"
									style={`--city-color: ${item.show.cityColor}`}
								>
									{item.show.city}
								</a>
								<span class="text-sm text-white/70">{item.show.date}</span>
								<span class="text-xs text-white/45">{item.show.venue}</span>
							{:else}
								<!-- Archived show: still name the night rather than dropping the label. -->
								<span class="show-tag show-tag-unknown">{item.showDate}</span>
							{/if}
							<span class="ml-auto text-xs text-white/45">{item.submittedAt}</span>
						</div>

						<p class="mt-3 mb-0 text-sm leading-relaxed whitespace-pre-wrap text-white/85">
							{item.message}
						</p>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	{#if pageCount > 1}
		<nav class="mx-auto mt-4 flex w-full max-w-[900px] items-center justify-between gap-2">
			{#if page > 1}
				<a href="/admin/feedback?page={page - 1}" class="page-btn">← Prev</a>
			{:else}
				<span class="page-btn opacity-30">← Prev</span>
			{/if}
			<span class="text-xs text-white/60">Page {page} of {pageCount}</span>
			{#if page < pageCount}
				<a href="/admin/feedback?page={page + 1}" class="page-btn">Next →</a>
			{:else}
				<span class="page-btn opacity-30">Next →</span>
			{/if}
		</nav>
	{/if}
</main>

<style>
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

	.show-tag {
		display: inline-flex;
		align-items: center;
		height: 24px;
		padding: 0 8px;
		background: var(--city-color, var(--red));
		color: var(--black);
		font-size: 11px;
		line-height: 1;
		font-weight: 800;
		letter-spacing: 1px;
		text-transform: uppercase;
		text-decoration: none;
	}

	/* An archived show has no colour left to borrow, so it reads as history. */
	.show-tag-unknown {
		background: rgba(255, 255, 255, 0.15);
		color: rgba(255, 255, 255, 0.8);
	}

	/* Phone tap targets: buttons grow to the 44px minimum. */
	@media (max-width: 700px) {
		.page-btn {
			height: 44px;
		}
	}
</style>
