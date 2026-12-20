import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { count, getTableName, is } from "drizzle-orm";
import {
	getTableConfig,
	type SQLiteColumn,
	SQLiteTable,
} from "drizzle-orm/sqlite-core";
import { requireAuth } from "./auth";
import { getDb } from "./db/client";
import * as schema from "./db/schema";

// The Data model appendix: every table as the schema defines it (so it
// can't drift), with what it's for, where its rows come from, how its
// columns point at other tables, and how many rows it holds.

type Group = "clickup" | "history" | "polar" | "app";

export const GROUPS: { key: Group; label: string; about: string }[] = [
	{
		key: "clickup",
		label: "ClickUp",
		about:
			"Copied from ClickUp's API by the sync: every 15 minutes the tasks changed since the last run, and a full pass at 03:00.",
	},
	{
		key: "history",
		label: "History",
		about:
			"Changes the sync noticed, since ClickUp's API keeps no history. They start at the first sync that saw them.",
	},
	{
		key: "polar",
		label: "Polar",
		about:
			"Copied from Polar AccessLink after each ClickUp sync. Polar serves the last 28 days; older days stay here.",
	},
	{
		key: "app",
		label: "The app",
		about: "The dashboard's own bookkeeping.",
	},
];

// What each table is, and its references: column → table.column. None are
// enforced by SQLite: rows arrive in whatever order the APIs send them.
const TABLES: Record<
	string,
	{
		table: SQLiteTable;
		group: Group;
		about: string;
		refs?: Record<string, string>;
		notes?: Record<string, string>;
	}
> = {
	workspaces: {
		table: schema.workspaces,
		group: "clickup",
		about: "The ClickUp workspaces in CLICKUP_TEAM_ID.",
		notes: { backfilled_at: "set once a full pass has succeeded" },
	},
	spaces: {
		table: schema.spaces,
		group: "clickup",
		about: "A workspace's spaces: Technical, Work, Inbox and the rest.",
		refs: { team_id: "workspaces.id" },
	},
	folders: {
		table: schema.folders,
		group: "clickup",
		about: "Folders in a space. Each one is a project on Projects.",
		refs: { space_id: "spaces.id" },
	},
	lists: {
		table: schema.lists,
		group: "clickup",
		about: "Lists, in a folder or straight in a space.",
		refs: { space_id: "spaces.id", folder_id: "folders.id" },
	},
	tasks: {
		table: schema.tasks,
		group: "clickup",
		about:
			"Every task, subtasks included. Stats count the ones assigned to me or to nobody.",
		refs: {
			team_id: "workspaces.id",
			space_id: "spaces.id",
			folder_id: "folders.id",
			list_id: "lists.id",
			parent_id: "tasks.id",
			custom_item_id: "task_types.id",
		},
		notes: {
			status_type: "open, custom, done or closed",
			is_mine: "assigned to me or to nobody",
			custom_fields: "values, drop-downs resolved",
			deleted_at: "gone from ClickUp, seen by the nightly pass",
		},
	},
	task_types: {
		table: schema.taskTypes,
		group: "clickup",
		about: "Task types (Meeting, Milestone…). Ids repeat across workspaces.",
		refs: { team_id: "workspaces.id" },
	},
	custom_fields: {
		table: schema.customFields,
		group: "clickup",
		about: "Custom field definitions, for drop-down names and colors.",
		refs: { team_id: "workspaces.id" },
	},
	time_entries: {
		table: schema.timeEntries,
		group: "clickup",
		about: "Tracked time. Running timers wait until they stop.",
		refs: { team_id: "workspaces.id", task_id: "tasks.id" },
		notes: { duration: "milliseconds" },
	},
	task_due_changes: {
		table: schema.taskDueChanges,
		group: "history",
		about:
			"Due dates as they moved. Rebuilds each day's plan as it began, for the completion rate.",
		refs: { task_id: "tasks.id" },
		notes: { status: "the task's status when seen" },
	},
	task_status_changes: {
		table: schema.taskStatusChanges,
		group: "history",
		about: "Status changes as they happened.",
		refs: { task_id: "tasks.id" },
	},
	polar_activity: {
		table: schema.polarActivity,
		group: "polar",
		about: "Daily activity: calories burned, steps, active time.",
		refs: { date: "polar_sleep.date" },
		notes: {
			distance: "meters, from steps",
			raw: "Polar's object as sent",
		},
	},
	polar_sleep: {
		table: schema.polarSleep,
		group: "polar",
		about: "A night's sleep, filed under the morning it ended.",
		refs: { date: "polar_recharge.date" },
		notes: {
			sleep_start: "the watch's local time",
			raw: "Polar's object as sent",
		},
	},
	polar_recharge: {
		table: schema.polarRecharge,
		group: "polar",
		about: "Nightly Recharge: how the body recovered overnight.",
		notes: {
			status: "1 very poor to 6 very good",
			ans_charge: "-10 to +10",
			hrv_avg: "milliseconds",
			raw: "Polar's object as sent",
		},
	},
	sync_runs: {
		table: schema.syncRuns,
		group: "app",
		about: "Each ClickUp sync: kind, outcome, how much it did.",
		notes: { heartbeat_at: "a stale one means the process died" },
	},
};

// Friendlier than the SQL type where the schema stores more meaning.
function typeOf(col: SQLiteColumn) {
	switch (col.columnType) {
		case "SQLiteTextJson":
			return "json";
		case "SQLiteBoolean":
			return "boolean";
		case "SQLiteTimestamp":
			return "timestamp";
		default:
			return col.getSQLType();
	}
}

// Columns are named in camelCase in the schema and in snake_case in the
// database (drizzle's casing option): shown as the database has them.
const snake = (name: string) =>
	name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

// Epoch-ms columns, by name: the schema stores them as plain integers.
const isEpochMs = (name: string, type: string) =>
	type === "integer" && /(_at|^date_|_date$|^start$)/.test(name);

export type DataModel = ReturnType<typeof readModel>;

function readModel() {
	const db = getDb();
	// A table added to the schema but not described above still shows.
	const described = new Set(Object.values(TABLES).map((t) => t.table));
	const undescribed = (Object.values(schema) as unknown[])
		.filter(
			(v): v is SQLiteTable =>
				is(v, SQLiteTable) && !described.has(v as SQLiteTable),
		)
		.map((table) => [
			getTableName(table),
			{ table, group: "app" as Group, about: "Not described yet." },
		]);
	const all = [...Object.entries(TABLES), ...undescribed] as [
		string,
		(typeof TABLES)[string],
	][];
	const tables = all.map(([name, t]) => {
		const config = getTableConfig(t.table);
		const composite = new Set(
			config.primaryKeys.flatMap((pk) => pk.columns.map((c) => snake(c.name))),
		);
		const indexed = new Set(
			config.indexes.flatMap((i) =>
				i.config.columns.flatMap((c) =>
					"name" in c ? [snake(c.name as string)] : [],
				),
			),
		);
		return {
			name,
			group: t.group,
			about: t.about,
			rows: db.select({ n: count() }).from(t.table).get()?.n ?? 0,
			columns: config.columns.map((c) => {
				const type = typeOf(c);
				const name = snake(c.name);
				return {
					name,
					type,
					primary: c.primary || composite.has(name),
					notNull: c.notNull,
					indexed: indexed.has(name),
					ref: t.refs?.[name] ?? null,
					note:
						t.notes?.[name] ??
						(isEpochMs(name, type) ? "epoch milliseconds" : null),
				};
			}),
		};
	});
	return { groups: GROUPS, tables };
}

export const getDataModel = createServerFn({ method: "GET" })
	.middleware([requireAuth])
	.handler(() => readModel());

export const dataModelQuery = () =>
	queryOptions({
		queryKey: ["data-model"],
		queryFn: () => getDataModel(),
	});
