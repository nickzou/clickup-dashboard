import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import type { TaskGroup } from "#/components/overview/task-breakdown";
import type { Breakdown } from "#/components/projects/project-card";
import { hours } from "#/components/projects/project-card";
import { Button } from "#/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#/components/ui/card";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "#/components/ui/tooltip";
import { useCanHover } from "#/hooks/use-can-hover";
import {
	formatLongDay,
	formatShortDay,
	formatWeekday,
	plural,
	shiftDay,
} from "#/lib/format";
import type { Project } from "#/server/stats/projects";

type Measure = "tasks" | "time";

const TOOLTIP =
	"border border-border/50 bg-background px-2.5 py-1.5 text-foreground shadow-xl [&_svg]:hidden";

// One project's week: what got done and tracked, day by day.
type Row = {
	project: Project;
	tasks: number;
	ms: number;
	days: {
		day: string;
		tasks: { id: string; name: string }[];
		ms: number;
	}[];
};

// The week's days, Sunday first, up to today.
function daysOf(week: string, today: string) {
	return Array.from({ length: 7 }, (_, i) => shiftDay(week, i)).filter(
		(d) => d <= today,
	);
}

function rowsOf(projects: Project[], index: number, today: string): Row[] {
	return projects
		.map((p) => {
			const week = p.weeks[index].week;
			const days = daysOf(week, today).map((day) => ({
				day,
				tasks: p.done.total.filter((t) => t.day === day),
				ms: p.msByDay[day] ?? 0,
			}));
			return {
				project: p,
				tasks: days.reduce((n, d) => n + d.tasks.length, 0),
				ms: days.reduce((n, d) => n + d.ms, 0),
				days,
			};
		})
		.filter((r) => r.tasks > 0 || r.ms > 0);
}

// How much each project moved in one week: tasks done or time tracked, a
// bar per project. Steps back through the weeks the cards' bars cover.
export function WeekProgress({
	projects,
	today,
	onOpen,
}: {
	projects: Project[];
	today: string;
	onOpen: (b: Breakdown) => void;
}) {
	const weeks = projects[0].weeks.map((w) => w.week);
	const last = weeks.length - 1;
	const [index, setIndex] = useState(last);
	const [measure, setMeasure] = useState<Measure>("tasks");
	const week = weeks[index];
	const value = (r: Row) => (measure === "tasks" ? r.tasks : r.ms);
	const rows = rowsOf(projects, index, today).sort(
		(a, b) =>
			value(b) - value(a) ||
			(measure === "tasks" ? b.ms - a.ms : b.tasks - a.tasks) ||
			a.project.name.localeCompare(b.project.name),
	);
	const max = Math.max(0, ...rows.map(value));
	const tasks = rows.reduce((n, r) => n + r.tasks, 0);
	const ms = rows.reduce((n, r) => n + r.ms, 0);
	const title =
		index === last ? "This week" : `Week of ${formatShortDay(week)}`;
	const quiet = projects.length - rows.length;

	return (
		<Card className="gap-5">
			<CardHeader>
				<div className="flex flex-wrap items-start justify-between gap-3">
					<div className="grid gap-1.5">
						<CardTitle>Progress by project</CardTitle>
						<CardDescription>
							{rows.length
								? `${plural(tasks, "task")} done · ${hours(ms)} tracked across ${plural(rows.length, "project")}`
								: "Nothing done or tracked"}
						</CardDescription>
					</div>
					<ToggleGroup
						type="single"
						variant="outline"
						size="sm"
						value={measure}
						onValueChange={(v) => v && setMeasure(v as Measure)}
						aria-label="Measure"
					>
						<ToggleGroupItem value="tasks" className="px-3">
							Tasks
						</ToggleGroupItem>
						<ToggleGroupItem value="time" className="px-3">
							Time
						</ToggleGroupItem>
					</ToggleGroup>
				</div>
			</CardHeader>
			<CardContent className="grid gap-4">
				<div className="flex items-center justify-between gap-2">
					<Button
						variant="ghost"
						size="icon-sm"
						aria-label="Previous week"
						disabled={index === 0}
						onClick={() => setIndex(index - 1)}
					>
						<ChevronLeft />
					</Button>
					<div className="text-center text-sm">
						<span className="font-medium">{title}</span>
						<span className="text-muted-foreground">
							{" · "}
							{formatShortDay(week)} – {formatShortDay(shiftDay(week, 6))}
						</span>
					</div>
					<Button
						variant="ghost"
						size="icon-sm"
						aria-label="Next week"
						disabled={index === last}
						onClick={() => setIndex(index + 1)}
					>
						<ChevronRight />
					</Button>
				</div>

				{rows.length ? (
					<ul className="grid gap-2.5">
						{rows.map((r) => (
							<ProjectBar
								key={r.project.id}
								row={r}
								measure={measure}
								max={max}
								onOpen={() =>
									onOpen({
										title: r.project.name,
										description: `Done ${index === last ? "this week" : `in the week of ${formatShortDay(week)}`}, newest day first`,
										groups: groupsOf(r),
									})
								}
							/>
						))}
					</ul>
				) : (
					<p className="py-6 text-center text-sm text-muted-foreground">
						No project moved {index === last ? "yet this week" : "that week"}.
					</p>
				)}
				{rows.length > 0 && quiet > 0 && (
					<p className="text-xs text-muted-foreground">
						{plural(quiet, "other project")} had nothing done or tracked.
					</p>
				)}
			</CardContent>
		</Card>
	);
}

// The week's done tasks, newest day first.
function groupsOf(r: Row): TaskGroup[] {
	return [...r.days].reverse().map((d) => ({
		key: d.day,
		label: formatLongDay(d.day),
		color: "var(--outcome-completed)",
		tasks: d.tasks,
		note: d.ms ? `${hours(d.ms)} tracked` : undefined,
	}));
}

function ProjectBar({
	row: r,
	measure,
	max,
	onOpen,
}: {
	row: Row;
	measure: Measure;
	max: number;
	onOpen: () => void;
}) {
	const canHover = useCanHover();
	const v = measure === "tasks" ? r.tasks : r.ms;
	const label = `${r.project.name}: ${plural(r.tasks, "task")} done, ${hours(r.ms)} tracked`;
	const bar = (
		<button
			type="button"
			aria-label={label}
			// Not disabled, which would also drop its tooltip: time tracked
			// with nothing done still has days to show.
			aria-disabled={r.tasks === 0}
			onClick={() => r.tasks > 0 && onOpen()}
			className="group grid w-full gap-1 rounded-sm text-left text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden aria-[disabled=false]:cursor-pointer"
		>
			<span className="flex items-baseline justify-between gap-3">
				<span className="truncate">{r.project.name}</span>
				<span className="shrink-0 text-xs text-muted-foreground tabular-nums">
					<span
						className={
							measure === "tasks" ? "font-medium text-foreground" : undefined
						}
					>
						{plural(r.tasks, "task")}
					</span>
					{" · "}
					<span
						className={
							measure === "time" ? "font-medium text-foreground" : undefined
						}
					>
						{hours(r.ms)}
					</span>
				</span>
			</span>
			<span className="flex h-3 items-center">
				{v > 0 ? (
					<span
						className="block h-full rounded-r-[4px] bg-[var(--chart-1)] group-aria-[disabled=false]:group-hover:opacity-75"
						style={{ width: `${(v / max) * 100}%` }}
					/>
				) : (
					<span className="block h-0.5 w-full bg-muted" />
				)}
			</span>
		</button>
	);
	if (!canHover) return <li>{bar}</li>;
	return (
		<li>
			<Tooltip>
				<TooltipTrigger asChild>{bar}</TooltipTrigger>
				<TooltipContent side="top" align="start" className={TOOLTIP}>
					<div className="font-medium">{r.project.name}</div>
					<div className="mt-1 grid grid-cols-[auto_auto_auto] gap-x-3 tabular-nums">
						{r.days.map((d) => (
							<div key={d.day} className="contents">
								<span className="text-muted-foreground">
									{formatWeekday(d.day)}
								</span>
								<span className="text-right">{d.tasks.length}</span>
								<span className="text-right text-muted-foreground">
									{d.ms ? hours(d.ms) : "–"}
								</span>
							</div>
						))}
					</div>
					{r.tasks > 0 && (
						<div className="mt-1 text-muted-foreground">
							Click for the tasks.
						</div>
					)}
				</TooltipContent>
			</Tooltip>
		</li>
	);
}
