import { ExternalLink } from "lucide-react";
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

// The longest-overdue tasks, under the Overdue count. Each opens in ClickUp.
export function OverdueList({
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
