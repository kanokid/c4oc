import { browser } from '$app/env';

/* Player preferences this device remembers (beyond the theme).

   symbols: a shape on every piece, so red and yellow can be told apart
   without their colours: a cross on red, a triangle on yellow. */

const SYMBOLS_KEY = 'c4oc:symbols';

class Prefs {
	#symbols = $state(browser && localStorage.getItem(SYMBOLS_KEY) === '1');

	get symbols(): boolean {
		return this.#symbols;
	}

	toggleSymbols() {
		this.#symbols = !this.#symbols;
		localStorage.setItem(SYMBOLS_KEY, this.#symbols ? '1' : '0');
	}
}

export const prefs = new Prefs();
