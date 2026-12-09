import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { type RowTask, TaskRow } from "#/components/overview/task-row";
import { syncStatusKey } from "#/components/sync-status";
import { TaskDetailDialog } from "#/components/task-detail";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { useBigScreen } from "#/lib/big-screen";
import { getTimeOfDayOptions, updateTask } from "#/server/task-edit";

type UpcomingTask = RowTask & {
	timeOfDay: {
		id: string | null;
		name: string | null;
		color: string | null;
		order: number;
	} | null;
	time: string | null;
};

// Only the next few; the header has the full count.
const SHOWN = 6;

// Today's open tasks, already in order, grouped by Time of Day.
export function UpcomingList({ tasks }: { tasks: UpcomingTask[] }) {
	const { on: bigScreen } = useBigScreen();
	const [editing, setEditing] = useState<UpcomingTask | null>(null);
	if (tasks.length === 0) {
		return (
			<p className="text-sm text-muted-foreground">Nothing left for today.</p>
		);
	}
	// Grouped by option, in order. A group whose name isn't synced yet goes
	// without a heading.
	const groups: {
		key: string;
		name: string | null;
		color: string | null;
		items: UpcomingTask[];
	}[] = [];
	for (const t of tasks.slice(0, SHOWN)) {
		const key = String(t.timeOfDay?.order ?? "none");
		const group = groups.at(-1);
		if (group?.key === key) group.items.push(t);
		else
			groups.push({
				key,
				name: t.timeOfDay ? t.timeOfDay.name : "Anytime",
				color: t.timeOfDay?.color ?? null,
				items: [t],
			});
	}

	return (
		<div className="grid grid-cols-1 gap-3">
			{groups.map((g) => (
				// A rail in the Time of Day color runs down each group, so it
				// can't be mistaken for the round status dots on the tasks.
				<section
					key={g.key}
					className="grid grid-cols-1 gap-1.5 border-l-2 border-border pl-3"
					style={g.color ? { borderColor: g.color } : undefined}
				>
					{g.name && (
						<h3 className="flex items-center gap-2 text-xs font-medium text-muted-foreground uppercase">
							{g.name}
							<span className="tabular-nums">· {g.items.length}</span>
						</h3>
					)}
					<ul className="grid grid-cols-1 gap-1.5">
						{g.items.map((t) => (
							<TaskRow
								key={t.id}
								task={t}
								onOpen={() => setEditing(t)}
								end={<TimePill task={t} />}
							/>
						))}
					</ul>
				</section>
			))}
			{tasks.length > SHOWN && (
				<p className="text-xs text-muted-foreground">
					+{tasks.length - SHOWN} more later today
				</p>
			)}
			{!bigScreen && (
				<TaskDetailDialog task={editing} onClose={() => setEditing(null)} />
			)}
		</div>
	);
}

const PILL =
	"w-36 shrink-0 truncate rounded-md bg-muted px-2 py-0.5 text-center text-xs font-medium whitespace-nowrap text-muted-foreground tabular-nums";

// The time on the Time of Day option's color; without a time, the option's
// name. One fixed width, sized for the longest time range ("11:30 AM –
// 12:00 PM"), so the column lines up. Outside big screen view it opens a
// menu to move the task to another Time of Day.
export function TimePill({
	task,
}: {
	task: Pick<UpcomingTask, "id" | "name" | "time" | "timeOfDay">;
}) {
	const { on: bigScreen } = useBigScreen();
	const [open, setOpen] = useState(false);
	const label = task.time ?? task.timeOfDay?.name;
	if (!label) return null;
	const color = task.timeOfDay?.color;
	const style = color ? { background: color, color: inkOn(color) } : undefined;
	if (bigScreen) {
		return (
			<span className={PILL} style={style}>
				{label}
			</span>
		);
	}
	return (
		<DropdownMenu open={open} onOpenChange={setOpen}>
			<DropdownMenuTrigger
				className={`${PILL} cursor-pointer outline-none hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring`}
				style={style}
				aria-label={`Time of Day: ${task.timeOfDay?.name ?? "none"}. Change it`}
				title={`${task.timeOfDay?.name ?? label} · change Time of Day`}
			>
				{label}
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-56">
				{open && <TimeOfDayOptions task={task} onDone={() => setOpen(false)} />}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

function TimeOfDayOptions({
	task,
	onDone,
}: {
	task: Pick<UpcomingTask, "id" | "name" | "timeOfDay">;
	onDone: () => void;
}) {
	const queryClient = useQueryClient();
	const update = useServerFn(updateTask);
	const fetchOptions = useServerFn(getTimeOfDayOptions);
	const { data, isError } = useQuery({
		queryKey: ["time-of-day-options", task.id],
		queryFn: () => fetchOptions({ data: { taskId: task.id } }),
		staleTime: 10 * 60_000,
	});
	// The current option: by id, or by name on rows from before ids were kept.
	const current = data?.find((o) =>
		task.timeOfDay?.id
			? o.id === task.timeOfDay.id
			: o.name === task.timeOfDay?.name,
	);

	async function pick(option: { id: string; name: string } | null) {
		onDone();
		if ((option?.id ?? null) === (current?.id ?? null)) return;
		try {
			await update({
				data: { taskId: task.id, changes: { timeOfDay: option?.id ?? null } },
			});
			toast.success(`${task.name} → ${option?.name ?? "no Time of Day"}`);
			// Every view that lists or orders tasks by it.
			void queryClient.invalidateQueries({
				predicate: (q) =>
					q.queryKey[0] !== syncStatusKey[0] && q.queryKey[0] !== "task-detail",
			});
		} catch (err) {
			toast.error(
				err instanceof Error ? err.message : "Couldn't change the Time of Day.",
			);
		}
	}

	return (
		<>
			<DropdownMenuLabel className="truncate">{task.name}</DropdownMenuLabel>
			<DropdownMenuSeparator />
			{isError ? (
				<DropdownMenuItem disabled>Couldn't load the options</DropdownMenuItem>
			) : !data ? (
				<DropdownMenuItem disabled>Loading…</DropdownMenuItem>
			) : (
				<>
					{data.map((o) => (
						<DropdownMenuItem key={o.id} onSelect={() => pick(o)}>
							<span
								className="size-2 shrink-0 rounded-full bg-muted-foreground"
								style={o.color ? { background: o.color } : undefined}
								aria-hidden
							/>
							<span className="truncate">{o.name}</span>
							{o.id === current?.id && <Check className="ml-auto" />}
						</DropdownMenuItem>
					))}
					<DropdownMenuSeparator />
					<DropdownMenuItem onSelect={() => pick(null)}>
						<span className="size-2 shrink-0" aria-hidden />
						<span className="text-muted-foreground">None</span>
					</DropdownMenuItem>
				</>
			)}
		</>
	);
}

// Black or white, whichever reads better on the hex color.
function inkOn(hex: string) {
	const m = /^#?([0-9a-f]{6})$/i.exec(hex);
	if (!m) return undefined;
	const n = Number.parseInt(m[1], 16);
	const channel = (c: number) => {
		const v = c / 255;
		return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
	};
	const luminance =
		0.2126 * channel(n >> 16) +
		0.7152 * channel((n >> 8) & 255) +
		0.0722 * channel(n & 255);
	// Where black and white text have equal contrast.
	return luminance > 0.179 ? "#09090b" : "#ffffff";
}
