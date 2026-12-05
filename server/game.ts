import { drop, emptyBoard, outcomeAfter, type Cell } from '../src/lib/game/rules.ts';
import {
	CLOCKS,
	GRACE_MS,
	pieceOf,
	type ClockId,
	type ClockSpec,
	type GameEnd,
	type Seat,
	type Snapshot
} from '../src/lib/game/protocol.ts';

/* One game at a link: two seats, a series of games between them, and
   whoever else is watching. Everything here is decided on the server, so a
   player's browser can only ask.

   Time and chance come in through Deps, so tests can drive them. */

export type Deps = {
	now: () => number;
	random: () => number;
	setTimer: (ms: number, fn: () => void) => unknown;
	clearTimer: (handle: unknown) => void;
	/** Called after every change, to send everyone the new state. */
	changed: () => void;
};

type SeatState = { pid: string; name: string };

export type Refusal = { error: string };
const refuse = (error: string): Refusal => ({ error });

const other = (seat: Seat): Seat => (seat === 0 ? 1 : 0);

export class Game {
	readonly code: string;
	readonly clockId: ClockId;
	readonly clock: ClockSpec;
	readonly createdAt: number;
	lastActive: number;

	private seats: [SeatState | null, SeatState | null];
	/** Open sockets on this game, by player id (a player may have several tabs). */
	private conns = new Map<string, number>();

	private phase: Snapshot['phase'] = 'waiting';
	private game = 0;
	private first: Seat = 0;
	private turn: Seat = 0;
	private board: Cell[] = emptyBoard();
	private moves: number[] = [];
	private end: GameEnd | null = null;
	private score: [number, number] = [0, 0];
	private rematch: [boolean, boolean] = [false, false];
	private absentSince: [number | null, number | null] = [null, null];

	/* The clocks. `banked` is each seat's time left as of the start of the
	   current turn; the running seat's live time is banked minus the time
	   since `turnStart`. While paused, `spent` holds the turn's time so far. */
	private banked: [number, number] = [0, 0];
	private turnStart: number | null = null;
	private spent = 0;
	private flag: unknown = null;

	constructor(
		code: string,
		clockId: ClockId,
		creator: { pid: string; name: string },
		private deps: Deps
	) {
		this.code = code;
		this.clockId = clockId;
		this.clock = CLOCKS[clockId].spec;
		this.seats = [{ pid: creator.pid, name: creator.name }, null];
		this.createdAt = this.lastActive = deps.now();
		this.banked = [this.fullTime(), this.fullTime()];
	}

	/** Each player's time at the start of a game. */
	private fullTime(): number {
		const c = this.clock;
		return c.kind === 'total' ? c.minutes * 60_000 : c.kind === 'move' ? c.seconds * 1000 : 0;
	}

	seatOf(pid: string): Seat | null {
		if (this.seats[0]?.pid === pid) return 0;
		if (this.seats[1]?.pid === pid) return 1;
		return null;
	}

	get sockets(): number {
		let n = 0;
		for (const c of this.conns.values()) n += c;
		return n;
	}

	private here(seat: Seat): boolean {
		const s = this.seats[seat];
		return !!s && (this.conns.get(s.pid) ?? 0) > 0;
	}

	private get watchers(): number {
		let n = this.sockets;
		for (const s of this.seats) if (s) n -= this.conns.get(s.pid) ?? 0;
		return n;
	}

	/* ------------------------------------------------------------ presence */

	connect(pid: string) {
		this.lastActive = this.deps.now();
		this.conns.set(pid, (this.conns.get(pid) ?? 0) + 1);
		const seat = this.seatOf(pid);
		if (seat !== null) {
			if (this.absentSince[seat] !== null) {
				this.absentSince[seat] = null;
				this.resumeIfPresent();
			}
		}
		this.deps.changed();
	}

	disconnect(pid: string) {
		this.lastActive = this.deps.now();
		const left = (this.conns.get(pid) ?? 1) - 1;
		if (left > 0) this.conns.set(pid, left);
		else this.conns.delete(pid);
		const seat = this.seatOf(pid);
		if (seat !== null) {
			if (left === 0 && this.phase === 'playing') {
				this.absentSince[seat] = this.deps.now();
				this.pause();
			}
		}
		this.deps.changed();
	}

	/* ------------------------------------------------------------- actions */

	join(pid: string, name: string): Refusal | null {
		if (this.seatOf(pid) !== null) return null;
		if (this.seats[1]) return refuse('This game already has two players.');
		if (!name) return refuse('Pick a name first.');
		this.seats[1] = { pid, name };
		this.first = this.deps.random() < 0.5 ? 0 : 1;
		this.startGame();
		this.deps.changed();
		return null;
	}

	move(pid: string, col: number, ply: number): Refusal | null {
		const seat = this.seatOf(pid);
		if (seat === null) return refuse('You are watching this game.');
		if (this.phase !== 'playing') return refuse('The game is not on.');
		if (this.isPaused()) return refuse('The game is paused.');
		if (seat !== this.turn) return refuse("It isn't your turn.");
		if (ply !== this.moves.length) return refuse('That move is out of date.');

		const now = this.deps.now();
		const used = now - this.turnStart!;
		if (this.overTime(seat, used)) {
			this.timeOut(seat);
			return refuse('Your time ran out.');
		}

		const placed = drop(this.board, col, pieceOf(seat));
		if (!placed) return refuse('That column is full.');

		this.lastActive = now;
		this.board = placed.board;
		this.moves.push(col);
		if (this.clock.kind === 'total') this.banked[seat] += this.clock.increment * 1000 - used;

		const outcome = outcomeAfter(placed.board, placed.row, placed.col);
		if (outcome.kind === 'win') this.finish({ kind: 'win', winner: seat, cells: outcome.cells });
		else if (outcome.kind === 'draw') this.finish({ kind: 'draw' });
		else {
			this.turn = other(seat);
			this.startTurn();
		}
		this.deps.changed();
		return null;
	}

	requestRematch(pid: string): Refusal | null {
		const seat = this.seatOf(pid);
		if (seat === null) return refuse('You are watching this game.');
		if (this.phase !== 'over') return refuse('The game is still on.');
		this.rematch[seat] = true;
		if (this.rematch[0] && this.rematch[1]) {
			this.first = other(this.first);
			this.startGame();
		}
		this.deps.changed();
		return null;
	}

	/** Take the win from an opponent who has been gone longer than the grace period. */
	claim(pid: string): Refusal | null {
		const seat = this.seatOf(pid);
		if (seat === null) return refuse('You are watching this game.');
		if (this.phase !== 'playing') return refuse('The game is not on.');
		const gone = this.absentSince[other(seat)];
		if (gone === null) return refuse('Your opponent is here.');
		if (this.deps.now() - gone < GRACE_MS) return refuse('Give them a little longer.');
		this.finish({ kind: 'abandon', winner: seat });
		this.deps.changed();
		return null;
	}

	/* --------------------------------------------------------------- state */

	snapshot(pid: string): Snapshot {
		const now = this.deps.now();
		const ticking = this.phase === 'playing' && !this.isPaused() ? this.turn : null;
		let remaining: [number, number] | null = null;
		if (this.clock.kind !== 'none') {
			remaining = [...this.banked] as [number, number];
			if (this.phase === 'playing') {
				const used = this.turnStart === null ? this.spent : now - this.turnStart;
				remaining[this.turn] = Math.max(0, remaining[this.turn] - used);
			}
		}
		const view = (seat: Seat) => {
			const s = this.seats[seat];
			return s ? { name: s.name, connected: this.here(seat) } : null;
		};
		return {
			code: this.code,
			seat: this.seatOf(pid),
			players: [view(0), view(1)],
			spectators: this.watchers,
			phase: this.phase,
			game: this.game,
			first: this.first,
			turn: this.turn,
			board: this.board.slice(),
			moves: this.moves.slice(),
			end: this.end,
			score: [...this.score],
			clock: this.clock,
			remaining,
			ticking,
			rematch: [...this.rematch],
			absentSince: [...this.absentSince],
			serverNow: now
		};
	}

	dispose() {
		this.clearFlag();
	}

	/* ----------------------------------------------------------- internals */

	private startGame() {
		this.phase = 'playing';
		this.game++;
		this.board = emptyBoard();
		this.moves = [];
		this.end = null;
		this.rematch = [false, false];
		this.turn = this.first;
		this.banked = [this.fullTime(), this.fullTime()];
		this.absentSince = [this.here(0) ? null : this.deps.now(), this.here(1) ? null : this.deps.now()];
		this.spent = 0;
		this.turnStart = null;
		this.resumeIfPresent();
	}

	/** Start the turn's clock afresh (after a move). */
	private startTurn() {
		if (this.clock.kind === 'move') this.banked[this.turn] = this.clock.seconds * 1000;
		this.spent = 0;
		this.turnStart = null;
		this.resumeIfPresent();
	}

	private isPaused() {
		return this.turnStart === null;
	}

	private pause() {
		if (this.turnStart === null) return;
		this.spent = this.deps.now() - this.turnStart;
		this.turnStart = null;
		this.clearFlag();
	}

	/** Run the clock, unless someone is missing. */
	private resumeIfPresent() {
		if (this.phase !== 'playing' || this.turnStart !== null) return;
		if (this.absentSince[0] !== null || this.absentSince[1] !== null) return;
		this.turnStart = this.deps.now() - this.spent;
		this.armFlag();
	}

	private overTime(seat: Seat, used: number) {
		return this.clock.kind !== 'none' && used >= this.banked[seat];
	}

	private armFlag() {
		this.clearFlag();
		if (this.clock.kind === 'none' || this.turnStart === null) return;
		const seat = this.turn;
		const left = this.banked[seat] - (this.deps.now() - this.turnStart);
		this.flag = this.deps.setTimer(Math.max(0, left), () => {
			this.flag = null;
			if (this.phase === 'playing' && this.turn === seat && this.turnStart !== null) {
				this.timeOut(seat);
				this.deps.changed();
			}
		});
	}

	private clearFlag() {
		if (this.flag !== null) this.deps.clearTimer(this.flag);
		this.flag = null;
	}

	private timeOut(seat: Seat) {
		this.banked[seat] = 0;
		this.finish({ kind: 'timeout', winner: other(seat) });
	}

	private finish(end: GameEnd) {
		if (this.turnStart !== null) this.spent = this.deps.now() - this.turnStart;
		if (this.clock.kind !== 'none' && end.kind !== 'timeout') {
			// Freeze the mover's clock where it stood.
			this.banked[this.turn] = Math.max(0, this.banked[this.turn] - (end.kind === 'win' || end.kind === 'draw' ? 0 : this.spent));
		}
		this.turnStart = null;
		this.spent = 0;
		this.clearFlag();
		this.phase = 'over';
		this.end = end;
		this.absentSince = [null, null];
		if (end.kind !== 'draw') this.score[end.winner]++;
	}
}
