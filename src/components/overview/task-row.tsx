import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, ExternalLink, NotebookPen, Users } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { toast } from "sonner";
import { syncStatusKey } from "#/components/sync-status";
import { groupOf, STATUS_GROUPS } from "#/components/task-fields";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { useBigScreen } from "#/lib/big-screen";
import { getListStatuses, setTaskStatus } from "#/server/task-status";

// What a task row shows, from the overview stats.
export type RowTask = {
	id: string;
	name: string;
	url: string;
	status: string;
	statusColor: string | null;
	listId: string;
	category: {
		list: string;
		space: string | null;
		color: string | null;
	} | null;
	kind: "meeting" | "meetingNote" | null;
};

// Task types with their own icon in place of the status dot.
const KIND_MARKS = {
	meeting: { icon: Users, name: "Meeting" },
	meetingNote: { icon: NotebookPen, name: "Meeting note" },
};

// One task in an overview list: its status (a menu to change it), its name
// (opens its details), its list, and whatever the list puts at the end. In
// big screen view, which is for looking at, the name links to ClickUp
// instead and the status is just shown.
export function TaskRow({
	task,
	onOpen,
	end,
}: {
	task: RowTask;
	onOpen: (task: RowTask) => void;
	end?: ReactNode;
}) {
	const { on: bigScreen } = useBigScreen();
	return (
		<li className="flex items-center gap-2 text-sm">
			<StatusMark task={task} />
			{/* The name gives way before the category pill. */}
			<span className="flex min-w-0 flex-1 items-center gap-2">
				{bigScreen ? (
					<a
						href={task.url}
						target="_blank"
						rel="noreferrer"
						className="group inline-flex min-w-0 items-center gap-1 hover:underline"
					>
						<span className="truncate">{task.name}</span>
						<ExternalLink
							className="size-3 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100"
							aria-hidden
						/>
					</a>
				) : (
					<button
						type="button"
						onClick={() => onOpen(task)}
						className="min-w-0 truncate rounded-sm text-left hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
					>
						{task.name}
					</button>
				)}
				<CategoryPill task={task} />
			</span>
			{end}
		</li>
	);
}

// The task's ClickUp status, in its ClickUp color: a dot, or its type's icon
// (see KIND_MARKS). One fixed slot, so titles line up. Outside big screen view it
// opens a menu to move the task to another of its list's statuses.
function StatusMark({ task }: { task: RowTask }) {
	const { on: bigScreen } = useBigScreen();
	const [open, setOpen] = useState(false);
	const kind = task.kind ? KIND_MARKS[task.kind] : null;
	const label = kind
		? `${kind.name}, status: ${task.status}`
		: `Status: ${task.status}`;
	const mark = kind ? (
		<kind.icon
			className="size-3.5 text-muted-foreground"
			style={task.statusColor ? { color: task.statusColor } : undefined}
			aria-hidden
		/>
	) : (
		<span
			className="size-2 rounded-full bg-muted-foreground"
			style={task.statusColor ? { background: task.statusColor } : undefined}
		/>
	);

	if (bigScreen) {
		return (
			<span
				className="flex size-3.5 shrink-0 items-center justify-center"
				title={kind ? `${kind.name} · ${task.status}` : task.status}
				role="img"
				aria-label={label}
			>
				{mark}
			</span>
		);
	}
	return (
		<DropdownMenu open={open} onOpenChange={setOpen}>
			<DropdownMenuTrigger
				className="-m-1 flex size-5.5 shrink-0 items-center justify-center rounded-sm p-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
				aria-label={`${label}. Change status`}
				title={`${kind ? `${kind.name} · ` : ""}${task.status} · change status`}
			>
				{mark}
			</DropdownMenuTrigger>
			<DropdownMenuContent align="start" className="w-56">
				{open && <StatusOptions task={task} onDone={() => setOpen(false)} />}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

function StatusOptions({
	task,
	onDone,
}: {
	task: RowTask;
	onDone: () => void;
}) {
	const queryClient = useQueryClient();
	const setStatus = useServerFn(setTaskStatus);
	const { data, isError } = useQuery({
		queryKey: ["list-statuses", task.listId],
		queryFn: () => getListStatuses({ data: { listId: task.listId } }),
		staleTime: 10 * 60_000,
	});

	async function pick(status: string) {
		onDone();
		if (status.toLowerCase() === task.status.toLowerCase()) return;
		try {
			await setStatus({ data: { taskId: task.id, status } });
			toast.success(`${task.name} → ${status}`);
			// Every view that lists or counts tasks (Overview, Inbox...).
			void queryClient.invalidateQueries({
				predicate: (q) =>
					q.queryKey[0] !== syncStatusKey[0] && q.queryKey[0] !== "task-detail",
			});
		} catch (err) {
			toast.error(
				err instanceof Error ? err.message : "Couldn't change the status.",
			);
		}
	}

	return (
		<>
			<DropdownMenuLabel className="truncate">{task.name}</DropdownMenuLabel>
			<DropdownMenuSeparator />
			{isError ? (
				<DropdownMenuItem disabled>Couldn't load statuses</DropdownMenuItem>
			) : !data ? (
				<DropdownMenuItem disabled>Loading…</DropdownMenuItem>
			) : (
				STATUS_GROUPS.map((g) => {
					const items = data.filter((s) => groupOf(s.type) === g);
					if (!items.length) return null;
					return (
						<DropdownMenuGroup key={g.label}>
							<DropdownMenuLabel className="pt-2 pb-1 text-xs font-medium text-muted-foreground">
								{g.label}
							</DropdownMenuLabel>
							{items.map((s) => (
								<DropdownMenuItem key={s.name} onSelect={() => pick(s.name)}>
									<span
										className="size-2 shrink-0 rounded-full bg-muted-foreground"
										style={s.color ? { background: s.color } : undefined}
										aria-hidden
									/>
									<span className="truncate capitalize">{s.name}</span>
									{s.name.toLowerCase() === task.status.toLowerCase() && (
										<Check className="ml-auto" />
									)}
								</DropdownMenuItem>
							))}
						</DropdownMenuGroup>
					);
				})
			)}
		</>
	);
}

// The task's list, outlined in its space's color, so the kind of work reads
// at a glance. Hidden on phones, where the name needs the room.
function CategoryPill({ task }: { task: RowTask }) {
	const c = task.category;
	if (!c) return null;
	return (
		<span
			className="hidden max-w-40 shrink-0 items-center gap-1.5 rounded-full border px-2 py-px text-xs whitespace-nowrap text-muted-foreground sm:inline-flex"
			style={c.color ? { borderColor: c.color } : undefined}
			title={c.space ? `${c.space} › ${c.list}` : c.list}
		>
			<span
				className="size-1.5 shrink-0 rounded-full bg-muted-foreground"
				style={c.color ? { background: c.color } : undefined}
				aria-hidden
			/>
			<span className="truncate">{c.list}</span>
		</span>
	);
}
