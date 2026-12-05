<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { COLS, ROWS, landingRow, type Board, type Player } from '#lib/game/rules.ts';
	import { createBoardRenderer, type BoardRenderer, type Layout } from '#lib/render/board.gl.ts';
	import { prefs } from '#lib/prefs.svelte.ts';
	import { theme } from '#lib/theme.svelte.ts';

	/* The board, full-window, drawn by the shader. It shows `board` as it is,
	   except that a piece that has just appeared falls into place first, so the
	   same component animates your own moves and (later) your opponent's.

	   It decides nothing: it says which column the player chose (ondrop) and
	   when a piece has come to rest (onlanded); the page applies the rules. */

	type Props = {
		board: Board;
		/** Whose piece waits above the board. */
		turn: Player;
		/** The winning cells, once there are some. */
		win?: number[] | null;
		/** Whether the player may drop a piece now. */
		interactive?: boolean;
		/** Space kept clear for the UI, in CSS px. */
		top?: number;
		bottom?: number;
		ondrop?: (col: number) => void;
		onlanded?: () => void;
	};

	let { board, turn, win = null, interactive = true, top = 72, bottom = 64, ondrop, onlanded }: Props = $props();

	/** CSS px to a cell. */
	const CELL = 2;

	let width = $state(0);
	let height = $state(0);
	let canvas: HTMLCanvasElement;
	let failed = $state(false);

	const cols = $derived(Math.max(1, Math.ceil(width / CELL)));
	const rows = $derived(Math.max(1, Math.ceil(height / CELL)));
	const layout: Layout = $derived.by(() => {
		const t = Math.ceil(top / CELL);
		const b = Math.ceil(bottom / CELL);
		// On a tall phone screen the board takes nearly the full width and sits
		// low, where a thumb can reach it; elsewhere it is centred.
		const portrait = rows > cols * 1.3;
		const across = portrait ? 7.15 : 7.3;
		const c = Math.max(14, Math.min(40, Math.floor(Math.min((cols - 8) / across, (rows - t - b) / 7.8))));
		const free = rows - t - b - 7.8 * c;
		return {
			width: cols,
			height: rows,
			x: Math.floor((cols - COLS * c) / 2),
			y: Math.round(t + 1.8 * c + Math.max(0, free * (portrait ? 0.8 : 0.5))),
			c
		};
	});

	/* The column being aimed at, by pointer or keyboard, or null. */
	let aim = $state<number | null>(null);

	/* A piece on its way down: where it is, how fast, where it stops. */
	type Fall = { index: number; col: number; row: number; player: number; y: number; vy: number };
	let fall: Fall | null = null;
	let shown: Board = [];
	let winStart: number | null = null;
	let hoverX = 0;

	const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

	const colCenter = (col: number) => layout.x + (col + 0.5) * layout.c;
	const rowCenter = (row: number) => layout.y + (row + 0.5) * layout.c;
	const hoverY = () => layout.y - 1.2 * layout.c;

	// Notice a piece that has just appeared, and drop it in. Only `board` is
	// tracked: a resize or a change of `win` must not restart a fall.
	$effect(() => {
		const next = board;
		untrack(() => settle(next));
	});

	function settle(next: Board) {
		const added: number[] = [];
		let removed = false;
		for (let i = 0; i < next.length; i++) {
			if ((shown[i] ?? 0) === 0 && next[i] !== 0) added.push(i);
			else if ((shown[i] ?? 0) !== 0 && next[i] !== (shown[i] ?? 0)) removed = true;
		}
		if (added.length === 0 && !removed && shown.length === next.length) {
			// The same position again (say, the server confirming your own
			// move): leave any fall in flight alone.
		} else if (added.length === 1 && !removed && shown.length === next.length) {
			const i = added[0];
			const col = i % COLS;
			fall = { index: i, col, row: Math.floor(i / COLS), player: next[i], y: hoverY(), vy: 0 };
			hoverX = colCenter(col);
		} else {
			fall = null;
		}
		if (!win) winStart = null;
		shown = next.slice();
	}

	function chooseColumn(col: number) {
		if (!interactive || fall || win) return;
		if (landingRow(board, col) < 0) return;
		ondrop?.(col);
	}

	function columnAt(event: PointerEvent): number {
		const x = event.offsetX / CELL;
		return Math.max(0, Math.min(COLS - 1, Math.floor((x - layout.x) / layout.c)));
	}

	function onpointermove(event: PointerEvent) {
		aim = columnAt(event);
	}

	function onpointerleave(event: PointerEvent) {
		if (event.pointerType === 'mouse') aim = null;
	}

	function onpointerup(event: PointerEvent) {
		if (event.button !== 0) return;
		const col = columnAt(event);
		aim = col;
		chooseColumn(col);
		if (event.pointerType !== 'mouse') aim = null;
	}

	function onkeydown(event: KeyboardEvent) {
		const current = aim ?? 3;
		if (event.key === 'ArrowLeft') aim = Math.max(0, current - 1);
		else if (event.key === 'ArrowRight') aim = Math.min(COLS - 1, current + 1);
		else if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') chooseColumn(current);
		else if (/^[1-7]$/.test(event.key)) {
			aim = Number(event.key) - 1;
			chooseColumn(aim);
		} else return;
		event.preventDefault();
	}

	onMount(() => {
		let renderer: BoardRenderer;
		try {
			renderer = createBoardRenderer(canvas);
		} catch (error) {
			console.error(error);
			failed = true;
			return;
		}

		let themeName = '';
		let last = performance.now();
		let raf = 0;
		const cells = new Float32Array(COLS * ROWS);

		const frame = (now: number) => {
			const dt = Math.min(1 / 30, (now - last) / 1000);
			last = now;
			const L = layout;
			const unit = L.c / 14;

			if (theme.name !== themeName) {
				themeName = theme.name;
				renderer.setTheme(theme.current);
			}

			// The fall: gravity, a small bounce, then rest.
			if (fall) {
				const g = 90 * L.c;
				const landY = rowCenter(fall.row);
				fall.vy += g * dt;
				fall.y += fall.vy * dt;
				if (fall.y >= landY) {
					fall.y = landY;
					if (!reducedMotion && fall.vy > 1.5 * L.c) fall.vy = -fall.vy * 0.15;
					else {
						fall = null;
						onlanded?.();
					}
				}
			}

			if (win && !fall && winStart === null) winStart = now;
			const t = winStart === null ? -1 : (now - winStart) / 1000;

			for (let i = 0; i < cells.length; i++) {
				cells[i] = fall && fall.index === i ? 0 : shown[i] ?? 0;
			}
			if (t >= 0 && win) for (const i of win) cells[i] += 4;

			// The waiting piece glides to the column aimed at, and bobs.
			const showHover = interactive && !fall && !win && aim !== null;
			if (aim !== null) {
				const target = colCenter(aim);
				hoverX += (target - hoverX) * (1 - Math.exp(-dt * 22));
				if (Math.abs(target - hoverX) < 0.25) hoverX = target;
			}
			const bob = reducedMotion ? 0 : Math.round(Math.sin(now / 320) * unit);
			const ghostRow = showHover && aim !== null ? landingRow(board, aim) : -1;

			renderer.draw(L, {
				cells,
				fall: fall ? { x: colCenter(fall.col), y: Math.round(fall.y), player: fall.player } : null,
				hover: showHover ? { x: Math.round(hoverX), y: Math.round(hoverY()) + bob, player: turn } : null,
				ghost: ghostRow >= 0 && aim !== null ? { col: aim, row: ghostRow, player: turn } : null,
				glow: t < 0 ? 0 : reducedMotion ? 0.6 : 0.5 + 0.5 * Math.sin(t * 6),
				dim: t < 0 ? 0 : Math.min(1, t / 0.4),
				wave: t < 0 ? 0 : t * 60 * unit,
				waveLight: t < 0 || reducedMotion ? 0 : Math.max(0, 1 - t) * 0.3,
				symbols: prefs.symbols
			});
			raf = requestAnimationFrame(frame);
		};
		raf = requestAnimationFrame(frame);

		return () => {
			cancelAnimationFrame(raf);
			renderer.destroy();
		};
	});
</script>

<!-- The board is one keyboard-operable widget (role="application"): it takes
     focus so arrow keys aim and Enter drops, as announced in its label. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
	class="board fade-in"
	bind:clientWidth={width}
	bind:clientHeight={height}
	role="application"
	aria-label="Connect 4 board. Left and right arrows choose a column, Enter drops a piece, or press 1 to 7."
	tabindex="0"
	{onkeydown}
>
	<canvas
		bind:this={canvas}
		style:width="{cols * CELL}px"
		style:height="{rows * CELL}px"
		class:clickable={interactive && !win}
		{onpointermove}
		{onpointerleave}
		{onpointerup}
	></canvas>
	{#if failed}
		<p class="failed">This browser can't draw the board (it needs WebGL 2).</p>
	{/if}
</div>

<style>
	.board {
		position: fixed;
		inset: 0;
		overflow: hidden;
		outline: none;
		background: var(--ground);
	}

	canvas {
		display: block;
		image-rendering: pixelated;
		touch-action: none;
	}

	.clickable {
		cursor: pointer;
	}

	.failed {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		margin: 0;
		padding: 2rem;
		text-align: center;
	}
</style>
