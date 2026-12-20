import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "../auth";
import { getDb } from "../db/client";
import { env } from "../env";
import { dayKey } from "./dates";
import { getOverviewStats, inboxTasks, taskRows } from "./overview";
import { projectStats } from "./projects";
import { RANGE_KEYS } from "./ranges";

export const overviewInput = z.object({
	// Unknown values (old or mistyped links) fall back to the default.
	range: z.enum(RANGE_KEYS).default("today").catch("today"),
	space: z.string().optional(),
	// Ranges that run through today stop at yesterday instead.
	excludeToday: z.boolean().optional().catch(undefined),
});
export type OverviewInput = z.infer<typeof overviewInput>;

export const getOverview = createServerFn({ method: "GET" })
	.middleware([requireAuth])
	.validator(overviewInput)
	.handler(({ data }) =>
		getOverviewStats(getDb(), {
			range: data.range,
			spaceId: data.space,
			excludeToday: data.excludeToday,
			timeZone: env().TZ,
		}),
	);

export const overviewQuery = (input: OverviewInput) =>
	queryOptions({
		queryKey: ["overview", input],
		queryFn: () => getOverview({ data: input }),
	});

// The rows behind a chart bar's breakdown, by id. POST: a busy bar's ids
// would make a long URL.
export const getTaskRows = createServerFn({ method: "POST" })
	.middleware([requireAuth])
	.validator(
		z.object({
			ids: z.array(z.string().regex(/^[A-Za-z0-9]+$/)).max(2000),
		}),
	)
	.handler(({ data }) => taskRows(getDb(), [...new Set(data.ids)], env().TZ));

// Every open task in the Inbox space, newest first.
export const getInbox = createServerFn({ method: "GET" })
	.middleware([requireAuth])
	.handler(() => ({
		today: dayKey(Date.now(), env().TZ),
		tasks: inboxTasks(getDb(), env().TZ),
	}));

export const inboxQuery = () =>
	queryOptions({ queryKey: ["inbox"], queryFn: () => getInbox() });

// Every project: what's gone into it and what's left.
export const getProjects = createServerFn({ method: "GET" })
	.middleware([requireAuth])
	.handler(() => projectStats(getDb(), env().TZ));

export const projectsQuery = () =>
	queryOptions({
		queryKey: ["projects"],
		queryFn: () => getProjects(),
	});
