import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
	ArrowDown,
	ArrowLeft,
	ArrowRight,
	CornerDownRight,
	KeyRound,
} from "lucide-react";
import { Fragment } from "react";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#/components/ui/card";
import { Skeleton } from "#/components/ui/skeleton";
import { cn } from "#/lib/utils";
import { type DataModel, dataModelQuery } from "#/server/data-model";

// An appendix: the SQLite tables behind every page, read from the schema.
export const Route = createFileRoute("/_authed/settings_/data-model")({
	loader: ({ context }) =>
		context.queryClient.ensureQueryData(dataModelQuery()),
	pendingComponent: () => (
		<div className="grid gap-4">
			<Skeleton className="h-40 w-full rounded-xl" />
			<Skeleton className="h-96 w-full rounded-xl" />
		</div>
	),
	component: DataModelPage,
});

type Table = DataModel["tables"][number];

const anchor = (table: string) => `table-${table}`;

function DataModelPage() {
	const { data } = useSuspenseQuery(dataModelQuery());
	const byName = new Map(data.tables.map((t) => [t.name, t]));
	return (
		<div className="grid grid-cols-1 gap-4 md:gap-6">
			<div className="flex flex-wrap items-baseline justify-between gap-2">
				<p className="max-w-2xl text-sm text-muted-foreground">
					Every table in the dashboard's SQLite database, read from the schema
					itself, so this page stays true as it changes. Arrows mark which
					column points at which table; SQLite doesn't enforce them, since rows
					arrive in whatever order the APIs send them.
				</p>
				<Link
					to="/settings"
					className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
				>
					<ArrowLeft className="size-4" aria-hidden />
					Settings
				</Link>
			</div>
			<Flow byName={byName} />
			<Hierarchy byName={byName} />
			{data.groups.map((g) => {
				const tables = data.tables.filter((t) => t.group === g.key);
				if (tables.length === 0) return null;
				return (
					<section key={g.key} className="grid gap-3">
						<div>
							<h2 className="font-semibold">{g.label}</h2>
							<p className="text-sm text-muted-foreground">{g.about}</p>
						</div>
						<div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
							{tables.map((t) => (
								<TableCard key={t.name} table={t} />
							))}
						</div>
					</section>
				);
			})}
		</div>
	);
}

// Where the data comes from and where it goes, a lane per source.
function Flow({ byName }: { byName: Map<string, Table> }) {
	const rows = (names: string[]) =>
		names.reduce((n, name) => n + (byName.get(name)?.rows ?? 0), 0);
	const lanes = [
		{
			source: "ClickUp API",
			how: "every 15 min · full pass at 03:00",
			tables: [
				"workspaces",
				"spaces",
				"folders",
				"lists",
				"tasks",
				"task_types",
				"custom_fields",
				"time_entries",
				"task_due_changes",
				"task_status_changes",
			],
			pages: "Productivity · Projects · Tasks · Inbox",
		},
		{
			source: "Polar AccessLink",
			how: "after each ClickUp sync · last 28 days",
			tables: ["polar_activity", "polar_sleep", "polar_recharge"],
			pages: "Health",
		},
	];
	return (
		<Card>
			<CardHeader>
				<CardTitle>How data flows</CardTitle>
				<CardDescription>
					The sync copies each API into SQLite; pages only ever read SQLite. The
					sync button runs both.
				</CardDescription>
			</CardHeader>
			<CardContent className="grid gap-4">
				{lanes.map((lane) => (
					<div
						key={lane.source}
						className="grid grid-cols-1 items-center gap-2 md:grid-cols-[1fr_auto_1.4fr_auto_1fr]"
					>
						<Box title={lane.source} detail={lane.how} />
						<Arrow />
						<Box
							title="SQLite"
							detail={`${lane.tables.length} tables · ${rows(lane.tables).toLocaleString()} rows`}
							strong
						>
							<div className="mt-2 flex flex-wrap gap-1">
								{lane.tables.map((name) => (
									<TableChip key={name} name={name} />
								))}
							</div>
						</Box>
						<Arrow />
						<Box title="Pages" detail={lane.pages} />
					</div>
				))}
			</CardContent>
		</Card>
	);
}

function Box({
	title,
	detail,
	strong,
	children,
}: {
	title: string;
	detail: string;
	strong?: boolean;
	children?: React.ReactNode;
}) {
	return (
		<div
			className={cn(
				"rounded-lg border px-3 py-2",
				strong ? "bg-muted/50" : "bg-card",
			)}
		>
			<p className="text-sm font-medium">{title}</p>
			<p className="text-xs text-muted-foreground">{detail}</p>
			{children}
		</div>
	);
}

// Down on phones, where the lane stacks; across from md.
function Arrow() {
	return (
		<div className="flex justify-center text-muted-foreground" aria-hidden>
			<ArrowDown className="size-4 md:hidden" />
			<ArrowRight className="hidden size-4 md:block" />
		</div>
	);
}

function TableChip({ name, column }: { name: string; column?: string }) {
	return (
		<a
			href={`#${anchor(name)}`}
			className="rounded-md border bg-background px-1.5 py-0.5 font-mono text-xs hover:border-foreground/40 hover:bg-accent"
		>
			{name}
			{column && <span className="text-muted-foreground">.{column}</span>}
		</a>
	);
}

// ClickUp's nesting, and what hangs off a task.
function Hierarchy({ byName }: { byName: Map<string, Table> }) {
	const chain = ["workspaces", "spaces", "folders", "lists", "tasks"];
	const offTasks = ["time_entries", "task_due_changes", "task_status_changes"];
	const n = (name: string) => byName.get(name)?.rows.toLocaleString() ?? "0";
	return (
		<Card>
			<CardHeader>
				<CardTitle>ClickUp's nesting</CardTitle>
				<CardDescription>
					Each level belongs to the one before it. A list can sit straight in a
					space, with no folder; a task can be another task's subtask.
				</CardDescription>
			</CardHeader>
			<CardContent className="grid gap-3">
				<div className="flex flex-wrap items-center gap-2">
					{chain.map((name, i) => (
						<Fragment key={name}>
							{i > 0 && (
								<ArrowRight
									className="size-4 text-muted-foreground"
									aria-hidden
								/>
							)}
							<a
								href={`#${anchor(name)}`}
								className="rounded-lg border bg-card px-3 py-1.5 hover:border-foreground/40 hover:bg-accent"
							>
								<span className="font-mono text-sm">{name}</span>
								<span className="ml-2 text-xs text-muted-foreground tabular-nums">
									{n(name)}
								</span>
							</a>
						</Fragment>
					))}
				</div>
				<div className="grid gap-1.5 pl-4 md:ml-auto md:w-fit">
					{offTasks.map((name) => (
						<div key={name} className="flex items-center gap-2">
							<CornerDownRight
								className="size-4 text-muted-foreground"
								aria-hidden
							/>
							<TableChip name={name} />
							<span className="text-xs text-muted-foreground tabular-nums">
								{n(name)} rows, by task_id
							</span>
						</div>
					))}
				</div>
			</CardContent>
		</Card>
	);
}

function TableCard({ table: t }: { table: Table }) {
	return (
		<Card
			id={anchor(t.name)}
			className="scroll-mt-20 gap-3 target:ring-2 target:ring-ring"
		>
			<CardHeader>
				<CardTitle className="flex items-baseline justify-between gap-2">
					<span className="font-mono">{t.name}</span>
					<span className="text-xs font-normal text-muted-foreground tabular-nums">
						{t.rows.toLocaleString()} {t.rows === 1 ? "row" : "rows"}
					</span>
				</CardTitle>
				<CardDescription>{t.about}</CardDescription>
			</CardHeader>
			<CardContent className="overflow-x-auto">
				<table className="w-full text-sm">
					<thead className="sr-only">
						<tr>
							<th>Column</th>
							<th>Type</th>
							<th>Points at, or note</th>
						</tr>
					</thead>
					<tbody>
						{t.columns.map((c) => (
							<tr key={c.name} className="border-t first:border-t-0">
								<td className="py-1.5 pr-3 align-top">
									<span className="inline-flex items-center gap-1 font-mono text-xs">
										{c.primary && (
											<KeyRound
												className="size-3 text-amber-600 dark:text-amber-400"
												aria-label="Primary key"
											/>
										)}
										<span className={cn(c.primary && "font-semibold")}>
											{c.name}
										</span>
									</span>
								</td>
								<td className="py-1.5 pr-3 align-top whitespace-nowrap">
									<span className="font-mono text-xs text-muted-foreground">
										{c.type}
										{!c.notNull && "?"}
									</span>
									{c.indexed && (
										<span className="ml-1.5 rounded bg-muted px-1 text-[10px] text-muted-foreground">
											indexed
										</span>
									)}
								</td>
								<td className="py-1.5 align-top text-xs text-muted-foreground">
									{c.ref && (
										<span className="mr-2 inline-flex items-center gap-1">
											<ArrowRight className="size-3" aria-label="points at" />
											<TableChip
												name={c.ref.split(".")[0]}
												column={c.ref.split(".")[1]}
											/>
										</span>
									)}
									{c.note}
								</td>
							</tr>
						))}
					</tbody>
				</table>
				<p className="mt-2 text-xs text-muted-foreground">
					<span className="font-mono">?</span> may be empty (null).
				</p>
			</CardContent>
		</Card>
	);
}
