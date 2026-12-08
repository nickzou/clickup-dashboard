import "@tanstack/react-start/server-only";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import {
	folders,
	lists,
	spaces,
	tasks,
	timeEntries,
	workspaces,
} from "../db/schema";
import { inboxSpaceIds } from "../inbox";
import { addDays, dayKey, weekStart } from "./dates";
import { outcomeOf } from "./outcomes";

// A project is a folder: something being built, with a list or two of its
// work. Folders that aren't projects are listed here by id.
const NOT_PROJECTS = new Set([
	// Telna: a client, its own work in lists inside.
	"1600590000002022",
]);
// And spaces that are a project whole, folders and all, by name (any
// case): Just in Thyme has a workspace of its own, Quillion Systems.
const PROJECT_SPACES = ["just in thyme"];

// Weeks of history in each project's activity bars, this week included.
const WEEKS = 12;
// Days since the last activity that still count as active, then cooling.
const ACTIVE_DAYS = 7;
const COOLING_DAYS = 30;
// Cycle time looks at tasks finished this recently, if there are enough.
const CYCLE_DAYS = 90;
const CYCLE_MIN = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

export type Momentum = "active" | "cooling" | "dormant";

type Named = { id: string; name: string };

function median(values: number[]) {
	if (!values.length) return null;
	const s = [...values].sort((a, b) => a - b);
	const mid = Math.floor(s.length / 2);
	return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// Whole calendar days from one key to another.
function daysFrom(from: string, to: string) {
	return Math.round(
		(Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS,
	);
}

// Every project with what's gone into it: tasks done and time tracked
// this week, this month and in all, how recently it moved, and what's still
// open. Most recently active first.
export function projectStats(db: Db, tz: string) {
	const now = Date.now();
	const today = dayKey(now, tz);
	const weekFrom = weekStart(today);
	const monthFrom = `${today.slice(0, 8)}01`;
	const firstWeek = addDays(weekFrom, -7 * (WEEKS - 1));
	const inbox = inboxSpaceIds(db);

	// Spaces that are projects, labeled with their workspace.
	const spaceProjects = db
		.select({ id: spaces.id, name: spaces.name, where: workspaces.name })
		.from(spaces)
		.leftJoin(workspaces, eq(workspaces.id, spaces.teamId))
		.where(
			and(
				eq(spaces.archived, false),
				inArray(sql`lower(${spaces.name})`, PROJECT_SPACES),
			),
		)
		.all()
		.map((s) => ({ id: s.id, name: s.name, where: s.where ?? s.name }));
	const spaceIds = spaceProjects.map((s) => s.id);

	// Folders, labeled with their space. A folder inside a project space is
	// part of that project, not one of its own.
	const folderProjects = db
		.select({
			id: folders.id,
			name: folders.name,
			where: spaces.name,
			spaceArchived: spaces.archived,
			spaceId: spaces.id,
		})
		.from(folders)
		.innerJoin(spaces, eq(spaces.id, folders.spaceId))
		.where(eq(folders.archived, false))
		.all()
		.filter(
			(f) =>
				!NOT_PROJECTS.has(f.id) &&
				!f.spaceArchived &&
				!inbox.includes(f.spaceId) &&
				!spaceIds.includes(f.spaceId),
		)
		.map((f) => ({ id: f.id, name: f.name, where: f.where }));
	const folderIds = folderProjects.map((f) => f.id);

	const projects = [...folderProjects, ...spaceProjects];
	if (!projects.length)
		return { today, weekFrom, monthFrom, cycleDays: CYCLE_DAYS, projects: [] };
	// The project a list, task or time entry belongs to, if any.
	const projectOf = (r: { spaceId: string; folderId: string | null }) =>
		spaceIds.includes(r.spaceId)
			? r.spaceId
			: r.folderId && folderIds.includes(r.folderId)
				? r.folderId
				: null;
	const inProjects = (t: typeof lists | typeof tasks) =>
		or(inArray(t.folderId, folderIds), inArray(t.spaceId, spaceIds));

	const listRows = db
		.select({
			id: lists.id,
			name: lists.name,
			spaceId: lists.spaceId,
			folderId: lists.folderId,
		})
		.from(lists)
		.where(and(inProjects(lists), eq(lists.archived, false)))
		.all();

	const taskRows = db
		.select({
			id: tasks.id,
			name: tasks.name,
			spaceId: tasks.spaceId,
			folderId: tasks.folderId,
			listId: tasks.listId,
			status: tasks.status,
			statusType: tasks.statusType,
			statusColor: tasks.statusColor,
			archived: tasks.archived,
			created: tasks.dateCreated,
			updated: tasks.dateUpdated,
			done: tasks.dateDone,
			closed: tasks.dateClosed,
		})
		.from(tasks)
		.where(
			and(inProjects(tasks), eq(tasks.isMine, true), isNull(tasks.deletedAt)),
		)
		.all();

	const timeRows = db
		.select({
			spaceId: tasks.spaceId,
			folderId: tasks.folderId,
			listId: tasks.listId,
			start: timeEntries.start,
			duration: timeEntries.duration,
		})
		.from(timeEntries)
		.innerJoin(tasks, eq(tasks.id, timeEntries.taskId))
		.where(and(inProjects(tasks), isNull(tasks.deletedAt)))
		.all();

	const weekKeys = Array.from({ length: WEEKS }, (_, i) =>
		addDays(firstWeek, 7 * i),
	);

	const out = projects.map((p) => {
		const projectLists = listRows
			.filter((l) => projectOf(l) === p.id)
			.map((l) => ({ id: l.id, name: l.name, open: 0, done: 0, ms: 0 }));
		const listOf = new Map(projectLists.map((l) => [l.id, l]));
		// A task in a list the sync hasn't seen (or an archived one) still
		// counts toward the project, just under no list.
		const bump = (listId: string, key: "open" | "done" | "ms", n = 1) => {
			const l = listOf.get(listId);
			if (l) l[key] += n;
		};

		const weeks = weekKeys.map((week) => ({ week, done: 0, ms: 0 }));
		const weekOf = (day: string) => {
			if (day < firstWeek) return null;
			return weeks[Math.floor(daysFrom(firstWeek, day) / 7)] ?? null;
		};

		let last = 0;
		const doneTasks: (Named & { day: string })[] = [];
		const cycles: { days: number; at: number }[] = [];
		const openTasks: (Named & {
			status: string;
			color: string | null;
			age: number;
		})[] = [];

		for (const t of taskRows) {
			if (projectOf(t) !== p.id) continue;
			last = Math.max(last, t.created);
			const outcome = outcomeOf(t.status, t.statusType);
			if (outcome === null) {
				if (t.archived) continue;
				openTasks.push({
					id: t.id,
					name: t.name,
					status: t.status,
					color: t.statusColor,
					age: daysFrom(dayKey(t.created, tz), today),
				});
				bump(t.listId, "open");
				continue;
			}
			if (outcome !== "completed" && outcome !== "partial") continue;
			// ClickUp leaves the closed date empty on done-type statuses
			// ("shipped"), and sometimes the done date too: the last update
			// is then the closest thing to when it finished.
			const at = t.done ?? t.closed ?? t.updated;
			last = Math.max(last, at);
			const day = dayKey(at, tz);
			doneTasks.push({ id: t.id, name: t.name, day });
			cycles.push({ days: Math.max(0, (at - t.created) / DAY_MS), at });
			bump(t.listId, "done");
			const w = weekOf(day);
			if (w) w.done++;
		}

		let msWeek = 0;
		let msMonth = 0;
		let msTotal = 0;
		// Time tracked each day of the weeks above, for the week view.
		const msByDay: Record<string, number> = {};
		for (const e of timeRows) {
			if (projectOf(e) !== p.id) continue;
			last = Math.max(last, e.start + e.duration);
			const day = dayKey(e.start, tz);
			msTotal += e.duration;
			if (day >= monthFrom) msMonth += e.duration;
			if (day >= weekFrom) msWeek += e.duration;
			bump(e.listId, "ms", e.duration);
			const w = weekOf(day);
			if (w) {
				w.ms += e.duration;
				msByDay[day] = (msByDay[day] ?? 0) + e.duration;
			}
		}

		const lastDay = last ? dayKey(last, tz) : null;
		const idle = lastDay === null ? null : daysFrom(lastDay, today);
		const momentum: Momentum =
			idle === null || idle > COOLING_DAYS
				? "dormant"
				: idle > ACTIVE_DAYS
					? "cooling"
					: "active";

		const recent = cycles.filter((c) => now - c.at <= CYCLE_DAYS * DAY_MS);
		const cycleBase = recent.length >= CYCLE_MIN ? recent : cycles;

		doneTasks.sort((a, b) => b.day.localeCompare(a.day));
		openTasks.sort((a, b) => b.age - a.age);

		// Open tasks by status, in the order statuses first appear among the
		// oldest: a rough stand-in for the list's own status order.
		const statuses = new Map<
			string,
			{ status: string; color: string | null; tasks: Named[] }
		>();
		for (const t of openTasks) {
			const key = t.status.toLowerCase();
			const s = statuses.get(key);
			if (s) s.tasks.push({ id: t.id, name: t.name });
			else
				statuses.set(key, {
					status: t.status,
					color: t.color,
					tasks: [{ id: t.id, name: t.name }],
				});
		}

		return {
			id: p.id,
			name: p.name,
			where: p.where,
			lists: projectLists,
			lastDay,
			idle,
			momentum,
			done: {
				week: doneTasks.filter((t) => t.day >= weekFrom),
				month: doneTasks.filter((t) => t.day >= monthFrom),
				total: doneTasks,
			},
			ms: { week: msWeek, month: msMonth, total: msTotal },
			weeks,
			msByDay,
			open: {
				count: openTasks.length,
				oldest: openTasks[0]?.age ?? null,
				medianAge: median(openTasks.map((t) => t.age)),
				byStatus: [...statuses.values()],
			},
			cycle: {
				days: median(cycleBase.map((c) => c.days)),
				n: cycleBase.length,
				recent: cycleBase === recent,
			},
		};
	});

	out.sort(
		(a, b) =>
			(a.idle ?? Infinity) - (b.idle ?? Infinity) ||
			a.name.localeCompare(b.name),
	);
	return { today, weekFrom, monthFrom, cycleDays: CYCLE_DAYS, projects: out };
}

export type ProjectStats = ReturnType<typeof projectStats>;
export type Project = ProjectStats["projects"][number];
