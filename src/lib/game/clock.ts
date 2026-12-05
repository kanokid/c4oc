/** A clock reading: m:ss, or seconds and tenths under ten seconds. */
export function formatClock(ms: number): string {
	const left = Math.max(0, ms);
	if (left < 10_000) return (Math.floor(left / 100) / 10).toFixed(1);
	const s = Math.ceil(left / 1000);
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
