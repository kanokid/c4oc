/* The inks everything is printed in. Each ink is an eight-step ramp, from a
   warm plum (never black) up through the ink itself a little past the
   middle, and on toward cream: the board, the pieces, the page and the UI
   all pick their colours from these steps, so they read as one material.
   The method is hackclub/phantom's (src/lib/dither/paper.ts), softened. */

export type Rgb = [number, number, number];

const hex01 = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb;

const DARK = hex01('#3a3142');
const LIGHT = hex01('#f6efe3');

/** An eight-step ramp through `hex`, as RGB 0–1. */
export function ramp(hex: string): Rgb[] {
	const c = hex01(hex);
	return Array.from({ length: 8 }, (_, i) => {
		const t = i / 7;
		return [0, 1, 2].map((j) =>
			t < 0.6
				? DARK[j] + (c[j] - DARK[j]) * (t / 0.6)
				: c[j] + (LIGHT[j] - c[j]) * ((t - 0.6) / 0.4) * 0.7
		) as Rgb;
	});
}

export const INK = {
	blue: '#2f6fd8',
	red: '#e2493f',
	yellow: '#f2c33a'
} as const;

export type ThemeName = 'night' | 'paper';

export type Theme = {
	name: ThemeName;
	/** The page's own ink, for the ground and the UI's greys. */
	pageInk: string;
	/** How light the page is at the top, and how much that changes to the bottom. */
	pageLight: number;
	pageFall: number;
	/** What a cast shadow multiplies the light by. */
	shadow: number;
	/** How strongly edges are picked out, 0–1. */
	edge: number;
	/** Whether the win's shockwave lightens (+1) or darkens (−1) the page. */
	waveSign: number;
};

export const THEMES: Record<ThemeName, Theme> = {
	night: { name: 'night', pageInk: '#6f6872', pageLight: 0.2, pageFall: 0.06, shadow: 0.7, edge: 0.85, waveSign: 1 },
	paper: { name: 'paper', pageInk: '#b9a9b4', pageLight: 0.96, pageFall: 0, shadow: 0.8, edge: 0.8, waveSign: -0.5 }
};

/** The four ramps the shader prints with, in its order: page, blue, red, yellow. */
export function shaderRamps(theme: Theme): Rgb[] {
	return [theme.pageInk, INK.blue, INK.red, INK.yellow].flatMap(ramp);
}

const css = ([r, g, b]: Rgb) =>
	`#${[r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;

/** Every step of every ramp as a CSS custom property (--page-0 … --yellow-7),
 *  plus the page's own colour, so the UI is printed in the same inks. */
export function cssVariables(theme: Theme): Record<string, string> {
	const vars: Record<string, string> = {};
	const inks = { page: theme.pageInk, blue: INK.blue, red: INK.red, yellow: INK.yellow };
	for (const [name, hex] of Object.entries(inks)) {
		ramp(hex).forEach((c, i) => (vars[`--${name}-${i}`] = css(c)));
	}
	const page = ramp(theme.pageInk);
	const level = theme.pageLight * 7;
	const lo = Math.min(7, Math.floor(level));
	const hi = Math.min(7, lo + 1);
	const t = level - lo;
	vars['--ground'] = css(page[lo].map((v, j) => v + (page[hi][j] - v) * t) as Rgb);
	return vars;
}
