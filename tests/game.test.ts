import { describe, expect, test } from 'bun:test';
import { Game } from '../server/game.ts';
import { GRACE_MS, type ClockId } from '../src/lib/game/protocol.ts';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';

/** A game on a fake clock: `tick` moves time on and fires any timers due. */
function setup(clock: ClockId = 'none', coin = 0.1) {
	let now = 1_000_000;
	let changes = 0;
	const timers = new Map<number, { at: number; fn: () => void }>();
	let nextId = 1;
	const game = new Game('abcde', clock, { pid: A, name: 'Ada' }, {
		now: () => now,
		random: () => coin,
		setTimer: (ms, fn) => {
			const id = nextId++;
			timers.set(id, { at: now + ms, fn });
			return id;
		},
		clearTimer: (id) => timers.delete(id as number),
		changed: () => changes++
	});
	const tick = (ms: number) => {
		now += ms;
		for (const [id, t] of [...timers]) {
			if (t.at <= now) {
				timers.delete(id);
				t.fn();
			}
		}
	};
	return { game, tick, changes: () => changes };
}

/** Both players in, and connected. Coin 0.1 puts seat 0 (Ada, red) first. */
function started(clock: ClockId = 'none', coin = 0.1) {
	const env = setup(clock, coin);
	env.game.connect(A);
	env.game.connect(B);
	expect(env.game.join(B, 'Bea')).toBeNull();
	return env;
}

describe('joining', () => {
	test('the creator waits for a second player', () => {
		const { game } = setup();
		game.connect(A);
		const s = game.snapshot(A);
		expect(s.phase).toBe('waiting');
		expect(s.seat).toBe(0);
		expect(s.players).toEqual([{ name: 'Ada', connected: true }, null]);
		expect(s.remaining).toBeNull();
	});

	test('the second visitor joins and the game starts on a coin flip', () => {
		const { game } = started('none', 0.9);
		const s = game.snapshot(B);
		expect(s.phase).toBe('playing');
		expect(s.seat).toBe(1);
		expect(s.first).toBe(1);
		expect(s.turn).toBe(1);
		expect(s.players[1]).toEqual({ name: 'Bea', connected: true });
	});

	test('a third visitor watches and cannot join', () => {
		const { game } = started();
		game.connect(C);
		expect(game.snapshot(C).seat).toBeNull();
		expect(game.snapshot(A).spectators).toBe(1);
		expect(game.join(C, 'Cy')).toEqual({ error: 'This game already has two players.' });
	});

	test('a joiner with two tabs open is one player, not a watcher', () => {
		const { game } = setup();
		game.connect(A);
		game.connect(B);
		game.connect(B);
		game.join(B, 'Bea');
		expect(game.snapshot(A).spectators).toBe(0);
		game.disconnect(B);
		expect(game.snapshot(A).players[1]?.connected).toBe(true);
	});
});

describe('moves', () => {
	test('players alternate, and out-of-turn or stale moves are refused', () => {
		const { game } = started();
		expect(game.move(B, 0, 0)).toEqual({ error: "It isn't your turn." });
		expect(game.move(A, 3, 0)).toBeNull();
		expect(game.move(B, 3, 0)).toEqual({ error: 'That move is out of date.' });
		expect(game.move(B, 3, 1)).toBeNull();
		const s = game.snapshot(C);
		expect(s.moves).toEqual([3, 3]);
		expect(s.board[5 * 7 + 3]).toBe(1);
		expect(s.board[4 * 7 + 3]).toBe(2);
	});

	test('watchers cannot move', () => {
		const { game } = started();
		game.connect(C);
		expect(game.move(C, 0, 0)).toEqual({ error: 'You are watching this game.' });
	});

	test('four in a row wins and scores', () => {
		const { game } = started();
		for (const [pid, col] of [[A, 0], [B, 0], [A, 1], [B, 1], [A, 2], [B, 2], [A, 3]] as const) {
			expect(game.move(pid, col, game.snapshot(pid).moves.length)).toBeNull();
		}
		const s = game.snapshot(A);
		expect(s.phase).toBe('over');
		expect(s.end).toEqual({ kind: 'win', winner: 0, cells: [35, 36, 37, 38] });
		expect(s.score).toEqual([1, 0]);
		expect(game.move(B, 4, 7)).toEqual({ error: 'The game is not on.' });
	});
});

describe('rematch', () => {
	test('needs both players, then the other player goes first', () => {
		const { game } = started();
		for (const [pid, col] of [[A, 0], [B, 1], [A, 0], [B, 1], [A, 0], [B, 1], [A, 0]] as const) {
			game.move(pid, col, game.snapshot(pid).moves.length);
		}
		expect(game.requestRematch(A)).toBeNull();
		expect(game.snapshot(A).phase).toBe('over');
		expect(game.snapshot(B).rematch).toEqual([true, false]);
		game.requestRematch(B);
		const s = game.snapshot(A);
		expect(s.phase).toBe('playing');
		expect(s.game).toBe(2);
		expect(s.first).toBe(1);
		expect(s.turn).toBe(1);
		expect(s.moves).toEqual([]);
		expect(s.score).toEqual([1, 0]);
	});
});

describe('clocks', () => {
	test('clocks show full time while waiting for the second player', () => {
		const { game } = setup('3+2');
		game.connect(A);
		expect(game.snapshot(A).remaining).toEqual([180_000, 180_000]);
		expect(game.snapshot(A).ticking).toBeNull();
	});

	test('a total clock counts down only the player to move, and adds the increment', () => {
		const { game, tick } = started('3+2');
		tick(10_000);
		let s = game.snapshot(A);
		expect(s.remaining).toEqual([170_000, 180_000]);
		expect(s.ticking).toBe(0);
		game.move(A, 3, 0);
		s = game.snapshot(A);
		expect(s.remaining).toEqual([172_000, 180_000]);
		expect(s.ticking).toBe(1);
	});

	test('running out of time loses', () => {
		const { game, tick } = started('3+2');
		tick(180_000);
		const s = game.snapshot(A);
		expect(s.phase).toBe('over');
		expect(s.end).toEqual({ kind: 'timeout', winner: 1 });
		expect(s.score).toEqual([0, 1]);
	});

	test('a per-move clock resets each turn', () => {
		const { game, tick } = started('move30');
		tick(25_000);
		game.move(A, 0, 0);
		tick(25_000);
		game.move(B, 0, 1);
		expect(game.snapshot(A).remaining).toEqual([30_000, 30_000]);
		tick(30_000);
		expect(game.snapshot(A).end).toEqual({ kind: 'timeout', winner: 1 });
	});
});

describe('disconnects', () => {
	test('the game pauses while a player is away, and resumes when they return', () => {
		const { game, tick } = started('3+2');
		tick(5_000);
		game.disconnect(B);
		let s = game.snapshot(A);
		expect(s.ticking).toBeNull();
		expect(s.absentSince[1]).not.toBeNull();
		tick(60_000); // paused: nobody's clock runs
		expect(game.snapshot(A).remaining).toEqual([175_000, 180_000]);
		expect(game.move(A, 0, 0)).toEqual({ error: 'The game is paused.' });
		game.connect(B);
		s = game.snapshot(A);
		expect(s.ticking).toBe(0);
		expect(s.absentSince).toEqual([null, null]);
	});

	test('the win can be claimed only after the grace period', () => {
		const { game, tick } = started();
		game.disconnect(B);
		tick(GRACE_MS - 1);
		expect(game.claim(A)).toEqual({ error: 'Give them a little longer.' });
		tick(1);
		expect(game.claim(A)).toBeNull();
		const s = game.snapshot(A);
		expect(s.end).toEqual({ kind: 'abandon', winner: 0 });
		expect(s.score).toEqual([1, 0]);
	});

	test('a disconnect while waiting does not pause anything', () => {
		const { game } = setup();
		game.connect(A);
		game.disconnect(A);
		expect(game.snapshot(A).absentSince).toEqual([null, null]);
		expect(game.snapshot(A).players[0]?.connected).toBe(false);
	});
});
