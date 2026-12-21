import { useState } from "react";
import {
	TaskBreakdownDialog,
	type TaskGroup,
} from "#/components/overview/task-breakdown";
import { useBigScreen } from "#/lib/big-screen";
import { plural } from "#/lib/format";
import { cn } from "#/lib/utils";

// Light diagonal stripes over the completed color: done beyond the plan.
// The Completions chart draws the same as an SVG pattern.
export const BONUS_FILL =
	"repeating-linear-gradient(-45deg, transparent 0 3px, rgb(255 255 255 / 0.4) 3px 5px), var(--outcome-completed)";

type Counts = {
	completed: number;
	partial: number;
	bonus: number;
	putOff: number;
	notDone: number;
	excluded: number;
};

const ROWS: {
	key: keyof Counts;
	label: string;
	hint: string;
	color: string;
}[] = [
	{
		key: "completed",
		label: "Completed",
		hint: "1 point each",
		color: "var(--outcome-completed)",
	},
	{
		key: "partial",
		label: "Partial",
		hint: "½ point each",
		color: "var(--outcome-partial)",
	},
	{
		key: "bonus",
		label: "Bonus",
		hint: "done, not on the plan",
		color: BONUS_FILL,
	},
	{
		key: "putOff",
		label: "Put off",
		hint: "moved past its due day",
		color: "var(--outcome-put-off)",
	},
	{
		key: "notDone",
		label: "Not done",
		hint: "lowers the rate",
		color: "var(--outcome-not-done)",
	},
	{
		key: "excluded",
		label: "Excluded",
		hint: "skipped, no action needed…",
		color: "var(--outcome-excluded)",
	},
];

type Tasks = Record<keyof Counts, { id: string; name: string }[]>;

// How finished tasks in the range resolved: a 100% bar plus a labeled row per
// outcome, so the numbers never depend on telling colors apart. A row opens
// its tasks; the bar opens them all (not in big screen view, which is for
// looking at).
export function OutcomeBreakdown({
	counts,
	tasks,
	when,
}: {
	counts: Counts;
	tasks: Tasks;
	// When, for the breakdown's description: "today", "over the last 7 days".
	when: string;
}) {
	const { on: bigScreen } = useBigScreen();
	// The outcome open, or "all"; kept while the dialog animates closed.
	const [opened, setOpened] = useState<keyof Counts | "all" | null>(null);
	const [last, setLast] = useState<keyof Counts | "all">("all");
	const open = (key: keyof Counts | "all") => {
		if (bigScreen) return;
		setOpened(key);
		setLast(key);
	};
	const total = ROWS.reduce((n, r) => n + counts[r.key], 0);
	if (total === 0) {
		return (
			<p className="text-sm text-muted-foreground">
				Nothing finished in this range.
			</p>
		);
	}
	const visible = ROWS.filter((r) => counts[r.key] > 0);
	const shown = opened ?? last;
	const groups: TaskGroup[] = ROWS.filter(
		(r) => shown === "all" || r.key === shown,
	).map((r) => ({
		key: r.key,
		label: r.label,
		color: r.color,
		tasks: tasks[r.key],
		note: `${Math.round((counts[r.key] / total) * 100)}%`,
	}));
	const row = shown === "all" ? null : ROWS.find((r) => r.key === shown);

	return (
		<div className="grid grid-cols-1 gap-4">
			<button
				type="button"
				onClick={() => open("all")}
				disabled={bigScreen}
				className="flex h-3 cursor-pointer gap-0.5 overflow-hidden rounded-full disabled:cursor-default"
				aria-label={`Every finished task: ${visible
					.map((r) => `${r.label}: ${counts[r.key]}`)
					.join(", ")}`}
			>
				{visible.map((r) => (
					<div
						key={r.key}
						className="h-full"
						style={{
							width: `${(counts[r.key] / total) * 100}%`,
							background: r.color,
						}}
						title={`${r.label}: ${plural(counts[r.key], "task")}`}
					/>
				))}
			</button>
			<ul className="-mx-2 grid grid-cols-1 gap-0.5">
				{ROWS.map((r) => {
					const n = counts[r.key];
					return (
						<li key={r.key}>
							<button
								type="button"
								onClick={() => open(r.key)}
								disabled={bigScreen || n === 0}
								className={cn(
									"flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm",
									!bigScreen &&
										n > 0 &&
										"cursor-pointer hover:bg-accent hover:text-accent-foreground",
								)}
							>
								<span
									className="size-2.5 shrink-0 rounded-full"
									style={{ background: r.color }}
									aria-hidden
								/>
								<span className="shrink-0">{r.label}</span>
								{/* The hint gives way first, so the count and percent
							    columns line up on every row. */}
								<span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
									{r.hint}
								</span>
								<span className="w-12 shrink-0 text-right font-medium tabular-nums">
									{n.toLocaleString()}
								</span>
								<span className="w-10 shrink-0 text-right text-muted-foreground tabular-nums">
									{Math.round((n / total) * 100)}%
								</span>
							</button>
						</li>
					);
				})}
			</ul>
			<TaskBreakdownDialog
				open={opened !== null}
				onOpenChange={(o) => {
					if (!o) setOpened(null);
				}}
				title={row ? row.label : "Finished tasks"}
				description={
					row
						? `${plural(counts[row.key], "task")} ${when}: ${row.hint.replace(/…$/, "")}.`
						: `${plural(total, "task")} finished ${when}, by outcome.`
				}
				groups={groups}
			/>
		</div>
	);
}
