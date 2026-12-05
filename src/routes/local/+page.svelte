<script lang="ts">
	import { onMount } from 'svelte';
	import Board from '#lib/components/Board.svelte';
	import Header from '#lib/components/Header.svelte';
	import PlayerBar from '#lib/components/PlayerBar.svelte';
	import { drop, emptyBoard, other, outcomeAfter, RED, type Cell, type Outcome, type Player } from '#lib/game/rules.ts';

	/* Both players on one device: for practice, and for tuning the board's
	   feel without a second window. */

	const NAME: Record<Player, string> = { 1: 'Red', 2: 'Yellow' };

	let board = $state<Cell[]>(emptyBoard());
	let first = $state<Player>(RED);
	let turn = $state<Player>(RED);
	let outcome = $state<Outcome>({ kind: 'playing' });
	let showResult = $state(false);
	let score = $state<[number, number]>([0, 0]);
	let announcement = $state('');
	let headerHeight = $state(72);
	let resultTimer: ReturnType<typeof setTimeout> | undefined;

	function ondrop(col: number) {
		if (outcome.kind !== 'playing') return;
		const placed = drop(board, col, turn);
		if (!placed) return;
		board = placed.board;
		outcome = outcomeAfter(placed.board, placed.row, placed.col);
		announcement = `${NAME[turn]} dropped in column ${col + 1}.`;
		if (outcome.kind === 'playing') turn = other(turn);
	}

	function onlanded() {
		if (outcome.kind === 'playing') return;
		if (outcome.kind === 'win') {
			score[outcome.winner - 1] += 1;
			announcement = `${NAME[outcome.winner]} wins!`;
		} else {
			announcement = "It's a draw.";
		}
		clearTimeout(resultTimer);
		resultTimer = setTimeout(() => (showResult = true), 900);
	}

	// ?moves=4453… sets up a position (columns 1–7, red first), for testing.
	onMount(() => {
		const moves = new URLSearchParams(location.search).get('moves');
		if (!moves || !/^[1-7]+$/.test(moves)) return;
		let next = emptyBoard();
		let player: Player = RED;
		for (const ch of moves) {
			const placed = drop(next, Number(ch) - 1, player);
			if (!placed) break;
			next = placed.board;
			outcome = outcomeAfter(next, placed.row, placed.col);
			if (outcome.kind !== 'playing') break;
			player = other(player);
		}
		board = next;
		turn = player;
		if (outcome.kind !== 'playing') onlanded();
	});

	function playAgain() {
		clearTimeout(resultTimer);
		showResult = false;
		first = other(first);
		turn = first;
		board = emptyBoard();
		outcome = { kind: 'playing' };
		announcement = `New game. ${NAME[turn]} goes first.`;
	}

	const playing = $derived(outcome.kind === 'playing');
</script>

<svelte:head><title>Practice · c4oc</title></svelte:head>

<Board
	{board}
	{turn}
	win={outcome.kind === 'win' ? outcome.cells : null}
	interactive={playing}
	top={headerHeight + 8}
	bottom={24}
	{ondrop}
	{onlanded}
/>

<Header bind:height={headerHeight}>
	{#snippet center()}
		<PlayerBar
			red={{ name: 'Red', active: playing && turn === 1 }}
			yellow={{ name: 'Yellow', active: playing && turn === 2 }}
			{score}
		/>
	{/snippet}
</Header>

{#if showResult}
	<div class="result card rise" role="dialog" aria-labelledby="result-title" style:top="{headerHeight + 8}px">
		<h2 id="result-title">
			{#if outcome.kind === 'win'}
				<span class="chip {outcome.winner === 1 ? 'red' : 'yellow'}"></span>{NAME[outcome.winner]} wins!
			{:else}
				It's a draw
			{/if}
		</h2>
		<button class="btn primary" onclick={playAgain}>Play again</button>
	</div>
{/if}

<p class="visually-hidden" aria-live="polite">{announcement}</p>

<style>
	.result {
		position: fixed;
		left: 50%;
		z-index: 1;
		transform: translateX(-50%);
		display: flex;
		align-items: center;
		gap: 24px;
		padding: 14px 18px 14px 24px;
	}

	.result h2 {
		display: flex;
		align-items: center;
		gap: 12px;
		margin: 0;
		font-size: 25px;
		white-space: nowrap;
	}

</style>
