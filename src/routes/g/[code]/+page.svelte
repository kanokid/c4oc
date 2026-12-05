<script lang="ts">
	import { onMount } from 'svelte';
	import Board from '#lib/components/Board.svelte';
	import Header from '#lib/components/Header.svelte';
	import PlayerBar from '#lib/components/PlayerBar.svelte';
	import { formatClock } from '#lib/game/clock.ts';
	import {
		GRACE_MS,
		cleanName,
		isCode,
		pieceOf,
		type ClockSpec,
		type GameEnd,
		type Seat,
		type Snapshot
	} from '#lib/game/protocol.ts';
	import { drop, type Cell } from '#lib/game/rules.ts';
	import { GameConnection } from '#lib/net/connection.svelte.ts';
	import { leave } from '#lib/motion.ts';
	import { playerId, savedName, saveName } from '#lib/net/identity.ts';
	import type { PageProps } from './$types';

	/* A game at a link. Whoever made it waits here for a friend; the first
	   other visitor is asked their name and joins; anyone after that watches.
	   The server decides everything — this page shows its latest word, plays
	   your own moves a moment early so they feel instant, and asks. */

	let { params }: PageProps = $props();
	const code = $derived(params.code.toLowerCase());

	let conn = $state<GameConnection | null>(null);
	let headerHeight = $state(72);
	let now = $state(Date.now());
	let name = $state('');
	/** The Copy button says "Copied!" for a moment after you press it. */
	let copied = $state(false);
	let copiedTimer: ReturnType<typeof setTimeout> | undefined;
	/** The homepage already copied the link on the way here. */
	let autoCopied = $state(false);
	let announcement = $state('');

	onMount(() => {
		if (!isCode(code)) return;
		const c = new GameConnection(code, playerId());
		conn = c;
		name = savedName();
		if (sessionStorage.getItem('c4oc:copied') === code) {
			autoCopied = true;
			sessionStorage.removeItem('c4oc:copied');
		}
		const timer = setInterval(() => (now = c.serverNow()), 100);
		return () => {
			clearInterval(timer);
			c.close();
		};
	});

	const s: Snapshot | null = $derived(conn?.snapshot ?? null);
	const me: Seat | null = $derived(s?.seat ?? null);
	const them: Seat | null = $derived(me === null ? null : me === 0 ? 1 : 0);
	const nameOf = (seat: Seat) => s?.players[seat]?.name ?? (seat === 0 ? 'Red' : 'Yellow');

	/* Your own move, shown before the server confirms it. */
	let pending = $state<{ board: Cell[]; ply: number } | null>(null);
	$effect(() => {
		if (!s || !pending) return;
		if (s.moves.length > pending.ply || s.phase !== 'playing' || s.turn !== me) pending = null;
	});
	$effect(() => {
		if (conn?.notice) pending = null;
	});

	const board = $derived(pending?.board ?? s?.board ?? []);
	const myTurn = $derived(
		!!s && s.phase === 'playing' && me !== null && s.turn === me && s.ticking !== null && conn?.status === 'open'
	);

	function ondrop(col: number) {
		if (!s || me === null || !myTurn || pending) return;
		const placed = drop(s.board, col, pieceOf(me));
		if (!placed) return;
		pending = { board: placed.board, ply: s.moves.length };
		conn!.send({ t: 'move', col, ply: s.moves.length });
	}

	/* How many moves have finished falling, so the result waits for the last. */
	let landed = $state(0);
	let seenGame = 0;
	$effect(() => {
		if (!s) return;
		if (seenGame === 0) landed = s.moves.length; // arrived mid-game: nothing to watch fall
		else if (s.game !== seenGame) landed = 0;
		seenGame = s.game;
	});
	function onlanded() {
		landed = board.filter((c) => c !== 0).length;
	}

	let showOver = $state(false);
	$effect(() => {
		if (!s || s.phase !== 'over' || !s.end) {
			showOver = false;
			return;
		}
		const waitForFall = (s.end.kind === 'win' || s.end.kind === 'draw') && landed < s.moves.length;
		if (waitForFall) return;
		const t = setTimeout(() => (showOver = true), s.end.kind === 'win' ? 900 : 300);
		return () => clearTimeout(t);
	});

	/* "Game 2 · Bea goes first", for a moment at the start of each game. */
	let startToast = $state<string | null>(null);
	let toastFor = 0;
	$effect(() => {
		if (!s || s.phase !== 'playing' || s.moves.length > 0 || toastFor === s.game) return;
		toastFor = s.game;
		const who = me === s.first ? 'You go' : `${nameOf(s.first)} goes`;
		startToast = s.game === 1 ? `Coin flip: ${who.toLowerCase()} first` : `Game ${s.game} · ${who} first`;
		announcement = startToast;
		setTimeout(() => (startToast = null), 2600);
	});
	$effect(() => {
		if (s && s.moves.length > 0) startToast = null;
	});

	/* Say each move and each result aloud, for screen readers. */
	let lastMoves = -1;
	$effect(() => {
		if (!s) return;
		if (lastMoves >= 0 && s.moves.length === lastMoves + 1) {
			const mover: Seat = s.phase === 'over' ? (s.end && s.end.kind !== 'draw' ? s.end.winner : s.turn) : s.turn === 0 ? 1 : 0;
			announcement = `${nameOf(mover)} played column ${s.moves[s.moves.length - 1] + 1}.`;
		}
		lastMoves = s.moves.length;
		if (s.phase === 'over' && s.end) announcement = resultTitle(s.end);
	});

	function clockReading(seat: Seat): { clock?: string; low?: boolean } {
		if (!s?.remaining) return {};
		let ms = s.remaining[seat];
		if (s.ticking === seat) ms -= now - s.serverNow;
		return { clock: formatClock(ms), low: s.ticking === seat && ms < 10_000 };
	}

	function clockLabel(c: ClockSpec) {
		return c.kind === 'none' ? 'No clock' : c.kind === 'move' ? `${c.seconds}s per move` : `${c.minutes} min + ${c.increment}s`;
	}

	function resultTitle(end: GameEnd): string {
		if (end.kind === 'draw') return "It's a draw";
		if (me === null) return `${nameOf(end.winner)} wins!`;
		return end.winner === me ? 'You win!' : `${nameOf(end.winner)} wins`;
	}

	function resultDetail(end: GameEnd): string | null {
		if (end.kind === 'timeout') {
			const loser: Seat = end.winner === 0 ? 1 : 0;
			return loser === me ? 'You ran out of time.' : `${nameOf(loser)} ran out of time.`;
		}
		if (end.kind === 'abandon') return `${nameOf(end.winner === 0 ? 1 : 0)} left the game.`;
		return null;
	}

	const link = $derived(typeof location === 'undefined' ? '' : `${location.origin}/g/${code}`);

	async function copyLink() {
		try {
			await navigator.clipboard.writeText(link);
			copied = true;
			clearTimeout(copiedTimer);
			copiedTimer = setTimeout(() => (copied = false), 2000);
		} catch {
			copied = false;
		}
	}

	function share() {
		navigator.share?.({ title: 'Play Connect 4 with me', url: link }).catch(() => {});
	}

	function join(event: SubmitEvent) {
		event.preventDefault();
		const clean = cleanName(name);
		if (!clean) return;
		saveName(clean);
		conn?.send({ t: 'join', name: clean });
	}

	/* Someone dropped out mid-game: how long until the win can be claimed. */
	const away = $derived.by(() => {
		if (!s || s.phase !== 'playing') return null;
		const seat = ([0, 1] as Seat[]).find((x) => s.absentSince[x] !== null);
		if (seat === undefined) return null;
		const left = GRACE_MS - (now - s.absentSince[seat]!);
		return { seat, left, canClaim: me !== null && seat !== me && left <= 0 };
	});
</script>

<svelte:head><title>{s && s.phase !== 'waiting' ? `${nameOf(0)} vs ${nameOf(1)}` : 'Game'} · c4oc</title></svelte:head>

{#if s}
	<Board
		{board}
		turn={pieceOf(s.turn)}
		win={s.end?.kind === 'win' ? s.end.cells : null}
		interactive={myTurn && !pending}
		top={headerHeight + 8}
		bottom={24}
		{ondrop}
		{onlanded}
	/>
{/if}

<Header bind:height={headerHeight}>
	{#snippet center()}
		{#if s}
			<PlayerBar
				red={{
					name: s.players[0]?.name ?? null,
					active: s.phase === 'playing' && s.turn === 0,
					you: me === 0,
					away: !!s.players[0] && !s.players[0].connected,
					...clockReading(0)
				}}
				yellow={{
					name: s.players[1]?.name ?? null,
					active: s.phase === 'playing' && s.turn === 1,
					you: me === 1,
					away: !!s.players[1] && !s.players[1].connected,
					...clockReading(1)
				}}
				score={s.score}
				spectators={s.spectators}
			/>
		{/if}
	{/snippet}
</Header>

<div class="stack" style:top="{headerHeight + 8}px">
	{#if !isCode(code) || conn?.status === 'not-found'}
		<section class="card panel rise" aria-labelledby="nf">
			<h2 id="nf">This game doesn't exist</h2>
			<p>It may have finished a while ago and been cleared away, or the link is mistyped.</p>
			<a class="btn primary" href="/">Start a new game</a>
		</section>
	{:else if !s}
		<p class="pill rise">Connecting…</p>
	{:else}
		{#if conn?.status === 'reconnecting'}
			<p class="pill rise" role="status" out:leave>Connection lost. Reconnecting…</p>
		{/if}

		{#if s.phase === 'waiting' && me === 0}
			<section class="card panel rise" aria-labelledby="wait">
				<h2 id="wait">Send this link to a friend</h2>
				<div class="row">
					<input class="field link" readonly value={link} aria-label="Game link" onfocus={(e) => e.currentTarget.select()} />
					<button class="btn primary" onclick={copyLink}>
						<!-- Both labels share one cell, so the button keeps the wider
						     one's width and only the words change. -->
						<span class="swap">
							<span class="ghost" aria-hidden="true">Copied!</span>
							{#key copied}<span class="rise">{copied ? 'Copied!' : 'Copy'}</span>{/key}
						</span>
					</button>
					{#if typeof navigator !== 'undefined' && 'share' in navigator}
						<button class="btn" onclick={share}>Share</button>
					{/if}
				</div>
				<p class="sub">
					{#if autoCopied}Already copied to your clipboard ·{/if}
					The game starts as soon as they open it · {clockLabel(s.clock)}
				</p>
			</section>
		{:else if s.phase === 'waiting' && me === null}
			<form class="card panel rise" aria-labelledby="join" onsubmit={join}>
				<h2 id="join">{nameOf(0)} wants to play Connect 4</h2>
				<div class="row">
					<input
						class="field"
						bind:value={name}
						maxlength="20"
						autocomplete="nickname"
						placeholder="Your name"
						aria-label="Your name"
						required
					/>
					<button class="btn primary" type="submit" disabled={!cleanName(name)}>Join game</button>
				</div>
				<p class="sub">{clockLabel(s.clock)} · you'll play yellow</p>
			</form>
		{:else if me === null && s.phase !== 'waiting'}
			<p class="pill rise">You're watching</p>
		{/if}

		{#if startToast}
			<p class="pill toast rise" role="status" out:leave>{startToast}</p>
		{/if}

		{#if away}
			<section class="card panel slim rise" role="status" out:leave>
				{#if away.left > 0}
					<p>{nameOf(away.seat)} disconnected. Waiting for them… {Math.ceil(away.left / 1000)}s</p>
				{:else if away.canClaim}
					<p>{nameOf(away.seat)} hasn't come back.</p>
					<button class="btn primary rise" onclick={() => conn?.send({ t: 'claim' })}>Claim the win</button>
				{:else}
					<p>{nameOf(away.seat)} disconnected. The game is paused.</p>
				{/if}
			</section>
		{/if}

		{#if showOver && s.end}
			<section class="card panel result rise" aria-labelledby="result">
				<h2 id="result">
					{#if s.end.kind !== 'draw'}<span class="chip {s.end.winner === 0 ? 'red' : 'yellow'}" aria-hidden="true"></span>{/if}
					{resultTitle(s.end)}
				</h2>
				{#if resultDetail(s.end)}<p class="sub">{resultDetail(s.end)}</p>{/if}
				{#if me !== null && them !== null}
					{#if s.rematch[me]}
						<p class="sub rise" role="status">Waiting for {nameOf(them)} to accept…</p>
					{:else}
						<button class="btn primary rise" onclick={() => conn?.send({ t: 'rematch' })}>
							{s.rematch[them] ? `${nameOf(them)} wants a rematch — play again` : 'Rematch'}
						</button>
					{/if}
				{/if}
			</section>
		{/if}

		{#if conn?.notice}
			<p class="pill rise" role="alert" out:leave>{conn.notice}</p>
		{/if}
	{/if}
</div>

<p class="visually-hidden" aria-live="polite">{announcement}</p>

<style>
	.swap {
		display: grid;
		justify-items: center;
	}

	.swap > * {
		grid-area: 1 / 1;
	}

	.ghost {
		visibility: hidden;
	}

	.stack {
		position: fixed;
		left: 50%;
		z-index: 1;
		transform: translateX(-50%);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		width: min(560px, calc(100vw - 24px));
		pointer-events: none;
	}

	.stack > :global(*) {
		pointer-events: auto;
	}

	.panel {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 12px;
		width: 100%;
		box-sizing: border-box;
		margin: 0;
		padding: 16px 20px;
		text-align: center;
		animation: rise 0.35s cubic-bezier(0.2, 1.4, 0.4, 1) both;
	}

	.panel.slim {
		flex-direction: row;
		justify-content: center;
		flex-wrap: wrap;
		padding: 10px 16px;
	}

	.panel h2 {
		display: flex;
		align-items: center;
		gap: 12px;
		margin: 0;
		font-size: 25px;
	}

	.panel p {
		margin: 0;
	}

	.sub {
		color: var(--sub);
		font-size: 15px;
	}

	.row {
		display: flex;
		gap: 10px;
		width: 100%;
	}

	.row .field {
		flex: 1;
	}

	.link {
		font-size: 15px;
	}

	.pill {
		margin: 0;
		padding: 6px 14px;
		border-radius: 999px;
		background: var(--panel);
		box-shadow:
			inset 2px 2px 0 var(--panel-hi),
			inset -2px -2px 0 var(--panel-lo);
		font-size: 15px;
	}

	.toast {
		font-size: 18px;
		padding: 8px 18px;
		animation: rise 0.35s cubic-bezier(0.2, 1.4, 0.4, 1) both;
	}

	@keyframes rise {
		from {
			opacity: 0;
			transform: translateY(-12px);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.panel,
		.toast {
			animation: none;
		}
	}

	@media (max-width: 480px) {
		.row {
			flex-wrap: wrap;
		}
		.panel h2 {
			font-size: 20px;
		}
	}
</style>
