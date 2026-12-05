import type { ClientMessage, ServerMessage, Snapshot } from '#lib/game/protocol.ts';

/* A live connection to one game. It keeps the latest Snapshot the server
   sent, reconnects by itself when the line drops (the server holds your
   seat for you), and knows how far the server's clock is from ours so
   countdowns read the same on both screens. */

export type LinkStatus = 'connecting' | 'open' | 'reconnecting' | 'not-found';

export class GameConnection {
	snapshot = $state<Snapshot | null>(null);
	status = $state<LinkStatus>('connecting');
	/** The last thing the server refused, for a moment. */
	notice = $state<string | null>(null);

	#ws: WebSocket | null = null;
	#offset = 0;
	#retry = 0;
	#retryTimer: ReturnType<typeof setTimeout> | undefined;
	#noticeTimer: ReturnType<typeof setTimeout> | undefined;
	#closed = false;

	constructor(
		readonly code: string,
		readonly pid: string
	) {
		this.#open();
	}

	/** The server's clock, now, as best we can tell. */
	serverNow(): number {
		return Date.now() + this.#offset;
	}

	send(message: ClientMessage) {
		if (this.#ws?.readyState === WebSocket.OPEN) this.#ws.send(JSON.stringify(message));
	}

	close() {
		this.#closed = true;
		clearTimeout(this.#retryTimer);
		clearTimeout(this.#noticeTimer);
		this.#ws?.close();
	}

	#open() {
		const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
		const url = `${scheme}://${location.host}/ws?code=${encodeURIComponent(this.code)}&pid=${encodeURIComponent(this.pid)}`;
		const ws = new WebSocket(url);
		this.#ws = ws;

		ws.onopen = () => {
			this.status = 'open';
			this.#retry = 0;
		};
		ws.onmessage = (event) => {
			let msg: ServerMessage;
			try {
				msg = JSON.parse(event.data);
			} catch {
				return;
			}
			if (msg.t === 'state') {
				this.#offset = msg.s.serverNow - Date.now();
				this.snapshot = msg.s;
			} else if (msg.code === 'not-found') {
				this.status = 'not-found';
			} else {
				this.notice = msg.message;
				clearTimeout(this.#noticeTimer);
				this.#noticeTimer = setTimeout(() => (this.notice = null), 3000);
			}
		};
		ws.onclose = () => {
			if (this.#closed || this.status === 'not-found') return;
			this.status = 'reconnecting';
			const delay = Math.min(5000, 400 * 2 ** this.#retry++);
			this.#retryTimer = setTimeout(() => this.#open(), delay);
		};
	}
}
