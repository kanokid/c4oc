import { cleanName } from '#lib/game/protocol.ts';

/* Who you are to the game server, kept on this device: a random player id
   (never shown to anyone else) and the name you last played under. A
   private window has its own storage, so it is a different player — which
   is how to play yourself when testing. */

const PID = 'c4oc:pid';
const NAME = 'c4oc:name';

export function playerId(): string {
	let pid = localStorage.getItem(PID);
	if (!pid || !/^[0-9a-f-]{36}$/i.test(pid)) {
		pid = crypto.randomUUID();
		localStorage.setItem(PID, pid);
	}
	return pid;
}

export function savedName(): string {
	return cleanName(localStorage.getItem(NAME) ?? '');
}

export function saveName(name: string) {
	const clean = cleanName(name);
	if (clean) localStorage.setItem(NAME, clean);
}
