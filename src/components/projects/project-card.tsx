import type { ReactNode } from "react";
import {
	type TaskGroup,
	TaskGroupsPreview,
} from "#/components/overview/task-breakdown";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#/components/ui/card";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "#/components/ui/tooltip";
import { useCanHover } from "#/hooks/use-can-hover";
import { formatLongDay, formatShortDay, plural, shiftDay } from "#/lib/format";
import { cn } from "#/lib/utils";
import type { Momentum, Project } from "#/server/stats/projects";

// What a click on a count opens: the tasks behind it.
export type Breakdown = {
	title: ReactNode;
	description: ReactNode;
	groups: TaskGroup[];
};

const TOOLTIP =
	"border border-border/50 bg-background px-2.5 py-1.5 text-foreground shadow-xl [&_svg]:hidden";

const BUTTON =
	"-mx-1 cursor-pointer rounded-sm px-1 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden";

// Tracked time, short: "40m", "2.5h", "120h".
export function hours(ms: number) {
	if (ms <= 0) return "0h";
	const minutes = Math.round(ms / 60_000);
	if (minutes < 60) return `${minutes}m`;
	const h = ms / 3_600_000;
	return h < 10 ? `${Math.round(h * 10) / 10}h` : `${Math.round(h)}h`;
}

function ago(days: number) {
	if (days <= 0) return "today";
	if (days === 1) return "yesterday";
	if (days < 60) return `${days} days ago`;
	return `${Math.round(days / 30)} months ago`;
}

function daysText(days: number) {
	const d = days < 10 ? Math.round(days * 10) / 10 : Math.round(days);
	return d === 1 ? "1 day" : `${d.toLocaleString()} days`;
}

const MOMENTUM: Record<Momentum, { label: string; color: string }> = {
	active: { label: "Active", color: "var(--outcome-partial)" },
	cooling: { label: "Cooling off", color: "#d28e05" },
	dormant: { label: "Dormant", color: "var(--muted-foreground)" },
};

function MomentumPill({ project }: { project: Project }) {
	const m = MOMENTUM[project.momentum];
	return (
		<span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs">
			<span
				className="size-2 rounded-full"
				style={{ background: m.color }}
				aria-hidden
			/>
			<span className="font-medium">{m.label}</span>
		</span>
	);
}

const doneGroup = (tasks: { id: string; name: string }[]): TaskGroup[] => [
	{
		key: "done",
		label: "Done",
		color: "var(--outcome-completed)",
		tasks,
	},
];

export function ProjectCard({
	project: p,
	onOpen,
}: {
	project: Project;
	onOpen: (b: Breakdown) => void;
}) {
	const openGroups: TaskGroup[] = p.open.byStatus.map((s) => ({
		key: s.status,
		label: s.status,
		color: s.color,
		tasks: s.tasks,
	}));
	const periods = [
		{ key: "week", label: "This week" },
		{ key: "month", label: "This month" },
		{ key: "total", label: "All time" },
	] as const;
	return (
		<Card className="gap-5">
			<CardHeader>
				<div className="flex items-start justify-between gap-3">
					<div className="grid min-w-0 gap-1.5">
						<CardTitle>{p.name}</CardTitle>
						<CardDescription>
							{p.where}
							{p.lastDay && p.idle !== null
								? ` · last touched ${ago(p.idle)}`
								: " · nothing yet"}
						</CardDescription>
					</div>
					<MomentumPill project={p} />
				</div>
			</CardHeader>

			<CardContent className="grid gap-5">
				{/* What's gone in: tasks done and time tracked. */}
				<div className="grid grid-cols-[auto_repeat(3,minmax(0,1fr))] items-baseline gap-x-3 gap-y-1.5 text-sm">
					<span />
					{periods.map((x) => (
						<span
							key={x.key}
							className="text-right text-xs text-muted-foreground"
						>
							{x.label}
						</span>
					))}
					<span className="text-muted-foreground">Done</span>
					{periods.map((x) => {
						const tasks = p.done[x.key];
						const n = (
							<span className="font-mono font-medium tabular-nums">
								{tasks.length.toLocaleString()}
							</span>
						);
						return (
							<span key={x.key} className="text-right">
								{tasks.length ? (
									<button
										type="button"
										className={BUTTON}
										aria-label={`${plural(tasks.length, "task")} done, ${x.label.toLowerCase()}`}
										onClick={() =>
											onOpen({
												title: p.name,
												description: `Done ${x.label.toLowerCase()}, newest first`,
												groups: doneGroup(tasks),
											})
										}
									>
										{n}
									</button>
								) : (
									n
								)}
							</span>
						);
					})}
					<span className="text-muted-foreground">Tracked</span>
					{periods.map((x) => (
						<span
							key={x.key}
							className="text-right font-mono font-medium tabular-nums"
						>
							{hours(p.ms[x.key])}
						</span>
					))}
				</div>

				<WeekBars project={p} onOpen={onOpen} />

				<Backlog
					project={p}
					groups={openGroups}
					onOpen={(groups, description) =>
						onOpen({ title: p.name, description, groups })
					}
				/>

				{p.lists.length > 1 && <ListTable project={p} />}
			</CardContent>
		</Card>
	);
}

// A week's done tasks by day, newest day first, each with its tracked time.
function weekGroups(p: Project, week: string): TaskGroup[] {
	return Array.from({ length: 7 }, (_, i) => shiftDay(week, 6 - i)).map(
		(day) => {
			const ms = p.msByDay[day] ?? 0;
			return {
				key: day,
				label: formatLongDay(day),
				color: "var(--outcome-completed)",
				tasks: p.done.total.filter((t) => t.day === day),
				note: ms ? `${hours(ms)} tracked` : undefined,
			};
		},
	);
}

// Tasks done each week, oldest on the left. The bars share one scale across
// a project's weeks; time tracked is in each one's tooltip. A bar with
// tasks opens them, by day.
function WeekBars({
	project: p,
	onOpen,
}: {
	project: Project;
	onOpen: (b: Breakdown) => void;
}) {
	const canHover = useCanHover();
	const max = Math.max(...p.weeks.map((w) => w.done));
	const thisWeek = p.weeks.length - 1;
	return (
		<div className="grid gap-1.5">
			<div className="flex items-baseline justify-between text-xs text-muted-foreground">
				<span>Done per week</span>
				{max > 0 && <span className="tabular-nums">most: {max}</span>}
			</div>
			<div className="flex h-12 items-end gap-0.5">
				{p.weeks.map((w, i) => {
					const name =
						i === thisWeek ? "This week" : `Week of ${formatShortDay(w.week)}`;
					const label = `${name}: ${plural(w.done, "task")} done, ${hours(w.ms)} tracked`;
					const fill = (
						<span
							className={cn(
								"block w-full",
								w.done
									? "rounded-t-[4px] bg-[var(--chart-1)] group-hover:opacity-75"
									: "h-0.5 bg-muted",
							)}
							style={
								w.done ? { height: `${(w.done / max) * 100}%` } : undefined
							}
						/>
					);
					const bar = w.done ? (
						<button
							type="button"
							className="group flex h-full flex-1 cursor-pointer items-end rounded-t-[4px] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
							aria-label={label}
							onClick={() =>
								onOpen({
									title: p.name,
									description: `Done ${i === thisWeek ? "this week" : `in the week of ${formatShortDay(w.week)}`}, newest day first`,
									groups: weekGroups(p, w.week),
								})
							}
						>
							{fill}
						</button>
					) : (
						<div
							className="group flex h-full flex-1 items-end"
							role="img"
							aria-label={label}
						>
							{fill}
						</div>
					);
					if (!canHover)
						return (
							<div key={w.week} className="contents">
								{bar}
							</div>
						);
					return (
						<Tooltip key={w.week}>
							<TooltipTrigger asChild>{bar}</TooltipTrigger>
							<TooltipContent side="top" className={TOOLTIP}>
								<div className="font-medium">{name}</div>
								<div className="text-muted-foreground tabular-nums">
									{plural(w.done, "task")} done · {hours(w.ms)} tracked
								</div>
								{w.done > 0 && (
									<div className="text-muted-foreground">
										Click for the tasks.
									</div>
								)}
							</TooltipContent>
						</Tooltip>
					);
				})}
			</div>
			<div className="flex justify-between text-xs text-muted-foreground">
				<span>{formatShortDay(p.weeks[0].week)}</span>
				<span>This week</span>
			</div>
		</div>
	);
}

// What's left: open tasks by status, how long they've waited, and how long
// a task usually takes from created to done.
function Backlog({
	project: p,
	groups,
	onOpen,
}: {
	project: Project;
	groups: TaskGroup[];
	onOpen: (groups: TaskGroup[], description: string) => void;
}) {
	const canHover = useCanHover();
	const { open, cycle } = p;
	return (
		<div className="grid gap-2 text-sm">
			<div className="flex items-baseline justify-between gap-2">
				<span className="font-medium">
					{open.count ? (
						<button
							type="button"
							className={BUTTON}
							onClick={() => onOpen(groups, "Open tasks, oldest first")}
						>
							{plural(open.count, "open task")}
						</button>
					) : (
						"Nothing open"
					)}
				</span>
				{open.oldest !== null && open.medianAge !== null && (
					<span className="text-xs text-muted-foreground tabular-nums">
						oldest {daysText(open.oldest)} · median {daysText(open.medianAge)}
					</span>
				)}
			</div>
			{groups.length > 0 && (
				<ul className="flex flex-wrap gap-1.5">
					{groups.map((g) => {
						const chip = (
							<button
								type="button"
								onClick={() =>
									onOpen([g], `Open tasks in ${g.label}, oldest first`)
								}
								className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
							>
								<span
									className="size-2 rounded-full"
									style={{ background: g.color ?? "var(--muted-foreground)" }}
									aria-hidden
								/>
								{g.label}
								<span className="font-mono font-medium tabular-nums">
									{g.tasks.length}
								</span>
							</button>
						);
						return (
							<li key={g.key}>
								{canHover ? (
									<Tooltip>
										<TooltipTrigger asChild>{chip}</TooltipTrigger>
										<TooltipContent
											side="top"
											align="start"
											className={TOOLTIP}
										>
											<TaskGroupsPreview
												title={p.name}
												groups={[g]}
												hint="Click for every task."
											/>
										</TooltipContent>
									</Tooltip>
								) : (
									chip
								)}
							</li>
						);
					})}
				</ul>
			)}
			<p className="text-xs text-muted-foreground">
				{cycle.days === null
					? "No finished tasks yet to time."
					: `A task takes ${daysText(cycle.days)} from created to done, median of ${plural(cycle.n, "task")}${cycle.recent ? " in the last 90 days" : ""}.`}
			</p>
		</div>
	);
}

function ListTable({ project: p }: { project: Project }) {
	return (
		<div className="grid gap-1.5 text-sm">
			<span className="text-xs text-muted-foreground">By list</span>
			<div className="grid grid-cols-[minmax(0,1fr)_repeat(3,auto)] gap-x-4 gap-y-1">
				{["List", "Open", "Done", "Tracked"].map((h, i) => (
					<span
						key={h}
						className={cn(
							"text-xs text-muted-foreground",
							i > 0 && "text-right",
							i === 0 && "sr-only",
						)}
					>
						{h}
					</span>
				))}
				{p.lists.map((l) => (
					<ListRow key={l.id} list={l} />
				))}
			</div>
		</div>
	);
}

function ListRow({ list: l }: { list: Project["lists"][number] }) {
	return (
		<>
			<span className="truncate">{l.name}</span>
			<span className="text-right font-mono tabular-nums">{l.open}</span>
			<span className="text-right font-mono tabular-nums">{l.done}</span>
			<span className="text-right font-mono tabular-nums">{hours(l.ms)}</span>
		</>
	);
}
