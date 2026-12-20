// Formatting for "YYYY-MM-DD" day keys. Parsed as UTC so the label is the
// calendar day the server bucketed, whatever the browser's time zone.

function parse(key: string) {
	return new Date(`${key}T00:00:00Z`);
}

const short = new Intl.DateTimeFormat("en", {
	month: "short",
	day: "numeric",
	timeZone: "UTC",
});
const long = new Intl.DateTimeFormat("en", {
	weekday: "short",
	month: "short",
	day: "numeric",
	year: "numeric",
	timeZone: "UTC",
});
const month = new Intl.DateTimeFormat("en", {
	month: "short",
	timeZone: "UTC",
});

export const formatShortDay = (key: string) => short.format(parse(key));

export const formatLongDay = (key: string) => long.format(parse(key));
export const formatMonth = (key: string) => month.format(parse(key));

// Whole days from one day key to another; negative when `to` is earlier.
export const daysBetween = (from: string, to: string) =>
	Math.round((parse(to).getTime() - parse(from).getTime()) / 86_400_000);

export const plural = (n: number, word: string) =>
	`${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

// The day key `n` days after `key` (before, when negative).
export const shiftDay = (key: string, n: number) =>
	new Date(parse(key).getTime() + n * 86_400_000).toISOString().slice(0, 10);

const weekday = new Intl.DateTimeFormat("en", {
	weekday: "short",
	timeZone: "UTC",
});
export const formatWeekday = (key: string) => weekday.format(parse(key));

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

// "5 minutes ago", "2 hours ago", "yesterday", from an epoch-ms time.
export function ago(ms: number) {
	const minutes = Math.round((ms - Date.now()) / 60_000);
	if (minutes > -1) return "just now";
	if (minutes > -60) return relative.format(minutes, "minute");
	const hours = Math.round(minutes / 60);
	if (hours > -24) return relative.format(hours, "hour");
	return relative.format(Math.round(hours / 24), "day");
}
