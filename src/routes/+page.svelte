<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import Board from '#lib/components/Board.svelte';
	import Header from '#lib/components/Header.svelte';
	import { CLOCKS, DEFAULT_CLOCK, cleanName, isClockId, type ClockId, type CreateResponse } from '#lib/game/protocol.ts';
	import { emptyBoard, type Cell } from '#lib/game/rules.ts';
	import { playerId, savedName, saveName } from '#lib/net/identity.ts';
	import { grow } from '#lib/motion.ts';

	/* One big button: make a game, copy its link, and go and wait for a
	   friend. Your name is asked for once and remembered on this device. */

	const CLOCK_KEY = 'c4oc:clock';

	let headerHeight = $state(72);
	let heroHeight = $state(240);
	let name = $state('');
	let askName = $state(false);
	let clock = $state<ClockId>(DEFAULT_CLOCK);
	let showSettings = $state(false);
	let busy = $state(false);
	let error = $state<string | null>(null);
	let nameInput = $state<HTMLInputElement>();

	// A game in progress behind the button, to show what it looks like.
	const demo: Cell[] = (() => {
		const b = emptyBoard();
		const put = (row: number, col: number, p: 1 | 2) => (b[row * 7 + col] = p);
		put(5, 3, 1); put(5, 2, 2); put(4, 3, 2); put(5, 4, 1); put(4, 4, 1); put(5, 1, 2); put(3, 3, 1); put(4, 2, 2);
		return b;
	})();

	onMount(() => {
		name = savedName();
		// Ask once; the field stays open while you type, however short the name.
		askName = !name;
		const saved = localStorage.getItem(CLOCK_KEY);
		if (isClockId(saved)) clock = saved;
	});

	function chooseClock(id: ClockId) {
		clock = id;
		localStorage.setItem(CLOCK_KEY, id);
	}

	/* Changing a name you already have: the tick (or Enter) keeps the new
	   one, Escape puts the old one back. */
	const changing = $derived(askName && !!savedName());

	async function editName() {
		askName = true;
		await tick();
		// Focus with the caret at the end, ready to edit (nothing selected).
		nameInput?.focus();
		nameInput?.setSelectionRange(name.length, name.length);
	}

	function confirmName() {
		const clean = cleanName(name);
		if (!clean) return;
		name = clean;
		saveName(clean);
		askName = false;
	}

	function onNameKey(event: KeyboardEvent) {
		if (!changing) return;
		if (event.key === 'Enter') {
			event.preventDefault();
			confirmName();
		} else if (event.key === 'Escape') {
			name = savedName();
			askName = false;
		}
	}

	async function play(event: SubmitEvent) {
		event.preventDefault();
		error = null;
		if (!name.trim()) {
			askName = true;
			await tick();
			nameInput?.focus();
			return;
		}
		busy = true;
		try {
			const res = await fetch('/api/games', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ pid: playerId(), name, clock })
			});
			if (!res.ok) throw new Error(await res.text());
			const { code } = (await res.json()) as CreateResponse;
			saveName(name);
			const link = `${location.origin}/g/${code}`;
			try {
				await navigator.clipboard.writeText(link);
				sessionStorage.setItem('c4oc:copied', code);
			} catch {
				// No clipboard here; the waiting screen has a copy button.
			}
			await goto(`/g/${code}`);
		} catch (e) {
			console.error(e);
			error = "Couldn't reach the game server. Is it running? (bun run dev)";
			busy = false;
		}
	}
</script>

<svelte:head><title>c4oc · Connect 4 with a friend</title></svelte:head>

<Board board={demo} turn={1} interactive={false} top={headerHeight + heroHeight + 12} bottom={24} />

<Header bind:height={headerHeight} />

<main style:top="{headerHeight}px" bind:clientHeight={heroHeight}>
	<form class="hero rise" onsubmit={play}>
		<h1>Connect 4, instantly.</h1>
		<p class="lede">Send a link, play a friend.</p>

		{#if askName}
			<div class="name" transition:grow>
				<label for="name">Your name</label>
				<input
					id="name"
					class="field"
					bind:this={nameInput}
					bind:value={name}
					onkeydown={onNameKey}
					maxlength="20"
					autocomplete="nickname"
					placeholder="e.g. Ada"
					required={askName}
				/>
				{#if changing}
					<button
						type="button"
						class="btn accent icon-btn rise"
						aria-label="Save name"
						title="Save name"
						disabled={!cleanName(name)}
						onclick={confirmName}
					>
						<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 4.8" /></svg>
					</button>
				{/if}
			</div>
		{/if}

		<div class="actions">
			<button class="btn primary play" type="submit" disabled={busy}>
				{busy ? 'Setting up…' : 'Play a friend'}
			</button>
			<button
				class="btn gear"
				type="button"
				aria-expanded={showSettings}
				aria-controls="settings"
				aria-label="Game settings"
				onclick={() => (showSettings = !showSettings)}
			>
				<svg viewBox="0 0 16 16" aria-hidden="true"
					><circle cx="8" cy="8" r="2.2" /><path
						d="M13.14 6.72L14.93 7.01L14.93 8.99L13.14 9.28L12.54 10.73L13.6 12.2L12.2 13.6L10.73 12.54L9.28 13.14L8.99 14.93L7.01 14.93L6.72 13.14L5.27 12.54L3.8 13.6L2.4 12.2L3.46 10.73L2.86 9.28L1.07 8.99L1.07 7.01L2.86 6.72L3.46 5.27L2.4 3.8L3.8 2.4L5.27 3.46L6.72 2.86L7.01 1.07L8.99 1.07L9.28 2.86L10.73 3.46L12.2 2.4L13.6 3.8L12.54 5.27Z"
					/></svg
				>
			</button>
		</div>

		<p class="meta">
			{#if name && !askName}
				<span class="bit rise"
					>Playing as <strong>{name}</strong> ·
					<button type="button" class="link" onclick={editName}>change</button> ·</span
				>
			{/if}
			{#key clock}<span class="bit rise">{CLOCKS[clock].label}</span>{/key}
		</p>

		{#if showSettings}
			<fieldset id="settings" class="settings card" transition:grow>
				<legend>Clock</legend>
				{#each Object.entries(CLOCKS) as [id, c] (id)}
					<label class="option">
						<input type="radio" name="clock" value={id} checked={clock === id} onchange={() => chooseClock(id as ClockId)} />
						{c.label}
					</label>
				{/each}
			</fieldset>
		{/if}

		{#if error}<p class="error rise" role="alert">{error}</p>{/if}

		<a class="practice" href="/local">or practice on one device →</a>
	</form>
</main>

<style>
	main {
		position: fixed;
		left: 0;
		right: 0;
		z-index: 1;
		display: flex;
		justify-content: center;
		padding: 8px 16px 0;
		pointer-events: none;
	}

	.hero {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 12px;
		max-width: 520px;
		text-align: center;
		pointer-events: auto;
	}

	h1 {
		margin: 0;
		font-size: 25px;
	}

	.lede {
		margin: 0;
		color: var(--sub);
	}

	.name {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.name input {
		width: 14em;
	}

	.icon-btn {
		align-self: stretch;
		padding: 0 12px;
	}

	.icon-btn svg {
		width: 20px;
		height: 20px;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.actions {
		display: flex;
		gap: 12px;
		margin-top: 4px;
	}

	.play {
		font-size: 25px;
		padding: 14px 28px;
	}

	.gear {
		padding: 0 14px;
	}

	.gear svg {
		width: 22px;
		height: 22px;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.meta {
		margin: 0;
		font-size: 15px;
		color: var(--sub);
	}

	/* Inline-block, so the arrival's nudge applies to it. */
	.bit {
		display: inline-block;
	}

	.link {
		border: 0;
		padding: 0;
		background: none;
		color: inherit;
		text-decoration: underline;
		cursor: pointer;
	}

	.settings {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 8px 18px;
		margin: 0;
		padding: 12px 16px;
		border: 0;
	}

	.settings legend {
		float: left;
		margin-right: 6px;
		color: var(--sub);
	}

	.option {
		display: flex;
		align-items: center;
		gap: 6px;
		cursor: pointer;
	}

	.option input {
		accent-color: var(--blue-4);
	}

	.error {
		margin: 0;
		color: var(--warn);
	}

	.practice {
		font-size: 15px;
		color: var(--sub);
	}
</style>
