import "@tanstack/react-start/server-only";
import { and, asc, eq, gte, sql } from "drizzle-orm";
import { getDb } from "./db/client";
import { customFields, folders, lists, spaces, taskTypes } from "./db/schema";

// Lookups the add and edit task server functions share. Kept apart from
// those modules: client code imports them for their server functions, and a
// plain export here would drag the database into the client bundle.

const TIME_OF_DAY = "time of day";

// A workspace's Time of Day field and its settable options, if it has one.
export function timeOfDayField(teamId: string | null) {
	const field = getDb()
		.select()
		.from(customFields)
		.all()
		.find((f) => f.teamId === teamId && f.name.toLowerCase() === TIME_OF_DAY);
	if (!field) return null;
	const options = field.options
		.filter((o) => o.id)
		.sort((a, b) => a.order - b.order)
		.map((o) => ({ id: o.id as string, name: o.name, color: o.color }));
	return options.length ? { id: field.id, options } : null;
}

// Every open list, by space then folder: where a task can be filed or moved.
export function openLists() {
	return getDb()
		.select({
			id: lists.id,
			name: lists.name,
			space: spaces.name,
			folder: folders.name,
			teamId: spaces.teamId,
		})
		.from(lists)
		.innerJoin(spaces, eq(spaces.id, lists.spaceId))
		.leftJoin(folders, eq(folders.id, lists.folderId))
		.where(
			and(
				eq(lists.archived, false),
				eq(spaces.archived, false),
				// Every sync stamps each active list it finds with that run's
				// time, and never removes the ones it doesn't: anything older
				// than its workspace's latest stamp was deleted in ClickUp.
				gte(
					lists.syncedAt,
					// Plain SQL: Drizzle doesn't declare an alias used in sql``.
					sql`(select max(ol.synced_at) from lists ol join spaces os on os.id = ol.space_id where ol.archived = 0 and os.team_id is ${spaces.teamId})`,
				),
			),
		)
		.orderBy(asc(spaces.name), asc(folders.name), asc(lists.name))
		.all();
}

export type OpenList = ReturnType<typeof openLists>[number];

// Each workspace's Time of Day options, for the lists' workspaces.
export function timeOfDayByTeam(rows: OpenList[]) {
	const byTeam: Record<
		string,
		{ id: string; name: string; color: string | null }[]
	> = {};
	for (const teamId of new Set(rows.map((l) => l.teamId ?? ""))) {
		const field = timeOfDayField(teamId || null);
		if (field) byTeam[teamId] = field.options;
	}
	return byTeam;
}

// ClickUp's plain task type: custom_item_id 0 (or null).
const TASK = { id: 0, name: "Task" };

// Task types worth picking: Task itself (0), Milestone, and the workspace's
// own (ids from 1000). ClickUp's system types (form responses, AI skills,
// ...) are left out.
export function pickableTypes(teamId: string | null) {
	if (!teamId) return [TASK];
	const custom = getDb()
		.select({ id: taskTypes.id, name: taskTypes.name })
		.from(taskTypes)
		.where(eq(taskTypes.teamId, teamId))
		.all()
		.filter((t) => t.id === 1 || t.id >= 1000)
		.map((t) => ({
			id: t.id,
			name: t.name.replace(/^\w/, (c) => c.toUpperCase()),
		}));
	return [TASK, ...custom];
}

// Each workspace's task types, for the lists' workspaces.
export function typesByTeam(rows: OpenList[]) {
	const byTeam: Record<string, { id: number; name: string }[]> = {};
	for (const teamId of new Set(rows.map((l) => l.teamId ?? ""))) {
		byTeam[teamId] = pickableTypes(teamId || null);
	}
	return byTeam;
}
