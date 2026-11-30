<script lang="ts">
	import { enhance as kitEnhance } from '$app/forms';
	import { superForm } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import type { PageProps } from './$types';
	import { feedbackSchema } from '$lib/schema';
	import { metaTags } from '$lib/seo';

	let { data, form }: PageProps = $props();

	const {
		form: formData,
		enhance,
		errors,
		constraints
	} = superForm(data.form, {
		validators: zod4Client(feedbackSchema)
	});

	type GateResult = { gateError?: string };
	type FeedbackResult = { submitError?: string | null };

	const gateError = $derived((form as GateResult | null)?.gateError ?? null);
	const submitError = $derived((form as FeedbackResult | null)?.submitError ?? null);
</script>

<svelte:head>
	<title>Feedback — Jamboree Media</title>
	{#each metaTags( { title: `Feedback — Jamboree (${data.date})`, description: 'Anonymous feedback for the Jamboree comedy show in ' + data.city + '. Nothing you write is tied to a name.' } ) as { attr, key, content } (key)}
		<meta {...{ [attr]: key, content }} />
	{/each}
</svelte:head>

<main
	class="page flex min-h-dvh w-full flex-col px-[35px] py-[25px] text-white"
	style="background: #07213a;"
>
	<header class="relative z-[2] w-full">
		<a
			href="/cast/{data.slug}"
			class="mb-6 inline-flex items-center gap-2 text-sm font-bold tracking-[2px] text-white/70 uppercase transition-colors hover:text-[var(--yellow)]"
		>
			<span aria-hidden="true">←</span> Back to the show
		</a>
		<div class="mb-3 flex flex-wrap items-center gap-2">
			<span class="show-tag" style={`--city-color: ${data.cityColor}`}>
				{data.city}
			</span>
			<span class="text-sm text-white/70">{data.date}</span>
		</div>
		<h1
			class="brand-title m-0 w-full max-w-full overflow-hidden text-[clamp(32px,6vw,68px)] leading-[0.85] font-normal tracking-[-0.045em] whitespace-nowrap uppercase text-shadow-[4px_4px_0_rgba(0,0,0,0.2)]"
		>
			Feedback
		</h1>
		<p class="mt-4 mb-0 max-w-[600px] text-lg leading-relaxed text-white/80">
			Tell us how the show went. This is anonymous: we store what you write and nothing that says
			who you are.
		</p>
	</header>

	<section
		class="relative z-[3] mx-auto mt-[clamp(24px,4vh,48px)] flex w-full max-w-[700px] flex-col gap-5"
	>
		{#if !data.unlocked}
			<!-- The gate. The feedback box does not exist on the page until this
			password has been accepted, so the form itself is not reachable
			without it. -->
			<form method="POST" action="?/unlock" use:kitEnhance class="flex flex-col gap-5">
				<p class="m-0 text-lg leading-relaxed text-white/80">
					You should have gotten a password from Steven. Enter it below to open the feedback form.
				</p>

				<div class="flex flex-col gap-2">
					<label for="password" class="lbl">Password</label>
					<input
						type="password"
						id="password"
						name="password"
						placeholder="Password"
						required
						autocomplete="current-password"
						class="field"
					/>
					{#if gateError}
						<p class="err">{gateError}</p>
					{/if}
				</div>

				<button
					type="submit"
					class="group relative flex items-center justify-between overflow-hidden bg-[var(--yellow)] px-6 py-4 text-[clamp(20px,3vw,28px)] leading-[0.8] font-extrabold tracking-[-0.04em] text-black uppercase active:scale-[0.98]"
				>
					<span
						class="absolute inset-0 translate-y-full bg-[var(--red)] transition-transform duration-250 group-hover:translate-y-0"
					></span>
					<span class="relative z-[1] leading-[0.8]">Unlock</span>
					<span
						class="relative z-[1] flex translate-y-[-0.08em] items-center leading-none transition-transform duration-250 group-hover:translate-x-[10px]"
						>→</span
					>
				</button>
			</form>
		{:else}
			<form method="POST" action="?/send" use:enhance class="flex flex-col gap-5">
				<div class="flex flex-col gap-2">
					<label for="message" class="lbl">Your feedback</label>
					<textarea
						id="message"
						name="message"
						bind:value={$formData.message}
						{...$constraints.message}
						rows="7"
						placeholder="What worked, what didn't, what you'd change"
						required
						class="field resize-y"></textarea>
					{#if $errors.message}
						<p class="err">{$errors.message}</p>
					{/if}
				</div>

				{#if submitError}
					<p class="err">{submitError}</p>
				{/if}

				<button
					type="submit"
					class="group relative flex items-center justify-between overflow-hidden bg-[var(--yellow)] px-6 py-4 text-[clamp(20px,3vw,28px)] leading-[0.8] font-extrabold tracking-[-0.04em] text-black uppercase active:scale-[0.98]"
				>
					<span
						class="absolute inset-0 translate-y-full bg-[var(--red)] transition-transform duration-250 group-hover:translate-y-0"
					></span>
					<span class="relative z-[1] leading-[0.8]">Send it</span>
					<span
						class="relative z-[1] flex translate-y-[-0.08em] items-center leading-none transition-transform duration-250 group-hover:translate-x-[10px]"
						>→</span
					>
				</button>
			</form>
		{/if}
	</section>
</main>

<style>
	.show-tag {
		display: inline-flex;
		align-items: center;
		height: 30px;
		padding: 0 10px;
		background: var(--city-color, var(--red));
		color: var(--black);
		font-size: 13px;
		line-height: 1;
		font-weight: 800;
		letter-spacing: 2px;
		text-transform: uppercase;
		box-shadow: 3px 3px 0 rgba(0, 0, 0, 0.2);
	}

	.lbl {
		font-size: 11px;
		font-weight: 800;
		letter-spacing: 2px;
		text-transform: uppercase;
		color: rgba(255, 255, 255, 0.9);
	}

	.err {
		margin: 0;
		font-size: 13px;
		font-weight: 600;
		color: var(--red);
	}

	.field {
		width: 100%;
		border: 2px solid rgba(255, 255, 255, 0.2);
		background: rgba(0, 0, 0, 0.3);
		padding: 12px 14px;
		color: #fff;
		font-size: 1.05rem;
		outline: none;
		transition: border-color 150ms ease;
	}

	.field::placeholder {
		color: rgba(255, 255, 255, 0.4);
	}

	.field:focus {
		border-color: var(--yellow);
	}

	@media (max-width: 700px) {
		main {
			padding: 20px 20px env(safe-area-inset-bottom);
		}

		header h1 {
			font-size: clamp(28px, 9vw, 56px);
			white-space: normal;
		}

		.field {
			/* 16px avoids iOS Safari zooming when a field is focused. */
			font-size: 16px;
			padding: 14px;
		}
	}

	@media (max-width: 450px) {
		main {
			padding: 14px 14px env(safe-area-inset-bottom);
		}

		header h1 {
			font-size: clamp(24px, 8vw, 44px);
		}
	}
</style>
