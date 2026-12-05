/* The rules of Connect 4, and nothing else: pure, so the browser and the
   game server (milestone 2) can share them and agree on every move.

   The board is 7 columns by 6 rows, kept row-major with row 0 at the top,
   so a cell's index is row * COLS + col. */

export const COLS = 7;
export const ROWS = 6;

export type Player = 1 | 2;
export type Cell = 0 | Player;
export type Board = readonly Cell[];

export const RED: Player = 1;
export const YELLOW: Player = 2;

export const other = (p: Player): Player => (p === 1 ? 2 : 1);

export const index = (row: number, col: number) => row * COLS + col;

export function emptyBoard(): Cell[] {
	return Array<Cell>(COLS * ROWS).fill(0);
}

/** The row a piece dropped in `col` would come to rest in, or -1 if the
 *  column is full (or off the board). */
export function landingRow(board: Board, col: number): number {
	if (!Number.isInteger(col) || col < 0 || col >= COLS) return -1;
	for (let row = ROWS - 1; row >= 0; row--) {
		if (board[index(row, col)] === 0) return row;
	}
	return -1;
}

export type Drop = { board: Cell[]; row: number; col: number };

/** Drop `player`'s piece in `col`. Null when the column is full. */
export function drop(board: Board, col: number, player: Player): Drop | null {
	const row = landingRow(board, col);
	if (row < 0) return null;
	const next = board.slice();
	next[index(row, col)] = player;
	return { board: next, row, col };
}

const DIRECTIONS: readonly [number, number][] = [
	[0, 1], // across
	[1, 0], // down
	[1, 1], // diagonal, down-right
	[1, -1] // diagonal, down-left
];

/** The cells that win through the piece at (row, col), as indices: every
 *  line of four or more it is part of. Null when it wins nothing. */
export function winningCells(board: Board, row: number, col: number): number[] | null {
	const player = board[index(row, col)];
	if (player === 0) return null;
	const won = new Set<number>();
	for (const [dr, dc] of DIRECTIONS) {
		const line = [index(row, col)];
		for (const sign of [1, -1]) {
			let r = row + dr * sign;
			let c = col + dc * sign;
			while (r >= 0 && r < ROWS && c >= 0 && c < COLS && board[index(r, c)] === player) {
				line.push(index(r, c));
				r += dr * sign;
				c += dc * sign;
			}
		}
		if (line.length >= 4) line.forEach((i) => won.add(i));
	}
	return won.size > 0 ? [...won].sort((a, b) => a - b) : null;
}

export const isFull = (board: Board) => board.every((cell) => cell !== 0);

export type Outcome =
	| { kind: 'playing' }
	| { kind: 'win'; winner: Player; cells: number[] }
	| { kind: 'draw' };

/** What the board says after a piece lands at (row, col). */
export function outcomeAfter(board: Board, row: number, col: number): Outcome {
	const cells = winningCells(board, row, col);
	if (cells) return { kind: 'win', winner: board[index(row, col)] as Player, cells };
	if (isFull(board)) return { kind: 'draw' };
	return { kind: 'playing' };
}
