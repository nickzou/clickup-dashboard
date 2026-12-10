// A day's plan is what was due that day as the day began: tasks that
// existed at midnight with a due date on the day, not yet marked done. Work
// added or moved into the day after midnight isn't on it.
//
// ClickUp keeps no due-date history, so a task's due date at a moment comes
// from the changes the sync recorded (from its first run): the last change
// seen by then, or, before any, the first change's old value, or, with no
// changes, the due date it has now. A change counts from when the sync saw
// it, so one made just before midnight can land just after.

export type DueChange = {
	oldDue: number | null;
	newDue: number | null;
	seenAt: number;
};

// The days a task was on the plan for. `changes` in the order they were seen.
export function plannedDays(
	task: { created: number; due: number | null; markedAt: number | null },
	changes: DueChange[],
	dayOf: (ms: number) => string,
	startOf: (day: string) => number,
): string[] {
	// The due date over time: [from, to) spans, each with one value.
	const spans: { from: number; to: number; due: number | null }[] = [];
	let from = Number.NEGATIVE_INFINITY;
	let due = changes.length ? changes[0].oldDue : task.due;
	for (const c of changes) {
		spans.push({ from, to: c.seenAt, due });
		from = c.seenAt;
		due = c.newDue;
	}
	spans.push({ from, to: Number.POSITIVE_INFINITY, due });

	const days = new Set<string>();
	for (const s of spans) {
		if (s.due === null) continue;
		const day = dayOf(s.due);
		const start = startOf(day);
		if (start < s.from || start >= s.to) continue;
		if (task.created >= start) continue;
		if (task.markedAt !== null && task.markedAt < start) continue;
		days.add(day);
	}
	return [...days];
}

// A task underway on a day: started by then (its start date that day or
// earlier) and due later, existing as the day began. Finishing one early is
// planned work, not a bonus: it joins the plan of the day it's done. Start
// dates have no history; the current one stands in.
export function underwayOn(
	task: { created: number; start: number | null; due: number | null },
	day: string,
	dayOf: (ms: number) => string,
	startOf: (day: string) => number,
): boolean {
	return (
		task.start !== null &&
		task.due !== null &&
		dayOf(task.start) <= day &&
		dayOf(task.due) > day &&
		task.created < startOf(day)
	);
}
