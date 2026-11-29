import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { KpiFooterStat } from "#/components/overview/kpi-tile";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "#/components/ui/dialog";
import { useBigScreen } from "#/lib/big-screen";
import { daysBetween, plural } from "#/lib/format";

type OverdueTask = {
	id: string;
	name: string;
	url: string;
	status: string;
	statusColor: string | null;
	list: string;
	due: string;
};

// Listed under the count; the dialog has the rest.
const SHOWN = 3;
const DETAIL = "Open, past due, not waiting on others";

// The Overdue count under the Completed tile, with the longest-overdue tasks
// beneath it. Clicking the count opens every overdue task, except in big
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
			<OverdueRows tasks={tasks.slice(0, SHOWN)} today={today} />
			{canOpen && (
				<Dialog open={open} onOpenChange={setOpen}>
					<DialogContent className="top-[5%] max-h-[90dvh] translate-y-0 overflow-y-auto sm:top-[10%] md:max-w-xl">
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
						<OverdueRows tasks={tasks} today={today} />
					</DialogContent>
				</Dialog>
			)}
		</div>
	);
}

// Each task opens in ClickUp.
function OverdueRows({
	tasks,
	today,
}: {
	tasks: OverdueTask[];
	today: string;
}) {
	if (tasks.length === 0) return null;
	return (
		<ul className="grid grid-cols-1 gap-1.5">
			{tasks.map((t) => (
				<li key={t.id} className="flex items-center gap-2 text-sm">
					<span
						className="size-2 shrink-0 rounded-full bg-muted-foreground"
						style={t.statusColor ? { background: t.statusColor } : undefined}
						title={`Status: ${t.status}`}
						aria-hidden
					/>
					<div className="min-w-0 flex-1">
						<a
							href={t.url}
							target="_blank"
							rel="noreferrer"
							className="group inline-flex max-w-full items-center gap-1 hover:underline"
						>
							<span className="truncate">{t.name}</span>
							<ExternalLink
								className="size-3 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100"
								aria-hidden
							/>
						</a>
						<p className="truncate text-xs text-muted-foreground">{t.list}</p>
					</div>
					<span className="shrink-0 text-xs font-medium text-destructive tabular-nums">
						{plural(daysBetween(t.due, today), "day")} late
					</span>
				</li>
			))}
		</ul>
	);
}
