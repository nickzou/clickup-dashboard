// Shared by the server stats and the UI (labels, search-param validation), so
// it must stay free of server-only imports.
import { addDays, weekdayName, weekdayShort, weekStart } from "./dates";

// Headings in the range picker, in order.
export const RANGE_GROUPS = ["Day", "Week", "Longer"] as const;

export type RangeDef = {
	label: string;
	group: (typeof RANGE_GROUPS)[number];
	// "over {text}" in chart descriptions
	text: string;
	// "vs {prevText}" under the completion rate, given today's key and the
	// range's last day (see bounds)
	prevText: string | ((today: string, end: string) => string);
	// The Completions chart: by space (today), per day, or per week.
	bucket: "space" | "day" | "week";
	// First (and, for a range that ended before today, last) day of the range
	// and the comparison period, given today's key and `end`, the day the
	// range runs up to: today, or yesterday with today left out. Ranges end
	// on `end` unless they say otherwise.
	bounds: (
		today: string,
		end: string,
	) => {
		from: string;
		to?: string;
		prevFrom: string;
		prevTo: string;
	};
};

// The last `n` days up to `end`, compared with the `n` days before.
const lastDays = (n: number) => (_today: string, end: string) => {
	const from = addDays(end, -(n - 1));
	return { from, prevFrom: addDays(from, -n), prevTo: addDays(from, -1) };
};

export const RANGES = {
	// Partial periods are compared with the whole previous one. Today is
	// compared with the same weekday last week, since days of the week differ
	// more than consecutive days do.
	today: {
		label: "Today",
		group: "Day",
		text: "today",
		prevText: (today) => `last ${weekdayName(today)}`,
		bucket: "space",
		bounds: (today) => {
			const prev = addDays(today, -7);
			return { from: today, prevFrom: prev, prevTo: prev };
		},
	},
	// Sunday to now, compared with last Sunday through the same weekday: a
	// whole previous week would always look ahead. Whole days, not times of
	// day, since tasks are often ticked off later than they're done.
	week: {
		label: "This week",
		group: "Week",
		text: "this week",
		prevText: (_today, end) => {
			const day = weekdayShort(end);
			return day === "Sun" ? "last Sunday" : `last Sun–${day}`;
		},
		bucket: "day",
		bounds: (today, end) => {
			const from = weekStart(today);
			return {
				from,
				prevFrom: addDays(from, -7),
				prevTo: addDays(end, -7),
			};
		},
	},
	// The whole previous week, Sunday to Saturday, compared with the whole
	// week before it.
	lastWeek: {
		label: "Last week",
		group: "Week",
		text: "last week",
		prevText: "the week before",
		bucket: "day",
		bounds: (today) => {
			const from = addDays(weekStart(today), -7);
			return {
				from,
				to: addDays(from, 6),
				prevFrom: addDays(from, -7),
				prevTo: addDays(from, -1),
			};
		},
	},
	"7d": {
		label: "7 days",
		group: "Week",
		text: "the last 7 days",
		prevText: "previous 7 days",
		bucket: "day",
		bounds: lastDays(7),
	},
	// This week and the three whole weeks before it, one bar per week, for
	// week over week. Compared with the four weeks before, cut at the same
	// weekday as This week is (too long to spell out under the tile).
	"4w": {
		label: "4 weeks",
		group: "Week",
		text: "the last 4 weeks",
		prevText: "previous 4 weeks",
		bucket: "week",
		bounds: (today, end) => {
			const from = addDays(weekStart(today), -21);
			return {
				from,
				prevFrom: addDays(from, -28),
				prevTo: addDays(end, -28),
			};
		},
	},
	"30d": {
		label: "30 days",
		group: "Longer",
		text: "the last 30 days",
		prevText: "previous 30 days",
		bucket: "day",
		bounds: lastDays(30),
	},
	"90d": {
		label: "90 days",
		group: "Longer",
		text: "the last 90 days",
		prevText: "previous 90 days",
		bucket: "day",
		bounds: lastDays(90),
	},
	"12m": {
		label: "12 months",
		group: "Longer",
		text: "the last 12 months",
		prevText: "previous 12 months",
		bucket: "week",
		bounds: lastDays(365),
	},
} satisfies Record<string, RangeDef>;

export type RangeKey = keyof typeof RANGES;

export function comparisonLabel(
	range: RangeKey,
	today: string,
	end: string,
): string {
	const { prevText } = RANGES[range] as RangeDef;
	return typeof prevText === "function" ? prevText(today, end) : prevText;
}

// Whether a range runs through today, so leaving today out changes it. Not
// Today itself, which is nothing but today, nor Last week, which ended.
export const canExcludeToday = (range: RangeKey) =>
	range !== "today" && range !== "lastWeek";
export const RANGE_KEYS = Object.keys(RANGES) as [RangeKey, ...RangeKey[]];
