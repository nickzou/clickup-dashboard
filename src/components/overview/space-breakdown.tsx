import { ChevronRight, Folder } from "lucide-react";
import { Fragment, type ReactNode, useState } from "react";
import {
	TaskBreakdownDialog,
	type TaskGroup,
	TaskGroupsPreview,
} from "#/components/overview/task-breakdown";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "#/components/ui/tooltip";
import { useCanHover } from "#/hooks/use-can-hover";
import { useCollapsed } from "#/hooks/use-collapsed";
import { useBigScreen } from "#/lib/big-screen";
import { plural } from "#/lib/format";
import { cn } from "#/lib/utils";

type Due = {
	done: number;
	notDone: number;
	putOff: number;
	open: number;
	total: number;
	// Of the total, those due today as the day began: the completion rate's
	// base. The rest were added or moved in during the day.
	planned: number;
	// Waiting on someone else: noted, never part of the count.
	waiting: number;
};

type DueTask = {
	id: string;
	name: string;
	part: "done" | "putOff" | "notDone" | "open" | "waiting";
};

type RangeTask = {
	id: string;
	name: string;
	outcome: "completed" | "partial" | "notDone" | "putOff" | "open";
	// Done but not on the day's plan: points outside the rate's base.
	bonus?: boolean;
};

type Row = {
	id: string;
	name: string;
	count: number;
	// Today only: tasks due today by state, and the tasks themselves.
	due?: Due;
	tasks?: DueTask[];
	// Other ranges, lists only: the finished tasks behind the points.
	inRange?: RangeTask[];
	// Other ranges: the completion rate's base, as the tile's. Points over
	// it is the row's rate.
	base?: number;
};

// Off Today, a bar's tasks: what scored, then below it what didn't.
const RANGE_PARTS = [
	{ key: "completed", label: "Completed", color: "var(--outcome-completed)" },
	{ key: "partial", label: "Partial", color: "var(--outcome-partial)" },
	{
		key: "bonus",
		label: "Bonus (not planned)",
		color: "var(--outcome-completed)",
	},
	{
		key: "putOff",
		label: "Put off",
		color: "var(--outcome-put-off)",
		section: "Didn't get done",
	},
	{
		key: "notDone",
		label: "Not done",
		color: "var(--outcome-not-done)",
		section: "Didn't get done",
	},
	{ key: "open", label: "Still open", color: null, section: "Didn't get done" },
] as const;

const DUE_PARTS = [
	{ key: "done", label: "Done", color: "var(--outcome-completed)" },
	{ key: "putOff", label: "Put off", color: "var(--outcome-put-off)" },
	{ key: "notDone", label: "Not done", color: "var(--outcome-not-done)" },
] as const;

// A space's row holds its lists, a folder's row its own.
type Child = Row & { lists?: Row[] };

// Completed tasks per space, each followed by its lists and folders, a
// folder's row summing its lists below it. Every row carries its value, so
// there's no axis or tooltip to hunt through.
//
// Off Today each row has two bars: its share of the range's points and its
// completion rate. On Today rows carry due-today counts instead, and the bar
// becomes that row's own progress: done, not done, and the empty track for
// what's still open.
//
// Hovering a bar previews its tasks and clicking it opens them all (except
// in big screen view, which is for looking at): on Today the tasks due, on
// other ranges the finished ones that scored its points.
export function SpaceBreakdown({
	rows,
	spaces,
}: {
	rows: (Row & { children: Child[] })[];
	// Every space by name: fixes each one's color, whatever its rank.
	spaces: { id: string; name: string }[];
}) {
	const { on: bigScreen } = useBigScreen();
	const [openId, setOpenId] = useState<string | null>(null);
	const progress = rows.some((r) => r.due);
	const max = Math.max(1, ...rows.map((r) => r.count));
	// Off Today: each row's share of all points in the range, and each
	// space's color in the strip above the rows: by name, then any space
	// not in the list (the Inbox) after them, so none is ever gray.
	const grand = progress ? undefined : rows.reduce((n, r) => n + r.count, 0);
	const colorOrder = [
		...spaces.map((s) => s.id),
		...rows
			.filter((r) => !spaces.some((s) => s.id === r.id))
			.sort((a, b) => a.name.localeCompare(b.name))
			.map((r) => r.id),
	];
	const colorOf = (id: string) =>
		`var(--space-${(colorOrder.indexOf(id) % SPACE_COLORS) + 1})`;
	// On Today, a total row sums every space so the day's size reads at once.
	const total: Row | null = progress
		? {
				id: "total",
				name: "All tasks",
				count: rows.reduce((n, r) => n + r.count, 0),
				due: rows.reduce<Due>(
					(acc, r) => ({
						done: acc.done + (r.due?.done ?? 0),
						notDone: acc.notDone + (r.due?.notDone ?? 0),
						putOff: acc.putOff + (r.due?.putOff ?? 0),
						open: acc.open + (r.due?.open ?? 0),
						total: acc.total + (r.due?.total ?? 0),
						planned: acc.planned + (r.due?.planned ?? 0),
						waiting: acc.waiting + (r.due?.waiting ?? 0),
					}),
					{
						done: 0,
						notDone: 0,
						putOff: 0,
						open: 0,
						total: 0,
						planned: 0,
						waiting: 0,
					},
				),
				tasks: rows.flatMap((r) => r.tasks ?? []),
			}
		: null;
	// Looked up by id so an open dialog follows refreshed data.
	const children = rows.flatMap((r) => r.children);
	const opened = [
		total,
		...rows,
		...children,
		...children.flatMap((c) => c.lists ?? []),
	].find((r) => r && r.id === openId);
	const onOpen = bigScreen ? undefined : (row: Row) => setOpenId(row.id);
	// Off Today only lists carry their done tasks; folders and spaces sum them.
	const doneById = new Map<string, RangeTask[]>();
	if (!progress) {
		for (const space of rows) {
			const spaceDone: RangeTask[] = [];
			for (const child of space.children) {
				const childDone = child.lists
					? child.lists.flatMap((l) => {
							doneById.set(l.id, l.inRange ?? []);
							return l.inRange ?? [];
						})
					: (child.inRange ?? []);
				doneById.set(child.id, childDone);
				spaceDone.push(...childDone);
			}
			doneById.set(space.id, spaceDone);
		}
	}
	const groupsOf = (row: Row) =>
		row.due ? dueGroups(row) : doneGroups(doneById.get(row.id) ?? []);
	const lineOf = (row: Row) =>
		row.due ? (
			dueLine(row.due)
		) : (
			<>
				{doneLine(row.count, doneById.get(row.id) ?? [])}
				{rateLine(row)}
			</>
		);
	// Spaces and folders with rows under them fold away; the choice is saved.
	const { collapsed, toggle, setAll } = useCollapsed();
	const foldable = [
		...rows.filter((r) => r.children.length > 0),
		...children.filter((c) => c.lists && c.lists.length > 0),
	].map((r) => r.id);
	const allFolded = foldable.every((id) => collapsed.has(id));
	// A chevron column only where some row at that level has one.
	const spaceSlot = rows.some((r) => r.children.length > 0);
	return (
		<div className="grid grid-cols-1 gap-4">
			{(progress || foldable.length > 0) && (
				<div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
					{progress && <Legend />}
					{foldable.length > 0 && (
						<button
							type="button"
							onClick={() => setAll(foldable, !allFolded)}
							className="ml-auto cursor-pointer text-xs text-muted-foreground hover:text-foreground focus-visible:underline focus-visible:outline-hidden"
						>
							{allFolded ? "Expand all" : "Collapse all"}
						</button>
					)}
				</div>
			)}
			{!progress && grand !== undefined && grand > 0 && rows.length > 1 && (
				<ShareStrip
					segments={rows.map((r) => ({
						row: r,
						color: colorOf(r.id),
						groups: groupsOf(r),
					}))}
					grand={grand}
					onOpen={onOpen}
				/>
			)}
			{total && (
				<div className="border-b pb-4 font-semibold">
					<BarRow
						row={total}
						groups={groupsOf(total)}
						max={max}
						onOpen={onOpen}
					/>
				</div>
			)}
			<ul className="grid grid-cols-1 gap-4">
				{rows.map((space) => {
					const open = space.children.length > 0 && !collapsed.has(space.id);
					const childSlot = space.children.some(
						(c) => c.lists && c.lists.length > 0,
					);
					return (
						<li key={space.id} className="grid grid-cols-1 gap-2">
							<Foldable
								slot={spaceSlot}
								row={space}
								rowsUnder={space.children.length}
								open={open}
								onToggle={toggle}
							>
								<BarRow
									row={space}
									groups={groupsOf(space)}
									max={max}
									grand={grand}
									color={progress ? undefined : colorOf(space.id)}
									barColor={colorOf(space.id)}
									onOpen={onOpen}
								/>
							</Foldable>
							{open && (
								<ul
									id={`rows-${space.id}`}
									className={cn(
										"grid gap-2 border-l pl-3",
										spaceSlot ? "ml-2.5" : "ml-1",
									)}
									aria-label={`Lists in ${space.name}`}
								>
									{space.children.map((child) => {
										const lists = child.lists ?? [];
										const childOpen =
											lists.length > 0 && !collapsed.has(child.id);
										return (
											<li key={child.id} className="grid gap-2">
												<Foldable
													slot={childSlot}
													small
													row={child}
													rowsUnder={lists.length}
													open={childOpen}
													onToggle={toggle}
												>
													<BarRow
														row={child}
														groups={groupsOf(child)}
														max={max}
														grand={grand}
														barColor={colorOf(space.id)}
														nested
														folder={!!child.lists}
														onOpen={onOpen}
													/>
												</Foldable>
												{childOpen && (
													<ul
														id={`rows-${child.id}`}
														className="ml-2 grid gap-2 border-l pl-3"
														aria-label={`Lists in ${child.name}`}
													>
														{lists.map((list) => (
															<li key={list.id}>
																<BarRow
																	row={list}
																	groups={groupsOf(list)}
																	max={max}
																	grand={grand}
																	barColor={colorOf(space.id)}
																	nested
																	onOpen={onOpen}
																/>
															</li>
														))}
													</ul>
												)}
											</li>
										);
									})}
								</ul>
							)}
						</li>
					);
				})}
			</ul>
			<TaskBreakdownDialog
				open={!!opened}
				onOpenChange={(o) => {
					if (!o) setOpenId(null);
				}}
				title={opened?.name ?? ""}
				description={opened ? lineOf(opened) : ""}
				groups={opened ? groupsOf(opened) : []}
			/>
		</div>
	);
}

function dueLine(due: Due) {
	const base =
		due.total > 0
			? `${due.done} of ${due.total} due today done (${Math.round((due.done / due.total) * 100)}%).`
			: "Nothing due today.";
	const added = due.total - due.planned;
	const plan =
		added > 0
			? ` ${due.planned} ${due.planned === 1 ? "was" : "were"} planned at midnight and ${added} added during the day: the completion rate is measured against the ${due.planned} only.`
			: "";
	const waiting = due.waiting > 0 ? " Waiting on others isn't counted." : "";
	return `${base}${plan}${waiting}`;
}

// A row's completion rate, as the tile's, off Today.
function rateOf(row: Row) {
	return row.base ? row.count / row.base : null;
}

function rateLine(row: Row) {
	const rate = rateOf(row);
	return rate === null ? null : (
		<>
			{` Rate ${Math.round(rate * 100)}% of ${row.base ?? 0} planned.`}
			{/* What "planned" means, on wider screens: on a phone it crowds
				    the dialog. */}
			<span className="hidden md:inline">
				{" "}
				Planned is due as the day began, started and finished early, or in Work.
				Other work scores as a bonus.
			</span>
		</>
	);
}

function doneLine(points: number, tasks: RangeTask[]) {
	const completed = tasks.filter((t) => t.outcome === "completed").length;
	const partial = tasks.filter((t) => t.outcome === "partial").length;
	const base = `${points.toLocaleString()} ${points === 1 ? "point" : "points"} from ${plural(completed, "completed task")}`;
	return partial > 0
		? `${base} and ${partial} partial at half a point each.`
		: `${base}.`;
}

// A row's finished tasks that scored, completed first.
function doneGroups(tasks: RangeTask[]): TaskGroup[] {
	return RANGE_PARTS.map((p) => ({
		key: p.key,
		label: p.label,
		color: p.color,
		section: "section" in p ? p.section : undefined,
		// Bonus tasks under their own heading, whatever their outcome.
		tasks: tasks.filter((t) =>
			p.key === "bonus" ? t.bonus : !t.bonus && t.outcome === p.key,
		),
	}));
}

// A row's tasks due today, in the bar's order, then the open and waiting ones.
function dueGroups(row: Row): TaskGroup[] {
	const of = (part: DueTask["part"]) =>
		(row.tasks ?? []).filter((t) => t.part === part);
	const share = (n: number) =>
		row.due && row.due.total > 0
			? `${Math.round((n / row.due.total) * 100)}%`
			: undefined;
	return [
		...DUE_PARTS.map((p) => ({
			key: p.key,
			label: p.label,
			color: p.color,
			tasks: of(p.key),
			note: share(of(p.key).length),
		})),
		{
			key: "open",
			label: "Still open",
			color: null,
			tasks: of("open"),
			note: share(of("open").length),
		},
		{
			key: "waiting",
			label: "Waiting on others",
			color: null,
			tasks: of("waiting"),
		},
	];
}

function Legend() {
	return (
		<div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
			{DUE_PARTS.map((p) => (
				<span key={p.key} className="inline-flex items-center gap-1.5">
					<span
						className="size-2.5 rounded-full"
						style={{ background: p.color }}
						aria-hidden
					/>
					{p.label}
				</span>
			))}
			<span className="inline-flex items-center gap-1.5">
				<span className="size-2.5 rounded-full bg-muted" aria-hidden />
				Still open
			</span>
			<span>· bars show tasks due today</span>
		</div>
	);
}

// A row with a chevron to show or hide the rows under it. Rows with nothing
// under them keep an empty slot (when slot is set) so their bars line up.
function Foldable({
	slot,
	small = false,
	row,
	rowsUnder = 0,
	open = false,
	onToggle,
	children,
}: {
	slot: boolean;
	// A folder's chevron, sized to its smaller text.
	small?: boolean;
	row?: Row;
	rowsUnder?: number;
	open?: boolean;
	onToggle?: (id: string) => void;
	children: ReactNode;
}) {
	if (!slot) return children;
	const size = small ? "size-4" : "size-5";
	return (
		<div className="flex items-start gap-2">
			{row && rowsUnder > 0 && onToggle ? (
				<button
					type="button"
					onClick={() => onToggle(row.id)}
					aria-expanded={open}
					aria-controls={open ? `rows-${row.id}` : undefined}
					aria-label={`${open ? "Hide" : "Show"} ${rowsUnder} ${rowsUnder === 1 ? "row" : "rows"} in ${row.name}`}
					title={open ? "Hide" : `Show ${rowsUnder} more`}
					className={cn(
						size,
						"flex shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
					)}
				>
					<ChevronRight
						className={cn(
							small ? "size-3" : "size-3.5",
							"transition-transform",
							open && "rotate-90",
						)}
					/>
				</button>
			) : (
				<span className={cn(size, "shrink-0")} aria-hidden />
			)}
			<div className="min-w-0 flex-1">{children}</div>
		</div>
	);
}

// A bar with its tasks behind it previews them on hover and opens them on
// click, when onOpen is given.
function BarRow({
	row,
	groups,
	max,
	grand,
	color,
	barColor,
	nested = false,
	folder = false,
	onOpen,
}: {
	row: Row;
	// The tasks behind the bar, previewed on hover.
	groups: TaskGroup[];
	max: number;
	// All points in the range, for the row's share. Off Today only.
	grand?: number;
	// A space's color in the share strip, shown as a swatch.
	color?: string;
	// Off Today: the share bar's color, its space's.
	barColor?: string;
	nested?: boolean;
	// A folder's row: marked with an icon, its lists below it.
	folder?: boolean;
	onOpen?: (row: Row) => void;
}) {
	const canHover = useCanHover();
	const bar = (
		<BarRowContent
			row={row}
			max={max}
			grand={grand}
			color={color}
			barColor={barColor}
			nested={nested}
			folder={folder}
		/>
	);
	if (!onOpen || !groups.some((g) => g.tasks.length > 0)) return bar;
	const button = (
		<button
			type="button"
			onClick={() => onOpen(row)}
			className="-m-1.5 block w-[calc(100%+0.75rem)] group cursor-pointer rounded-md p-1.5 text-left hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
		>
			{bar}
		</button>
	);
	// On touch screens a tap opens the tasks straight away, with no preview.
	if (!canHover) return button;
	return (
		<Tooltip>
			<TooltipTrigger asChild>{button}</TooltipTrigger>
			<TooltipContent
				side="top"
				align="start"
				// Card-colored like the chart's tooltip; the arrow would stay dark.
				className="border border-border/50 bg-background px-2.5 py-1.5 text-foreground shadow-xl [&_svg]:hidden"
			>
				<TaskGroupsPreview
					title={row.name}
					groups={groups}
					hint="Click for every task."
				/>
			</TooltipContent>
		</Tooltip>
	);
}

// The palette's size. Past it colors repeat rather than fall back to gray.
const SPACE_COLORS = 8;

function shareText(share: number) {
	if (share > 0 && share < 0.005) return "<1%";
	return `${Math.round(share * 100)}%`;
}

// The range's points split by space in one bar, biggest first, so the whole
// reads at once. Like the rows, a segment previews its tasks on hover and
// opens them on click.
function ShareStrip({
	segments,
	grand,
	onOpen,
}: {
	segments: { row: Row; color: string; groups: TaskGroup[] }[];
	grand: number;
	onOpen?: (row: Row) => void;
}) {
	const canHover = useCanHover();
	const shown = segments.filter((s) => s.row.count > 0);
	return (
		<div className="flex w-full gap-0.5">
			{shown.map(({ row, color, groups }, i) => {
				const rate = rateOf(row);
				const label = `${row.name}: ${plural(row.count, "point")}, ${shareText(row.count / grand)} share${rate === null ? "" : `, ${Math.round(rate * 100)}% done`}`;
				const clickable = !!onOpen && groups.some((g) => g.tasks.length > 0);
				const style = { flex: `${row.count} 1 0`, minWidth: 3 };
				const bar = (
					<span
						className={cn(
							"block h-3 transition-opacity group-hover:opacity-75",
							i === 0 && "rounded-l-full",
							i === shown.length - 1 && "rounded-r-full",
						)}
						style={{ background: color }}
					/>
				);
				// A padded hit target, taller than the bar it holds.
				const segment = clickable ? (
					<button
						type="button"
						onClick={() => onOpen(row)}
						aria-label={label}
						className="group block cursor-pointer py-1 focus-visible:outline-hidden focus-visible:[&>span]:ring-2 focus-visible:[&>span]:ring-ring"
						style={style}
					>
						{bar}
					</button>
				) : (
					<div
						className="group py-1"
						style={style}
						role="img"
						aria-label={label}
					>
						{bar}
					</div>
				);
				if (!canHover) return <Fragment key={row.id}>{segment}</Fragment>;
				return (
					<Tooltip key={row.id}>
						<TooltipTrigger asChild>{segment}</TooltipTrigger>
						<TooltipContent
							side="top"
							className="border border-border/50 bg-background px-2.5 py-1.5 text-foreground shadow-xl [&_svg]:hidden"
						>
							<div className="flex items-center gap-1.5 font-medium">
								<span
									className="size-2 rounded-full"
									style={{ background: color }}
									aria-hidden
								/>
								{row.name}
							</div>
							<div className="text-muted-foreground tabular-nums">
								{plural(row.count, "point")} · {shareText(row.count / grand)}{" "}
								share
								{rate !== null && ` · ${Math.round(rate * 100)}% done`}
							</div>
							{clickable && (
								<div className="mt-1 text-muted-foreground">
									Click for every task.
								</div>
							)}
						</TooltipContent>
					</Tooltip>
				);
			})}
		</div>
	);
}

// A bar's empty track. Darker while its clickable row is hovered, so it
// still stands out from the row's hover background.
const TRACK = "bg-muted group-hover:bg-foreground/10";

function BarRowContent({
	row,
	max,
	grand,
	color,
	barColor,
	nested,
	folder,
}: {
	row: Row;
	max: number;
	grand?: number;
	color?: string;
	barColor?: string;
	nested: boolean;
	folder: boolean;
}) {
	// A folder sits between its space and its lists.
	const height = folder ? "h-2" : nested ? "h-1.5" : "h-2.5";
	return (
		<div className="grid grid-cols-1 gap-1">
			<div
				className={cn(
					"flex items-baseline gap-2",
					folder
						? "text-xs font-medium"
						: nested
							? "text-xs text-muted-foreground"
							: "text-sm",
				)}
			>
				<span className="flex min-w-0 items-center gap-1">
					{color && (
						<span
							className="mr-0.5 size-2 shrink-0 rounded-full"
							style={{ background: color }}
							aria-hidden
						/>
					)}
					{folder && (
						<Folder
							className="size-3 shrink-0 text-muted-foreground"
							aria-label="Folder"
						/>
					)}
					<span className="truncate">{row.name}</span>
				</span>
				<span className="ml-auto flex shrink-0 items-baseline gap-2">
					{row.due && (
						<span className="text-xs text-muted-foreground tabular-nums">
							{row.due.total > 0
								? `${row.due.done}/${row.due.total} due · ${Math.round((row.due.done / row.due.total) * 100)}%`
								: "nothing due today"}
							{row.due.total > row.due.planned &&
								` · ${row.due.total - row.due.planned} added today`}
							{row.due.waiting > 0 && ` · ${row.due.waiting} waiting`}
						</span>
					)}
					<span className="font-medium tabular-nums">
						{row.count.toLocaleString()}
					</span>
				</span>
			</div>
			{row.due ? (
				row.due.total > 0 && <ProgressBar due={row.due} height={height} />
			) : grand !== undefined && grand > 0 ? (
				<ShareAndRate
					row={row}
					grand={grand}
					color={barColor ?? "var(--chart-1)"}
					height={folder ? "h-1.5" : nested ? "h-1" : "h-2"}
					nested={nested}
				/>
			) : (
				<div className={cn(height, "rounded-full", TRACK)}>
					<div
						className={cn(
							"h-full rounded-full",
							nested ? "bg-chart-1/60" : "bg-chart-1",
						)}
						style={{ width: `${(row.count / max) * 100}%` }}
					/>
				</div>
			)}
		</div>
	);
}

// Off Today, two bars close together, each labeled: the row's share of all
// points in the range, in its space's color, and how much of its own work
// got done, its completion rate.
// Light diagonal stripes over the completed color: more done than planned.
const OVER_PLAN =
	"repeating-linear-gradient(-45deg, transparent 0 3px, rgb(255 255 255 / 0.4) 3px 5px), var(--outcome-completed)";

function ShareAndRate({
	row,
	grand,
	color,
	height,
	nested,
}: {
	row: Row;
	grand: number;
	color: string;
	height: string;
	nested: boolean;
}) {
	const share = row.count / grand;
	const rate = rateOf(row);
	// Past 100% (bonus work beyond the plan) the bar stays full width and
	// takes on stripes.
	const over = rate !== null && rate > 1;
	const bars = [
		{ key: "share", width: share, color, label: `${shareText(share)} share` },
		{
			key: "done",
			width: Math.min(rate ?? 0, 1),
			color: over ? OVER_PLAN : "var(--outcome-completed)",
			label: rate === null ? "nothing due" : `${Math.round(rate * 100)}% done`,
			title: over ? "Over 100%: bonus work beyond the plan" : undefined,
		},
	];
	return (
		<div className="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-0.5">
			{bars.map((b) => (
				<Fragment key={b.key}>
					<div className={cn(height, "rounded-full", TRACK)}>
						<div
							className={cn("h-full rounded-full", nested && "opacity-70")}
							style={{ width: `${b.width * 100}%`, background: b.color }}
							title={"title" in b ? b.title : undefined}
						/>
					</div>
					<span className="w-[4.75rem] text-[11px] leading-3 text-muted-foreground tabular-nums">
						{b.label}
					</span>
				</Fragment>
			))}
		</div>
	);
}

function ProgressBar({ due, height }: { due: Due; height: string }) {
	return (
		<div
			className={cn(height, "flex gap-0.5 overflow-hidden rounded-full", TRACK)}
			role="img"
			aria-label={`${due.done} done, ${due.putOff} put off, ${due.notDone} not done, ${due.open} still open, of ${due.total} due today`}
		>
			{DUE_PARTS.map(
				(p) =>
					due[p.key] > 0 && (
						<div
							key={p.key}
							className="h-full"
							style={{
								width: `${(due[p.key] / due.total) * 100}%`,
								background: p.color,
							}}
							title={`${p.label}: ${due[p.key]}`}
						/>
					),
			)}
		</div>
	);
}
