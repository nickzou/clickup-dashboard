import "@tanstack/react-start/server-only";
import { asc } from "drizzle-orm";
import type { Db } from "../db/client";
import { taskDueChanges } from "../db/schema";
import { dayKey, zonedMs } from "./dates";
import { type DueChange, plannedDays } from "./plan-days";

// Every (task, day) on a day's plan, as "taskId:YYYY-MM-DD" (see
// plan-days.ts). The completion rate's base is the plan, so work added
// during a day earns its points without adding to what the day is
// measured against.
export function planOf(
	db: Db,
	rows: {
		id: string;
		created: number;
		due: number | null;
		markedAt: number | null;
	}[],
	tz: string,
): Set<string> {
	const changes = new Map<string, DueChange[]>();
	for (const c of db
		.select({
			taskId: taskDueChanges.taskId,
			oldDue: taskDueChanges.oldDueDate,
			newDue: taskDueChanges.newDueDate,
			seenAt: taskDueChanges.seenAt,
		})
		.from(taskDueChanges)
		.orderBy(asc(taskDueChanges.seenAt), asc(taskDueChanges.id))
		.all()) {
		const list = changes.get(c.taskId);
		if (list) list.push(c);
		else changes.set(c.taskId, [c]);
	}
	const plan = new Set<string>();
	const dayOf = (ms: number) => dayKey(ms, tz);
	const startOf = (day: string) => zonedMs(day, "00:00", tz);
	for (const t of rows) {
		for (const day of plannedDays(t, changes.get(t.id) ?? [], dayOf, startOf)) {
			plan.add(`${t.id}:${day}`);
		}
	}
	return plan;
}
