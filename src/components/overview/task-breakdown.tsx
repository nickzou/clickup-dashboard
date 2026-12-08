import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { type RowTask, TaskRow } from "#/components/overview/task-row";
import { TimePill } from "#/components/overview/upcoming-list";
import { TaskDetailDialog, TaskDetailPanel } from "#/components/task-detail";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "#/components/ui/dialog";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from "#/components/ui/sheet";
import { useWide } from "#/hooks/use-wide";
import { cn } from "#/lib/utils";
import { getTaskRows } from "#/server/stats";

// The tasks behind one part of a bar (an outcome, still open...), in its
// color. A null color is the bar's empty track: drawn as a dashed swatch.
export type TaskGroup = {
	key: string;
	label: string;
	color: string | null;
	tasks: { id: string; name: string }[];
	// Shown after the count, e.g. its share of the bar.
	note?: string;
	// Groups with a section sit below the rest under its heading, e.g.
	// what didn't get done under what did.
	section?: string;
};

// The groups with the heading to show before each, where a section starts.
function withSections(groups: TaskGroup[]) {
	return groups.map((g, i) => ({
		group: g,
		heading:
			g.section && g.section !== groups[i - 1]?.section ? g.section : null,
		// No rule above a heading that opens the list.
		first: i === 0,
	}));
}

// React keys for a group's tasks. The same task can sit in a group twice
// (put off on two days of one week), so repeats get a suffix.
function keyed<T extends { id: string }>(list: T[]) {
	const seen = new Map<string, number>();
	return list.map((t) => {
		const n = seen.get(t.id) ?? 0;
		seen.set(t.id, n + 1);
		return { ...t, key: n ? `${t.id}:${n}` : t.id };
	});
}

function Swatch({ color }: { color: string | null }) {
	return (
		<span
			className={cn(
				"size-2.5 shrink-0 rounded-[2px]",
				color === null && "border border-dashed border-muted-foreground",
			)}
			style={color ? { background: color } : undefined}
			aria-hidden
		/>
	);
}

function GroupHeading({ group }: { group: TaskGroup }) {
	return (
		<div className="flex items-center gap-2">
			<Swatch color={group.color} />
			<span className="flex-1 text-muted-foreground">{group.label}</span>
			<span className="font-mono font-medium text-foreground tabular-nums">
				{group.tasks.length.toLocaleString()}
				{group.note && (
					<span className="ml-1.5 text-muted-foreground">{group.note}</span>
				)}
			</span>
		</div>
	);
}

// Names listed per group in a hover preview before the rest are summed up.
const PREVIEW_TASKS = 5;

// A bar's groups and a few of each one's task names: the hover preview.
export function TaskGroupsPreview({
	title,
	groups,
	hint,
}: {
	title: ReactNode;
	groups: TaskGroup[];
	// A last line, e.g. that clicking opens the rest.
	hint?: string;
}) {
	const shown = groups.filter((g) => g.tasks.length > 0);
	return (
		<div className="grid w-64 max-w-[80vw] gap-2 text-xs">
			<div className="font-medium">{title}</div>
			{withSections(shown).map(({ group: g, heading, first }) => {
				const more = g.tasks.length - PREVIEW_TASKS;
				return (
					<div key={g.key} className="grid gap-1">
						{heading && (
							<div
								className={cn("font-medium", !first && "mt-1 border-t pt-2")}
							>
								{heading}
							</div>
						)}
						<GroupHeading group={g} />
						<ul className="grid gap-0.5 pl-4.5">
							{keyed(g.tasks.slice(0, PREVIEW_TASKS)).map((t) => (
								<li key={t.key} className="truncate">
									{t.name}
								</li>
							))}
							{more > 0 && (
								<li className="text-muted-foreground">+{more} more</li>
							)}
						</ul>
					</div>
				);
			})}
			{hint && shown.length > 0 && (
				<p className="text-muted-foreground">{hint}</p>
			)}
		</div>
	);
}

// Every task behind a bar, by group, as task rows in the order they happen
// in a day: change a status from the dot, open a task from its name. Rows load when the dialog opens; names
// stand in until then. On wider screens the list is a drawer from the right
// and a task opens in a dialog over it. On narrow ones the list is a dialog,
// and an opened task takes its place, with a way back, rather than stacking
// a second dialog on top.
export function TaskBreakdownDialog({
	open,
	onOpenChange,
	title,
	description,
	groups,
	keepOrder = false,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: ReactNode;
	description: ReactNode;
	groups: TaskGroup[];
	// The groups' tasks are already in the order to show (oldest first,
	// say), not to be put in day order.
	keepOrder?: boolean;
}) {
	const fetchRows = useServerFn(getTaskRows);
	const [editing, setEditing] = useState<RowTask | null>(null);
	// Where the list was scrolled when a task opened, to return to.
	const content = useRef<HTMLDivElement>(null);
	const listScroll = useRef(0);
	const openTask = (task: RowTask) => {
		listScroll.current = content.current?.scrollTop ?? 0;
		setEditing(task);
	};
	useLayoutEffect(() => {
		if (!content.current) return;
		content.current.scrollTop = editing ? 0 : listScroll.current;
	}, [editing]);
	const ids = groups.flatMap((g) => g.tasks.map((t) => t.id));
	const { data: rows } = useQuery({
		// Under "overview": a status change refreshes these with the rest.
		queryKey: ["overview", "task-rows", ids],
		queryFn: () => fetchRows({ data: { ids } }),
		enabled: open && ids.length > 0,
		placeholderData: (previous) => previous,
	});
	const byId = new Map(rows?.map((r) => [r.id, r]));
	// Rows come back in the order they happen in a day (Time of Day, then
	// time); each group follows it once they've loaded.
	const position = new Map(rows?.map((r, i) => [r.id, i]));
	const inDayOrder = (list: TaskGroup["tasks"]) =>
		rows && !keepOrder
			? [...list].sort(
					(a, b) =>
						(position.get(a.id) ?? Infinity) - (position.get(b.id) ?? Infinity),
				)
			: list;
	const shown = groups.filter((g) => g.tasks.length > 0);
	const list = (
		<>
			{shown.length === 0 ? (
				<p className="text-sm text-muted-foreground">Nothing here.</p>
			) : (
				<div className="grid gap-5">
					{withSections(shown).map(({ group: g, heading, first }) => (
						<section key={g.key} className="grid gap-2 text-sm">
							{heading && (
								<h3
									className={cn(
										"font-semibold",
										!first && "mt-2 border-t pt-5",
									)}
								>
									{heading}
								</h3>
							)}
							<GroupHeading group={g} />
							<ul className="grid grid-cols-1 gap-1.5">
								{keyed(inDayOrder(g.tasks)).map((t) => {
									const row = byId.get(t.id);
									return row ? (
										<TaskRow
											key={t.key}
											task={row}
											onOpen={openTask}
											end={<TimePill task={row} />}
										/>
									) : (
										<li key={t.key} className="truncate pl-5">
											{t.name}
										</li>
									);
								})}
							</ul>
						</section>
					))}
				</div>
			)}
		</>
	);
	const wide = useWide();
	if (wide) {
		return (
			<>
				<Sheet
					open={open}
					onOpenChange={(o) => {
						if (!o) setEditing(null);
						onOpenChange(o);
					}}
				>
					<SheetContent
						side="right"
						className="w-full gap-0 overflow-y-auto sm:max-w-xl lg:max-w-2xl"
					>
						<SheetHeader className="p-6 pr-12">
							<SheetTitle>{title}</SheetTitle>
							<SheetDescription>{description}</SheetDescription>
						</SheetHeader>
						<div className="px-6 pb-6">{list}</div>
					</SheetContent>
				</Sheet>
				<TaskDetailDialog task={editing} onClose={() => setEditing(null)} />
			</>
		);
	}
	return (
		<Dialog
			open={open}
			onOpenChange={(o) => {
				// Closing from a task closes the list too.
				if (!o) setEditing(null);
				onOpenChange(o);
			}}
		>
			<DialogContent
				ref={content}
				className="max-h-[90dvh] overflow-y-auto md:max-w-2xl lg:max-w-4xl"
				// Escape from a task goes back to the list.
				onEscapeKeyDown={(e) => {
					if (editing) {
						e.preventDefault();
						setEditing(null);
					}
				}}
			>
				{editing ? (
					<div className="grid gap-3">
						<button
							type="button"
							onClick={() => setEditing(null)}
							className="-ml-1 inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-sm px-1 text-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
						>
							<ArrowLeft className="size-4" />
							Back to {title}
						</button>
						<TaskDetailPanel task={editing} onClose={() => setEditing(null)} />
					</div>
				) : (
					<>
						<DialogHeader>
							<DialogTitle>{title}</DialogTitle>
							<DialogDescription>{description}</DialogDescription>
						</DialogHeader>
						{list}
					</>
				)}
			</DialogContent>
		</Dialog>
	);
}
