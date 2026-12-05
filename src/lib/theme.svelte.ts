import { browser } from '$app/env';
import { THEMES, type Theme, type ThemeName } from '#lib/render/palette.ts';

/* Warm Night when the device prefers dark, Paper when it prefers light,
   unless the player has picked one, which this device remembers. */

const KEY = 'c4oc:theme';

function systemTheme(): ThemeName {
	return browser && matchMedia('(prefers-color-scheme: light)').matches ? 'paper' : 'night';
}

function savedTheme(): ThemeName | null {
	if (!browser) return null;
	const saved = localStorage.getItem(KEY);
	return saved === 'night' || saved === 'paper' ? saved : null;
}

class ThemeState {
	#chosen = $state<ThemeName | null>(savedTheme());
	#system = $state<ThemeName>(systemTheme());

	constructor() {
		if (browser) {
			matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
				this.#system = systemTheme();
			});
		}
	}

	get name(): ThemeName {
		return this.#chosen ?? this.#system;
	}

	get current(): Theme {
		return THEMES[this.name];
	}

	toggle() {
		this.#chosen = this.name === 'night' ? 'paper' : 'night';
		localStorage.setItem(KEY, this.#chosen);
	}
}

export const theme = new ThemeState();
