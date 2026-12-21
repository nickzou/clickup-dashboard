import "@tanstack/react-start/server-only";
import {
	and,
	asc,
	desc,
	eq,
	gte,
	inArray,
	isNotNull,
	isNull,
	lte,
	notInArray,
	sql,
} from "drizzle-orm";
import type { Db } from "../db/client";
import type { CustomFieldValue, FieldOption } from "../db/schema";
import {
	customFields,
	folders,
	lists,
	spaces,
	taskDueChanges,
	taskStatusChanges,
	tasks,
	taskTypes,
} from "../db/schema";
import { inboxSpaceIds } from "../inbox";
import {
	addDays,
	dayKey,
	dayRange,
	timeOfDay,
	timeRange,
	weekStart,
	zonedMs,
} from "./dates";
import { isWaiting, outcomeOf, POINTS } from "./outcomes";
import { planOf } from "./plan";
import { underwayOn } from "./plan-days";
import {
	canExcludeToday,
	RANGES,
	type RangeDef,
	type RangeKey,
} from "./ranges";

const DONE_TYPES = ["done", "closed"];
const HEATMAP_WEEKS = 53;
const DAY_MS = 24 * 60 * 60 * 1000;

// Completed and partial count tasks on their day's plan; bonus, the ones
// finished (fully or in part) that weren't.
type OutcomeCounts = {
	completed: number;
	partial: number;
	bonus: number;
	putOff: number;
	notDone: number;
};
const emptyOutcomeCounts = (): OutcomeCounts => ({
	completed: 0,
	partial: 0,
	bonus: 0,
	putOff: 0,
	notDone: 0,
});
// A task behind one of a Completions bar's counts, for its tooltip and
// breakdown (which loads the full rows by id).
type BarTask = {
	id: string;
	name: string;
	outcome: keyof OutcomeCounts | "open";
};
// Likewise behind one of Today's progress bars, by its part of the bar.
type DueTask = {
	id: string;
	name: string;
	part: "done" | "putOff" | "notDone" | "open" | "waiting";
};
// And behind a By space bar: every task in its completion rate's base,
// the ones that scored its points and the ones that didn't.
type RangeTask = {
	id: string;
	name: string;
	outcome: "completed" | "partial" | "notDone" | "putOff" | "open";
	// Done but not on the day's plan: points without a place in the base.
	bonus?: boolean;
};

// Tasks due today by state, including ones put off to a later day. Excluded
// outcomes and tasks waiting on someone else aren't counted at all.
// Waiting tasks are noted beside the count, never part of it.
type Due = {
	done: number;
	notDone: number;
	putOff: number;
	open: number;
	total: number;
	// Of the total, those on the day's plan: due today as the day began.
	// The rest were added or moved in since.
	planned: number;
	waiting: number;
};
const DUE_KEYS = [
	"done",
	"notDone",
	"putOff",
	"open",
	"total",
	"planned",
	"waiting",
] as const;
const emptyDue = (): Due => ({
	done: 0,
	notDone: 0,
	putOff: 0,
	open: 0,
	total: 0,
	planned: 0,
	waiting: 0,
});

// When a task was marked complete: when it entered a done status, else when
// it closed.
const markedDoneAt = sql<number>`coalesce(${tasks.dateDone}, ${tasks.dateClosed})`;

// The day a task counts as completed. Tasks are rescheduled to the day the
// work happened before being ticked off, sometimes days later, so a due date
// earlier than the day it was marked done wins. A later due date doesn't:
// work finished early can't count on a day that hasn't happened.
function completionDay(markedAt: number, due: number | null, tz: string) {
	const markedKey = dayKey(markedAt, tz);
	if (due === null) return markedKey;
	const dueKey = dayKey(due, tz);
	return dueKey < markedKey ? dueKey : markedKey;
}

export function getOverviewStats(
	db: Db,
	opts: {
		range: RangeKey;
		spaceId?: string;
		excludeToday?: boolean;
		timeZone: string;
	},
) {
	const { range, spaceId, timeZone: tz } = opts;
	const now = Date.now();
	const today = dayKey(now, tz);
	const def: RangeDef = RANGES[range];
	// With today left out the range runs to yesterday, unless that would
	// leave it empty (This week on a Sunday).
	const yesterday = addDays(today, -1);
	const shortened = def.bounds(today, yesterday);
	const excludeToday =
		!!opts.excludeToday &&
		canExcludeToday(range) &&
		shortened.from <= yesterday;
	const end = excludeToday ? yesterday : today;
	const bounds = excludeToday ? shortened : def.bounds(today, today);
	const { from, prevFrom, prevTo } = bounds;
	// The range's last day: `end`, unless it ended earlier (Last week).
	const to = bounds.to ?? end;
	const { bucket } = def;

	// Unprocessed captures in the Inbox space count toward nothing.
	const inbox = inboxSpaceIds(db);
	const scope = and(
		eq(tasks.isMine, true),
		isNull(tasks.deletedAt),
		spaceId ? eq(tasks.spaceId, spaceId) : undefined,
		inbox.length ? notInArray(tasks.spaceId, inbox) : undefined,
	);

	// What each day was measured against: the tasks due that day as it
	// began. Only these are in the completion rate's base; anything else
	// finished scores its points as a bonus.
	const plan = planOf(
		db,
		db
			.select({
				id: tasks.id,
				created: tasks.dateCreated,
				due: tasks.dueDate,
				markedAt: markedDoneAt,
			})
			.from(tasks)
			.where(scope)
			.all(),
		tz,
	);
	const planned = (id: string, day: string) => plan.has(`${id}:${day}`);
	// The Work space, by name: what comes up there is the job, not extra.
	const workSpaces = new Set(
		db
			.select({ id: spaces.id })
			.from(spaces)
			.where(eq(sql`lower(${spaces.name})`, "work"))
			.all()
			.map((s) => s.id),
	);
	// The base per day, for the Completions bars' rates.
	const basePerDay = new Map<string, number>();
	const countBase = (day: string) =>
		basePerDay.set(day, (basePerDay.get(day) ?? 0) + 1);

	// Every completion, bucketed by local day. A few thousand rows: cheaper to
	// bucket here than to teach SQLite about time zones.
	const completions = db
		.select({
			id: tasks.id,
			name: tasks.name,
			markedAt: markedDoneAt,
			due: tasks.dueDate,
			start: tasks.startDate,
			created: tasks.dateCreated,
			spaceId: tasks.spaceId,
			listId: tasks.listId,
			status: tasks.status,
			statusType: tasks.statusType,
		})
		.from(tasks)
		.where(and(scope, isNotNull(markedDoneAt)))
		.all();
	// Points per day: 1 per completed task, ½ per partial (see outcomes.ts).
	const perDay = new Map<string, number>();
	const perSpaceInRange = new Map<string, number>();
	const perListInRange = new Map<string, { spaceId: string; points: number }>();
	// Each list's and space's completion rate base, as the tile's: finished
	// or put off in range, plus open tasks due in it. And the tasks
	// themselves per list, for By space's breakdown.
	const baseByList = new Map<
		string,
		{ spaceId: string; n: number; tasks: RangeTask[] }
	>();
	const baseBySpace = new Map<string, number>();
	const addBase = (spaceId: string, listId: string, task: RangeTask) => {
		const list = baseByList.get(listId);
		if (list) {
			list.n++;
			list.tasks.push(task);
		} else baseByList.set(listId, { spaceId, n: 1, tasks: [task] });
		baseBySpace.set(spaceId, (baseBySpace.get(spaceId) ?? 0) + 1);
	};
	// A bonus task: listed with the rest, outside the base.
	const addBonus = (spaceId: string, listId: string, task: RangeTask) => {
		const list = baseByList.get(listId);
		if (list) list.tasks.push(task);
		else baseByList.set(listId, { spaceId, n: 0, tasks: [task] });
	};
	let completedPrev = 0;
	// Completed + partial + not done + put off in range, of the tasks on
	// their day's plan: the completion rate's base, with planned tasks still
	// open (below). Likewise for the comparison period.
	let resolvedInRange = 0;
	let resolvedPrev = 0;
	// Finished tasks in range by outcome (task counts, not points). Done
	// off the plan counts as bonus instead of completed or partial.
	const outcomes = {
		completed: 0,
		partial: 0,
		bonus: 0,
		putOff: 0,
		notDone: 0,
		excluded: 0,
	};
	// And the tasks behind each count, for the Outcomes card's breakdown. A
	// task put off twice in the range is listed twice, like it's counted.
	const outcomeTasks: Record<
		keyof typeof outcomes,
		{ id: string; name: string }[]
	> = {
		completed: [],
		partial: [],
		bonus: [],
		putOff: [],
		notDone: [],
		excluded: [],
	};
	// Finished tasks per day by outcome, for the stacked Completions chart.
	const perDayOutcome = new Map<string, OutcomeCounts>();
	// And the tasks themselves, for the chart's tooltip.
	const perDayTasks = new Map<string, BarTask[]>();
	const addTask = (day: string, task: BarTask) => {
		const list = perDayTasks.get(day);
		if (list) list.push(task);
		else perDayTasks.set(day, [task]);
	};
	for (const c of completions) {
		const outcome = outcomeOf(c.status, c.statusType);
		if (!outcome) continue;
		const key = completionDay(c.markedAt, c.due, tz);
		const inRange = key >= from && key <= to;
		if (outcome === "excluded") {
			if (inRange) {
				outcomes.excluded++;
				outcomeTasks.excluded.push({ id: c.id, name: c.name });
			}
			continue;
		}
		// On the plan: due that day as it began, or underway (started, due
		// later) and finished early, or work from the Work space, where
		// things come up in the day as part of the job. Anything else is a
		// bonus.
		const onPlan =
			planned(c.id, key) ||
			workSpaces.has(c.spaceId) ||
			underwayOn(
				c,
				key,
				(ms) => dayKey(ms, tz),
				(day) => zonedMs(day, "00:00", tz),
			);
		if (!inRange && onPlan && key >= prevFrom && key <= prevTo) resolvedPrev++;
		const points = POINTS[outcome];
		const bonus = !onPlan && points > 0;
		const shown = bonus ? "bonus" : outcome;
		if (inRange) {
			outcomes[shown]++;
			outcomeTasks[shown].push({ id: c.id, name: c.name });
			const task = { id: c.id, name: c.name, outcome };
			if (onPlan) {
				resolvedInRange++;
				countBase(key);
				addBase(c.spaceId, c.listId, task);
			} else if (points > 0) {
				addBonus(c.spaceId, c.listId, { ...task, bonus: true });
			}
			const day = perDayOutcome.get(key) ?? emptyOutcomeCounts();
			day[shown]++;
			perDayOutcome.set(key, day);
			addTask(key, { id: c.id, name: c.name, outcome: shown });
		}
		if (points === 0) continue;

		perDay.set(key, (perDay.get(key) ?? 0) + points);
		if (inRange) {
			perSpaceInRange.set(
				c.spaceId,
				(perSpaceInRange.get(c.spaceId) ?? 0) + points,
			);
			const list = perListInRange.get(c.listId);
			if (list) list.points += points;
			else perListInRange.set(c.listId, { spaceId: c.spaceId, points });
		} else if (key >= prevFrom && key <= prevTo) {
			completedPrev += points;
		}
	}

	// Put off: scores nothing and lowers the rate, like not done, on the day
	// the task was due, when it was on that day's plan.
	const putOffs = putOffEvents(db, scope, tz);
	for (const p of putOffs) {
		const onPlan = planned(p.id, p.day);
		if (onPlan && p.day >= prevFrom && p.day <= prevTo) resolvedPrev++;
		if (p.day < from || p.day > to) continue;
		outcomes.putOff++;
		outcomeTasks.putOff.push({ id: p.id, name: p.name });
		if (onPlan) {
			resolvedInRange++;
			countBase(p.day);
			addBase(p.spaceId, p.listId, {
				id: p.id,
				name: p.name,
				outcome: "putOff",
			});
		}
		const day = perDayOutcome.get(p.day) ?? emptyOutcomeCounts();
		day.putOff++;
		perDayOutcome.set(p.day, day);
		addTask(p.day, { id: p.id, name: p.name, outcome: "putOff" });
	}

	const rangeDays = dayRange(from, to);
	const completed = rangeDays.reduce((n, k) => n + (perDay.get(k) ?? 0), 0);

	// Finished tasks by outcome, per day or per week as the range says. Today has
	// no series: its chart is the by-space breakdown.
	// `open`: tasks due in the bucket still open, filled in below with the
	// open tasks, so each bar's rate matches the tile's.
	// `tasks`: the tasks behind the counts, open ones included.
	// `points` and `base`: the bar's rate, as the tile's, filled in once
	// the open tasks are in.
	const series: ({
		date: string;
		open: number;
		points: number;
		base: number;
		tasks: BarTask[];
	} & OutcomeCounts)[] = [];
	if (bucket === "day" || bucket === "week") {
		const buckets = new Map<string, OutcomeCounts & { tasks: BarTask[] }>();
		for (const k of rangeDays) {
			const b = bucket === "week" ? weekStart(k) : k;
			const acc = buckets.get(b) ?? { ...emptyOutcomeCounts(), tasks: [] };
			const day = perDayOutcome.get(k);
			if (day) {
				acc.completed += day.completed;
				acc.partial += day.partial;
				acc.bonus += day.bonus;
				acc.putOff += day.putOff;
				acc.notDone += day.notDone;
			}
			acc.tasks.push(...(perDayTasks.get(k) ?? []));
			buckets.set(b, acc);
		}
		for (const [date, point] of buckets) {
			series.push({ date, ...point, open: 0, points: 0, base: 0 });
		}
	}

	// Heatmap: whole weeks (Sun-Sat) ending with the current one.
	const heatStart = addDays(weekStart(today), -(HEATMAP_WEEKS - 1) * 7);
	const heatmap = dayRange(heatStart, today).map((date) => ({
		date,
		count: perDay.get(date) ?? 0,
	}));

	const open = db
		.select({
			id: tasks.id,
			name: tasks.name,
			url: tasks.url,
			status: tasks.status,
			statusColor: tasks.statusColor,
			spaceId: tasks.spaceId,
			listId: tasks.listId,
			due: tasks.dueDate,
			updated: tasks.dateUpdated,
		})
		.from(tasks)
		.where(and(scope, notInArray(tasks.statusType, DONE_TYPES)))
		.all();
	// The rate also counts open tasks due in the period, so it reads as how
	// much of the plan got done, and a task left open past its due day weighs
	// on it until it's resolved. Waiting tasks don't: the next step isn't mine.
	let openInRange = 0;
	let openPrev = 0;
	const seriesByDate = new Map(series.map((p) => [p.date, p]));
	for (const t of open) {
		if (t.due === null || isWaiting(t.status)) continue;
		if (outcomeOf(t.status, "open")) continue;
		const day = dayKey(t.due, tz);
		// Only tasks on their day's plan: one added or moved in since
		// isn't owed yet.
		if (!planned(t.id, day)) continue;
		if (day >= from && day <= to) {
			openInRange++;
			countBase(day);
			addBase(t.spaceId, t.listId, { id: t.id, name: t.name, outcome: "open" });
			const point = seriesByDate.get(bucket === "week" ? weekStart(day) : day);
			if (point) {
				point.open++;
				point.tasks.push({ id: t.id, name: t.name, outcome: "open" });
			}
		} else if (day >= prevFrom && day <= prevTo) openPrev++;
	}
	for (const k of rangeDays) {
		const point = seriesByDate.get(bucket === "week" ? weekStart(k) : k);
		if (!point) continue;
		point.points += perDay.get(k) ?? 0;
		point.base += basePerDay.get(k) ?? 0;
	}
	const rateOf = (points: number, base: number) =>
		base > 0 ? points / base : null;
	const completionRate = rateOf(completed, resolvedInRange + openInRange);
	const completionRatePrev = rateOf(completedPrev, resolvedPrev + openPrev);

	const overdueList = overdueTasks(db, scope, tz, today, now);
	const overdue = overdueList.length;

	// Tasks due today and how many are done (completed or partial, early
	// counts). Excluded outcomes (skipped, no action needed) drop out.
	const dueTodayRows = db
		.select({
			id: tasks.id,
			name: tasks.name,
			due: tasks.dueDate,
			status: tasks.status,
			statusType: tasks.statusType,
			spaceId: tasks.spaceId,
			listId: tasks.listId,
		})
		.from(tasks)
		.where(
			and(
				scope,
				// Two days either side covers any time zone; filtered by day below.
				gte(tasks.dueDate, now - 2 * DAY_MS),
				lte(tasks.dueDate, now + 2 * DAY_MS),
			),
		)
		.all();
	const dueToday = emptyDue();
	const dueTodayByList = new Map<string, Due & { spaceId: string }>();
	// The tasks behind each list's counts.
	const dueTasksByList = new Map<string, DueTask[]>();
	const addDueTask = (listId: string, task: DueTask) => {
		const list = dueTasksByList.get(listId);
		if (list) list.push(task);
		else dueTasksByList.set(listId, [task]);
	};
	for (const t of dueTodayRows) {
		if (t.due === null || dayKey(t.due, tz) !== today) continue;
		const outcome = outcomeOf(t.status, t.statusType);
		if (outcome === "excluded") continue;
		const list = dueTodayByList.get(t.listId) ?? {
			...emptyDue(),
			spaceId: t.spaceId,
		};
		dueTodayByList.set(t.listId, list);
		if (isWaiting(t.status)) {
			dueToday.waiting++;
			list.waiting++;
			addDueTask(t.listId, { id: t.id, name: t.name, part: "waiting" });
			continue;
		}
		const bucket =
			outcome === "completed" || outcome === "partial"
				? "done"
				: outcome === "notDone"
					? "notDone"
					: "open";
		const onPlan = planned(t.id, today);
		for (const d of [dueToday, list]) {
			d[bucket]++;
			d.total++;
			if (onPlan) d.planned++;
		}
		addDueTask(t.listId, { id: t.id, name: t.name, part: bucket });
	}
	// Put off today: no longer due today, but still part of today's plan.
	for (const p of putOffs) {
		if (p.day !== today) continue;
		const list = dueTodayByList.get(p.listId) ?? {
			...emptyDue(),
			spaceId: p.spaceId,
		};
		const onPlan = planned(p.id, today);
		for (const d of [dueToday, list]) {
			d.putOff++;
			d.total++;
			if (onPlan) d.planned++;
		}
		dueTodayByList.set(p.listId, list);
		addDueTask(p.listId, { id: p.id, name: p.name, part: "putOff" });
	}

	const spaceNames = new Map(
		db
			.select({ id: spaces.id, name: spaces.name })
			.from(spaces)
			.orderBy(asc(spaces.name))
			.all()
			.map((s) => [s.id, s.name]),
	);
	const listInfo = new Map(
		db
			.select({ id: lists.id, name: lists.name, folderId: lists.folderId })
			.from(lists)
			.all()
			.map((l) => [l.id, l]),
	);
	const listNames = new Map([...listInfo].map(([id, l]) => [id, l.name]));
	const folderNames = new Map(
		db
			.select({ id: folders.id, name: folders.name })
			.from(folders)
			.all()
			.map((f) => [f.id, f.name]),
	);
	// On Today, lists with tasks due today appear even before anything in
	// them is done, and every row carries its "done of due" count.
	const showDue = range === "today";
	const spaceIds = new Set(perSpaceInRange.keys());
	const listIds = new Set(perListInRange.keys());
	// Likewise, off Today, lists with tasks due in range but nothing scored:
	// their 0% belongs in the rates.
	for (const [listId, l] of showDue ? dueTodayByList : baseByList) {
		spaceIds.add(l.spaceId);
		listIds.add(listId);
	}
	const listSpace = (listId: string) =>
		perListInRange.get(listId)?.spaceId ??
		(showDue ? dueTodayByList : baseByList).get(listId)?.spaceId;
	const dueOf = (d?: Due): Due | undefined => {
		if (!showDue) return undefined;
		const { done, notDone, putOff, open, total, planned, waiting } =
			d ?? emptyDue();
		return { done, notDone, putOff, open, total, planned, waiting };
	};

	type Row = {
		id: string;
		name: string;
		count: number;
		due: Due | undefined;
		tasks: DueTask[];
		// Lists only, off Today: the tasks behind the rate, done or not. Folders and
		// spaces add up their lists' in the browser, sending each task once.
		inRange?: RangeTask[];
		// Off Today: the completion rate's base, so count / base is the rate.
		base?: number;
	};
	const byCount = (a: Row, b: Row) =>
		b.count - a.count || a.name.localeCompare(b.name);
	// A row summing others: a folder's lists, a space's lists and folders.
	const sumOf = (id: string, name: string, rows: Row[]): Row => {
		const due = emptyDue();
		for (const r of rows) {
			for (const k of DUE_KEYS) due[k] += r.due?.[k] ?? 0;
		}
		return {
			id,
			name,
			count: rows.reduce((n, r) => n + r.count, 0),
			due: dueOf(due),
			tasks: rows.flatMap((r) => r.tasks),
			base: showDue ? undefined : rows.reduce((n, r) => n + (r.base ?? 0), 0),
		};
	};

	// Each space's lists, those in a folder under a row of their own that
	// sums them.
	const bySpace = [...spaceIds]
		.map((id) => {
			const spaceLists = [...listIds]
				.filter((listId) => listSpace(listId) === id)
				.map((listId) => ({
					id: listId,
					name: listInfo.get(listId)?.name ?? "Unknown list",
					folderId: listInfo.get(listId)?.folderId ?? null,
					count: perListInRange.get(listId)?.points ?? 0,
					due: dueOf(dueTodayByList.get(listId)),
					tasks: showDue ? (dueTasksByList.get(listId) ?? []) : [],
					inRange: showDue ? undefined : (baseByList.get(listId)?.tasks ?? []),
					base: showDue ? undefined : (baseByList.get(listId)?.n ?? 0),
				}));
			const inFolder = new Map<string, Row[]>();
			const children: (Row & { lists?: Row[] })[] = [];
			for (const { folderId, ...l } of spaceLists) {
				if (!folderId) children.push(l);
				else inFolder.set(folderId, [...(inFolder.get(folderId) ?? []), l]);
			}
			for (const [folderId, folderLists] of inFolder) {
				children.push({
					...sumOf(
						folderId,
						folderNames.get(folderId) ?? "Unknown folder",
						folderLists,
					),
					lists: folderLists.sort(byCount),
				});
			}
			return {
				...sumOf(id, spaceNames.get(id) ?? "Unknown", children),
				// Completed points straight from the tasks: lists the
				// dashboard doesn't know yet still count toward the space.
				count: perSpaceInRange.get(id) ?? 0,
				base: showDue ? undefined : (baseBySpace.get(id) ?? 0),
				children: children.sort(byCount),
			};
		})
		.sort(byCount);

	return {
		today,
		from,
		to,
		excludeToday,
		bucket,
		kpis: {
			completed,
			completedPrev,
			completionRate,
			completionRatePrev,
			open: open.length,
			overdue,
			dueToday,
		},
		series,
		outcomes,
		outcomeTasks,
		heatmap,
		bySpace,
		overdueTasks: overdueList,
		waiting: waitingTasks(db, open, listNames, tz),
		upcoming: upcomingToday(db, scope, tz, today, now),
		spaces: [...spaceNames]
			.filter(([id]) => !inbox.includes(id))
			.map(([id, name]) => ({ id, name })),
	};
}

export type OverviewStats = ReturnType<typeof getOverviewStats>;

const TIME_OF_DAY = "time of day";

// Today's open tasks, in the order they'll happen: by the Time of Day field,
// then start time, then due time. Waiting tasks have their own card.
function upcomingToday(
	db: Db,
	scope: ReturnType<typeof and>,
	tz: string,
	today: string,
	now: number,
) {
	const rows = db
		.select({
			...rowColumns,
			due: tasks.dueDate,
			start: tasks.startDate,
			customFields: tasks.customFields,
		})
		.from(tasks)
		.leftJoin(lists, eq(lists.id, tasks.listId))
		.leftJoin(spaces, eq(spaces.id, tasks.spaceId))
		.where(
			and(
				scope,
				notInArray(tasks.statusType, DONE_TYPES),
				gte(tasks.dueDate, now - 2 * DAY_MS),
				lte(tasks.dueDate, now + 2 * DAY_MS),
			),
		)
		.all()
		.filter(
			(t) =>
				t.due !== null &&
				dayKey(t.due, tz) === today &&
				!isWaiting(t.status) &&
				!outcomeOf(t.status, "open"),
		);

	const timeOfDayOf = timeOfDayResolver(db);
	const kindOf = taskKinds(db);

	return rows
		.map((t) => ({
			...rowOf(t, kindOf),
			timeOfDay: timeOfDayOf(t),
			// Dates without a time (4 AM) sort after timed ones.
			start: t.start !== null && timeOfDay(t.start, tz) ? t.start : null,
			due: t.due !== null && timeOfDay(t.due, tz) ? t.due : null,
			time: timeLabel(t.start, t.due, tz),
		}))
		.sort(byTimeOfDay)
		.map(({ start, due, ...t }) => t);
}

// Time since local midnight, or null for a date without a time (4 AM),
// which sorts after timed ones.
function clockMs(ms: number | null, tz: string) {
	if (ms === null || !timeOfDay(ms, tz)) return null;
	return ms - zonedMs(dayKey(ms, tz), "00:00", tz);
}

// In the order tasks happen in a day: by the Time of Day field, then start
// time, then due time.
function byTimeOfDay(a: TimedRow, b: TimedRow) {
	return (
		last(a.timeOfDay?.order) - last(b.timeOfDay?.order) ||
		last(a.start) - last(b.start) ||
		last(a.due) - last(b.due) ||
		a.name.localeCompare(b.name)
	);
}
type TimedRow = {
	name: string;
	timeOfDay: { order: number } | null;
	start: number | null;
	due: number | null;
};

// A task's Time of Day option: its name and color, and its place in the
// field's order.
function timeOfDayResolver(db: Db) {
	// Options by id from the field definitions: an option's position (what a
	// task's value holds) shifts when one is added before it, without ClickUp
	// marking the tasks updated, so stored positions can be stale.
	const optionsById = new Map<string, FieldOption>();
	// Older rows without an id: by position, from the field definitions;
	// failing that, as stored with any task that has the option.
	const knownOptions = new Map<string, FieldOption>();
	for (const r of db.all<{ key: string; option: string }>(
		sql`select distinct json_extract(f.value, '$.id') || ':' || json_extract(f.value, '$.value') as key, json_extract(f.value, '$.option') as option from ${tasks}, json_each(${tasks.customFields}) f where lower(json_extract(f.value, '$.name')) = ${TIME_OF_DAY} and json_extract(f.value, '$.option') is not null`,
	)) {
		knownOptions.set(r.key, JSON.parse(r.option));
	}
	for (const f of db.select().from(customFields).all()) {
		for (const o of f.options) {
			knownOptions.set(`${f.id}:${o.order}`, o);
			if (o.id) optionsById.set(`${f.id}:${o.id}`, o);
		}
	}

	return (t: { customFields: CustomFieldValue[] }) => {
		const field = t.customFields.find(
			(f) => f.name.toLowerCase() === TIME_OF_DAY,
		);
		const stored = field?.option?.id
			? optionsById.get(`${field.id}:${field.option.id}`)
			: undefined;
		const option = field
			? (stored ??
				knownOptions.get(`${field.id}:${field.value}`) ??
				field.option)
			: undefined;
		const order =
			stored?.order ?? (typeof field?.value === "number" ? field.value : null);
		return order === null
			? null
			: {
					// ClickUp's id for the option, when known: marks it in the menu.
					id: stored?.id ?? option?.id ?? null,
					// Null until a sync has seen the option's name.
					name: option?.name ?? null,
					color: option?.color ?? null,
					order,
				};
	};
}

// The fields every task row needs (see TaskRow): what it is, its status, and
// its list for the status menu and category pill.
const rowColumns = {
	id: tasks.id,
	name: tasks.name,
	url: tasks.url,
	status: tasks.status,
	statusColor: tasks.statusColor,
	listId: tasks.listId,
	typeId: tasks.customItemId,
	teamId: tasks.teamId,
	listName: lists.name,
	spaceName: spaces.name,
	spaceColor: spaces.color,
};

// The kind of work: its list, in its space's color. Null until a sync has
// seen the list.
function categoryOf(t: {
	listName: string | null;
	spaceName: string | null;
	spaceColor: string | null;
}) {
	return t.listName
		? { list: t.listName, space: t.spaceName, color: t.spaceColor }
		: null;
}

// A task row (see TaskRow) from rowColumns.
function rowOf(
	t: {
		id: string;
		name: string;
		url: string;
		status: string;
		statusColor: string | null;
		listId: string;
		typeId: number | null;
		teamId: string | null;
		listName: string | null;
		spaceName: string | null;
		spaceColor: string | null;
	},
	kindOf: ReturnType<typeof taskKinds>,
) {
	return {
		id: t.id,
		name: t.name,
		url: t.url,
		status: t.status,
		statusColor: t.statusColor,
		listId: t.listId,
		category: categoryOf(t),
		kind: kindOf(t),
	};
}

// Task types that get their own icon, by name: the workspace's Meeting type,
// and ClickUp's built-in meeting note.
const KINDS: Record<string, TaskKind> = {
	meeting: "meeting",
	meeting_note: "meetingNote",
};
export type TaskKind = "meeting" | "meetingNote";

// A task's kind, if its type has an icon. Matched by the type's name, like
// Time of Day, within the task's workspace: type ids repeat across them.
function taskKinds(db: Db) {
	const kinds = new Map<string, TaskKind>();
	for (const t of db.select().from(taskTypes).all()) {
		const kind = KINDS[t.name.toLowerCase()];
		if (kind) kinds.set(`${t.teamId}:${t.id}`, kind);
	}
	return (t: { typeId: number | null; teamId: string | null }) =>
		t.typeId === null ? null : (kinds.get(`${t.teamId}:${t.typeId}`) ?? null);
}

// Full task rows (see TaskRow) for the given ids, with their Time of Day
// and times, in the order they happen in a day (as Upcoming): what the
// breakdown dialogs list. Unknown ids are left out.
export function taskRows(db: Db, ids: string[], tz: string) {
	if (!ids.length) return [];
	const kindOf = taskKinds(db);
	const timeOfDayOf = timeOfDayResolver(db);
	return db
		.select({
			...rowColumns,
			due: tasks.dueDate,
			start: tasks.startDate,
			customFields: tasks.customFields,
		})
		.from(tasks)
		.leftJoin(lists, eq(lists.id, tasks.listId))
		.leftJoin(spaces, eq(spaces.id, tasks.spaceId))
		.where(inArray(tasks.id, ids))
		.all()
		.map((t) => ({
			...rowOf(t, kindOf),
			timeOfDay: timeOfDayOf(t),
			// By clock time, whatever the day: the rows can span a week.
			start: clockMs(t.start, tz),
			due: clockMs(t.due, tz),
			time: timeLabel(t.start, t.due, tz),
		}))
		.sort(byTimeOfDay)
		.map(({ start, due, ...t }) => t);
}

// Open tasks in the Inbox space: captures waiting to be filed, newest first.
// Every one, whoever it's assigned to.
export function inboxTasks(db: Db, tz: string) {
	const inbox = inboxSpaceIds(db);
	if (!inbox.length) return [];
	const kindOf = taskKinds(db);
	return db
		.select({
			...rowColumns,
			created: tasks.dateCreated,
			due: tasks.dueDate,
		})
		.from(tasks)
		.leftJoin(lists, eq(lists.id, tasks.listId))
		.leftJoin(spaces, eq(spaces.id, tasks.spaceId))
		.where(
			and(
				inArray(tasks.spaceId, inbox),
				isNull(tasks.deletedAt),
				eq(tasks.archived, false),
				notInArray(tasks.statusType, DONE_TYPES),
			),
		)
		.orderBy(desc(tasks.dateCreated))
		.all()
		.map((t) => ({
			...rowOf(t, kindOf),
			created: dayKey(t.created, tz),
			due: t.due === null ? null : dayKey(t.due, tz),
		}));
}

// Open tasks due before today, the longest overdue first. Waiting on someone
// else isn't overdue work; the Waiting card tracks it.
function overdueTasks(
	db: Db,
	scope: ReturnType<typeof and>,
	tz: string,
	today: string,
	now: number,
) {
	const kindOf = taskKinds(db);
	return db
		.select({ ...rowColumns, due: tasks.dueDate })
		.from(tasks)
		.leftJoin(lists, eq(lists.id, tasks.listId))
		.leftJoin(spaces, eq(spaces.id, tasks.spaceId))
		.where(
			and(
				scope,
				notInArray(tasks.statusType, DONE_TYPES),
				// A day ahead covers any time zone; filtered by day below.
				lte(tasks.dueDate, now + DAY_MS),
			),
		)
		.all()
		.filter(
			(t): t is typeof t & { due: number } =>
				t.due !== null && dayKey(t.due, tz) < today && !isWaiting(t.status),
		)
		.sort((a, b) => a.due - b.due || a.name.localeCompare(b.name))
		.map((t) => ({
			id: t.id,
			name: t.name,
			url: t.url,
			status: t.status,
			statusColor: t.statusColor,
			listId: t.listId,
			category: categoryOf(t),
			kind: kindOf(t),
			due: dayKey(t.due, tz),
		}));
}

// Start to due when both have a time, else whichever has one.
function timeLabel(start: number | null, due: number | null, tz: string) {
	const startTime = start !== null ? timeOfDay(start, tz) : null;
	const dueTime = due !== null ? timeOfDay(due, tz) : null;
	if (startTime && dueTime && start !== null && due !== null && due > start) {
		return timeRange(start, due, tz);
	}
	return startTime ?? dueTime;
}

// Missing values sort last.
const last = (n: number | null | undefined) => n ?? Number.MAX_SAFE_INTEGER;

// Open tasks waiting on someone else, soonest check-in (due date) first.
// Waiting since the last recorded move into the current status; for tasks
// already waiting before status changes were recorded, since their last
// update, which is a lower bound.
function waitingTasks(
	db: Db,
	open: {
		id: string;
		name: string;
		url: string;
		status: string;
		statusColor: string | null;
		listId: string;
		due: number | null;
		updated: number;
	}[],
	listNames: Map<string, string>,
	tz: string,
) {
	const waiting = open.filter((t) => isWaiting(t.status));
	const entered = new Map<string, number>();
	if (waiting.length) {
		const changes = db
			.select({
				taskId: taskStatusChanges.taskId,
				newStatus: taskStatusChanges.newStatus,
				seenAt: taskStatusChanges.seenAt,
			})
			.from(taskStatusChanges)
			.where(
				inArray(
					taskStatusChanges.taskId,
					waiting.map((t) => t.id),
				),
			)
			.all();
		const current = new Map(waiting.map((t) => [t.id, t.status]));
		for (const c of changes) {
			if (c.newStatus !== current.get(c.taskId)) continue;
			entered.set(c.taskId, Math.max(entered.get(c.taskId) ?? 0, c.seenAt));
		}
	}
	return waiting
		.map((t) => ({
			id: t.id,
			name: t.name,
			url: t.url,
			status: t.status,
			statusColor: t.statusColor,
			list: listNames.get(t.listId) ?? "Unknown list",
			since: dayKey(entered.get(t.id) ?? t.updated, tz),
			sinceExact: entered.has(t.id),
			checkIn: t.due === null ? null : dayKey(t.due, tz),
		}))
		.sort(
			(a, b) =>
				(a.checkIn ?? "9999").localeCompare(b.checkIn ?? "9999") ||
				a.since.localeCompare(b.since),
		);
}

// Lists where moving a task's date is neither credit nor fault: holding off
// on a purchase is fine, and buying it later still scores.
const DEFERRABLE_LISTS = ["scheduled expenditures"];

// A task put off: moved from its due day to a later one, on or after that
// day, without being finished. One per task and due day, however many moves.
// Not counted:
// - moves made before the due day (planning ahead), or earlier or within a day
// - tasks created the day they were moved, like a "partially completed"
//   task's copy, which may start on the original's date
// - tasks moved back and finished on the original due day anyway
// - tasks waiting on someone else when moved (see isWaiting)
// - purchases (see DEFERRABLE_LISTS)
// Due-date changes are only known from when the sync started recording them.
function putOffEvents(db: Db, scope: ReturnType<typeof and>, tz: string) {
	const deferrable = new Set(
		db
			.select({ id: lists.id })
			.from(lists)
			.where(inArray(sql`lower(${lists.name})`, DEFERRABLE_LISTS))
			.all()
			.map((l) => l.id),
	);
	const rows = db
		.select({
			taskId: taskDueChanges.taskId,
			oldDue: taskDueChanges.oldDueDate,
			newDue: taskDueChanges.newDueDate,
			seenAt: taskDueChanges.seenAt,
			statusThen: taskDueChanges.status,
			created: tasks.dateCreated,
			markedAt: markedDoneAt,
			due: tasks.dueDate,
			status: tasks.status,
			statusType: tasks.statusType,
			name: tasks.name,
			spaceId: tasks.spaceId,
			listId: tasks.listId,
		})
		.from(taskDueChanges)
		.innerJoin(tasks, eq(tasks.id, taskDueChanges.taskId))
		.where(
			and(
				scope,
				isNotNull(taskDueChanges.oldDueDate),
				isNotNull(taskDueChanges.newDueDate),
			),
		)
		.all();

	const events = new Map<
		string,
		{ day: string; id: string; name: string; spaceId: string; listId: string }
	>();
	for (const r of rows) {
		if (r.oldDue === null || r.newDue === null) continue;
		const day = dayKey(r.oldDue, tz);
		const movedOn = dayKey(r.seenAt, tz);
		if (dayKey(r.newDue, tz) <= day || movedOn < day) continue;
		if (dayKey(r.created, tz) === movedOn) continue;
		if (isWaiting(r.statusThen ?? r.status)) continue;
		if (deferrable.has(r.listId)) continue;
		if (
			r.markedAt !== null &&
			outcomeOf(r.status, r.statusType) &&
			completionDay(r.markedAt, r.due, tz) === day
		) {
			continue;
		}
		events.set(`${r.taskId}:${day}`, {
			day,
			id: r.taskId,
			name: r.name,
			spaceId: r.spaceId,
			listId: r.listId,
		});
	}
	return [...events.values()];
}
