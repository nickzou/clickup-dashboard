import { useState } from "react";
import { KpiFooterStat } from "#/components/overview/kpi-tile";
import { type RowTask, TaskRow } from "#/components/overview/task-row";
import { TaskDetailDialog } from "#/components/task-detail";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "#/components/ui/dialog";
import { useBigScreen } from "#/lib/big-screen";
import { daysBetween, plural } from "#/lib/format";

type OverdueTask = RowTask & { due: string };

// Listed under the count; the dialog has the rest.
const SHOWN = 3;
const DETAIL = "Open, past due, not waiting on others";

// The Overdue count under the completion rate tile, with the longest-overdue
// tasks beneath it. Clicking the count opens every overdue task, except in big
// screen view, which is for looking at.
export function OverdueFooter({
	tasks,
	today,
}: {
	// Longest overdue first.
	tasks: OverdueTask[];
	today: string;
}) {
	const { on: bigScreen } = useBigScreen();
	const [open, setOpen] = useState(false);
	const [editing, setEditing] = useState<RowTask | null>(null);
	const count = tasks.length;
	const canOpen = count > 0 && !bigScreen;
	return (
		<div className="grid grid-cols-1 gap-3">
			<KpiFooterStat
				label="Overdue"
				value={count.toLocaleString()}
				detail={DETAIL}
				tone={count > 0 ? "critical" : undefined}
				onClick={canOpen ? () => setOpen(true) : undefined}
			/>
			<OverdueRows
				tasks={tasks.slice(0, SHOWN)}
				today={today}
				onOpen={setEditing}
			/>
			{canOpen && (
				<Dialog open={open} onOpenChange={setOpen}>
					<DialogContent className="top-[5%] max-h-[90dvh] translate-y-0 overflow-y-auto sm:top-[10%] md:max-w-2xl lg:max-w-4xl">
						<DialogHeader>
							<DialogTitle>
								Overdue
								<span className="ml-2 font-normal text-muted-foreground tabular-nums">
									{count.toLocaleString()}
								</span>
							</DialogTitle>
							<DialogDescription>
								{DETAIL}. Longest overdue first.
							</DialogDescription>
						</DialogHeader>
						<OverdueRows tasks={tasks} today={today} onOpen={setEditing} />
					</DialogContent>
				</Dialog>
			)}
			{!bigScreen && (
				<TaskDetailDialog task={editing} onClose={() => setEditing(null)} />
			)}
		</div>
	);
}

function OverdueRows({
	tasks,
	today,
	onOpen,
}: {
	tasks: OverdueTask[];
	today: string;
	onOpen: (task: RowTask) => void;
}) {
	if (tasks.length === 0) return null;
	return (
		<ul className="grid grid-cols-1 gap-1.5">
			{tasks.map((t) => (
				<TaskRow
					key={t.id}
					task={t}
					onOpen={onOpen}
					end={
						<span className="shrink-0 text-xs font-medium text-destructive tabular-nums">
							{plural(daysBetween(t.due, today), "day")} late
						</span>
					}
				/>
			))}
		</ul>
	);
}
