import { describe, expect, test } from 'bun:test';
import {
	COLS,
	ROWS,
	drop,
	emptyBoard,
	index,
	isFull,
	landingRow,
	outcomeAfter,
	winningCells,
	type Cell,
	type Player
} from '../src/lib/game/rules.ts';

/** Play columns in turn, red first; returns the board and the last drop. */
function play(cols: number[], first: Player = 1) {
	let board: Cell[] = emptyBoard();
	let player = first;
	let last = { row: -1, col: -1 };
	for (const col of cols) {
		const placed = drop(board, col, player);
		if (!placed) throw new Error(`column ${col} is full`);
		board = placed.board;
		last = { row: placed.row, col: placed.col };
		player = player === 1 ? 2 : 1;
	}
	return { board, last };
}

describe('dropping', () => {
	test('pieces stack from the bottom', () => {
		const { board } = play([3, 3]);
		expect(board[index(ROWS - 1, 3)]).toBe(1);
		expect(board[index(ROWS - 2, 3)]).toBe(2);
		expect(landingRow(board, 3)).toBe(ROWS - 3);
	});

	test('a full column refuses more', () => {
		const { board } = play([0, 0, 0, 0, 0, 0]);
		expect(landingRow(board, 0)).toBe(-1);
		expect(drop(board, 0, 1)).toBeNull();
	});

	test('columns off the board are refused', () => {
		const board = emptyBoard();
		for (const col of [-1, COLS, 2.5, NaN]) expect(drop(board, col, 1)).toBeNull();
	});

	test('dropping does not change the board it was given', () => {
		const board = emptyBoard();
		drop(board, 0, 1);
		expect(board.every((c) => c === 0)).toBe(true);
	});
});

describe('winning', () => {
	test('four across', () => {
		const { board, last } = play([0, 0, 1, 1, 2, 2, 3]);
		expect(outcomeAfter(board, last.row, last.col)).toEqual({
			kind: 'win',
			winner: 1,
			cells: [index(5, 0), index(5, 1), index(5, 2), index(5, 3)]
		});
	});

	test('four down', () => {
		const { board, last } = play([4, 5, 4, 5, 4, 5, 4]);
		const outcome = outcomeAfter(board, last.row, last.col);
		expect(outcome.kind).toBe('win');
	});

	test('four on a rising diagonal', () => {
		// The mockup's game: yellow's diagonal from bottom-left, completed in column 3.
		const { board, last } = play([1, 0, 2, 1, 2, 2, 3, 3, 3, 4, 4, 3], 1);
		const cells = winningCells(board, last.row, last.col);
		expect(cells).toEqual([index(2, 3), index(3, 2), index(4, 1), index(5, 0)].sort((a, b) => a - b));
	});

	test('four on a falling diagonal', () => {
		const { board, last } = play([6, 5, 5, 4, 4, 3, 4, 3, 3, 0, 3]);
		expect(outcomeAfter(board, last.row, last.col).kind).toBe('win');
	});

	test('three is not a win', () => {
		const { board, last } = play([0, 0, 1, 1, 2]);
		expect(outcomeAfter(board, last.row, last.col)).toEqual({ kind: 'playing' });
	});

	test('a piece joining two lines wins with both', () => {
		// Red at bottom row 0,1,2 and 4,5 — filling 3 makes six across.
		const { board, last } = play([0, 0, 1, 1, 2, 2, 4, 4, 5, 5, 3]);
		expect(winningCells(board, last.row, last.col)?.length).toBe(6);
	});
});

describe('drawing', () => {
	test('a full board with no line is a draw', () => {
		// Columns filled in pairs so no four line up: a known drawn layout.
		const order = [0, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 2, 3, 2, 3, 2, 3, 3, 2, 3, 2, 3, 2, 4, 5, 4, 5, 4, 5, 5, 4, 5, 4, 5, 4, 6, 6, 6, 6, 6, 6];
		let board: Cell[] = emptyBoard();
		let player: Player = 1;
		let outcome = outcomeAfter(board, 0, 0);
		for (const col of order) {
			const placed = drop(board, col, player)!;
			board = placed.board;
			outcome = outcomeAfter(board, placed.row, placed.col);
			if (outcome.kind === 'win') break;
			player = player === 1 ? 2 : 1;
		}
		expect(isFull(board)).toBe(true);
		expect(outcome.kind).toBe('draw');
	});
});
