import { useState } from "react";
import {
	Bar,
	BarChart,
	type BarShapeProps,
	CartesianGrid,
	LabelList,
	type LabelProps,
	Rectangle,
	XAxis,
	YAxis,
} from "recharts";
import { BONUS_FILL } from "#/components/overview/outcome-breakdown";
import {
	TaskBreakdownDialog,
	type TaskGroup,
	TaskGroupsPreview,
} from "#/components/overview/task-breakdown";
import {
	type ChartConfig,
	ChartContainer,
	ChartTooltip,
} from "#/components/ui/chart";
import { useCanHover } from "#/hooks/use-can-hover";
import { useBigScreen } from "#/lib/big-screen";
import { formatLongDay, formatShortDay } from "#/lib/format";
import { cn } from "#/lib/utils";

type Point = {
	date: string;
	// On the plan; bonus is finished work that wasn't.
	completed: number;
	partial: number;
	bonus: number;
	putOff: number;
	notDone: number;
	// Due in the bucket and still open: not drawn, but part of the rate.
	open: number;
	// The bar's rate, as the tile's: points over the tasks on its days'
	// plans. Work that wasn't on the plan adds points only.
	points: number;
	base: number;
	// The tasks behind the counts, open ones included.
	tasks: {
		id: string;
		name: string;
		outcome: (typeof STACK)[number] | "open";
	}[];
};

// Bottom to top. Colors match the Outcomes card.
const STACK = ["completed", "partial", "bonus", "putOff", "notDone"] as const;

const config = {
	completed: { label: "Completed", color: "var(--outcome-completed)" },
	partial: { label: "Partial", color: "var(--outcome-partial)" },
	bonus: { label: "Bonus", color: "var(--outcome-completed)" },
	putOff: { label: "Put off", color: "var(--outcome-put-off)" },
	notDone: { label: "Not done", color: "var(--outcome-not-done)" },
} satisfies ChartConfig;

// Only the topmost non-empty segment of a stack gets the rounded data-end.
function topOf(p: Point) {
	return [...STACK].reverse().find((k) => p[k] > 0);
}

// Bonus is striped: drawn with the SVG pattern below, shown as a CSS
// gradient in the legend and task lists.
const BONUS_PATTERN = "completions-bonus";
const fillOf = (key: (typeof STACK)[number]) =>
	key === "bonus" ? `url(#${BONUS_PATTERN})` : `var(--color-${key})`;
const swatchOf = (key: (typeof STACK)[number]) =>
	key === "bonus" ? BONUS_FILL : config[key].color;

const total = (p: Point) => STACK.reduce((n, k) => n + p[k], 0);

// The bar's completion rate, worked out on the server like the tile's. Null
// when nothing was planned in it.
function rateOf(p: Point) {
	return p.base > 0 ? p.points / p.base : null;
}

const percent = (x: number) => `${Math.round(x * 100)}%`;

// Rates sit above the bars only while there's room for each.
const MAX_LABELED_BARS = 14;

// Defined once, so re-renders reuse the same shape renderers.
const SHAPES = Object.fromEntries(
	STACK.map((key) => [
		key,
		(props: BarShapeProps) => (
			<Rectangle
				{...props}
				radius={topOf(props.payload as Point) === key ? [4, 4, 0, 0] : 0}
			/>
		),
	]),
) as Record<
	(typeof STACK)[number],
	(props: BarShapeProps) => React.ReactElement
>;

export function CompletionsChart({
	data,
	bucket,
}: {
	data: Point[];
	bucket: "day" | "week";
}) {
	const labeled = data.length <= MAX_LABELED_BARS;
	// Clicking a bar opens its tasks, except in big screen view, which is for
	// looking at. Kept by date so the dialog follows refreshed data.
	const { on: bigScreen } = useBigScreen();
	// On touch screens a tap opens the bar straight away, with no preview.
	const canHover = useCanHover();
	const [openDate, setOpenDate] = useState<string | null>(null);
	const opened = data.find((p) => p.date === openDate);
	const open = (p: Point | undefined) => {
		if (!bigScreen && p && (total(p) > 0 || p.open > 0)) setOpenDate(p.date);
	};
	// Drawn by the topmost segment of each bar, above it.
	const rateLabel = (key: (typeof STACK)[number]) => (props: LabelProps) => {
		const p = data[Number(props.index)];
		const rate = p && topOf(p) === key ? rateOf(p) : null;
		if (rate === null) return null;
		const x = Number(props.x) + Number(props.width) / 2;
		return (
			<text
				x={x}
				y={Number(props.y) - 6}
				textAnchor="middle"
				className="fill-muted-foreground text-xs tabular-nums"
			>
				{percent(rate)}
			</text>
		);
	};
	return (
		<>
			<ChartContainer
				config={config}
				className={cn(
					"aspect-auto h-64 w-full",
					!bigScreen && "cursor-pointer",
				)}
			>
				{/* 100% stacks: each bar is that day's mix of outcomes. The tooltip
			    keeps the actual counts. */}
				<BarChart
					data={data}
					stackOffset="expand"
					// Bars with only open tasks draw no segment to click: the chart
					// opens those from the bar under the pointer. That's only known
					// once the pointer has moved over it, so not on touch screens.
					onClick={(state) => {
						const p = data[Number(state.activeIndex)];
						if (canHover && p && total(p) === 0) open(p);
					}}
					margin={{ top: labeled ? 22 : 8, right: 0, left: 0, bottom: 0 }}
				>
					<defs>
						<pattern
							id={BONUS_PATTERN}
							width={5}
							height={5}
							patternUnits="userSpaceOnUse"
							patternTransform="rotate(45)"
						>
							<rect width={5} height={5} fill="var(--outcome-completed)" />
							<rect x={3} width={2} height={5} fill="white" fillOpacity={0.4} />
						</pattern>
					</defs>
					<CartesianGrid vertical={false} />
					<XAxis
						dataKey="date"
						tickLine={false}
						axisLine={false}
						tickMargin={8}
						minTickGap={24}
						tickFormatter={formatShortDay}
					/>
					<YAxis
						tickLine={false}
						axisLine={false}
						domain={[0, 1]}
						ticks={[0, 0.25, 0.5, 0.75, 1]}
						tickFormatter={percent}
						width={40}
					/>
					{/* Kept on touch screens, drawing nothing: it tracks which bar
					    a tap lands on. */}
					<ChartTooltip
						cursor={canHover ? { fill: "var(--muted)", opacity: 0.6 } : false}
						// Tall lists may hang below the chart rather than squeeze.
						allowEscapeViewBox={{ y: true }}
						wrapperStyle={{ zIndex: 10 }}
						content={({ active, payload }) =>
							active && canHover ? (
								<BarTooltip
									point={payload?.[0]?.payload as Point | undefined}
									bucket={bucket}
									clickable={!bigScreen}
								/>
							) : null
						}
					/>
					{STACK.map((key) => (
						<Bar
							key={key}
							dataKey={key}
							stackId="outcomes"
							fill={fillOf(key)}
							maxBarSize={24}
							// A thin card-colored edge separates stacked segments.
							stroke="var(--card)"
							strokeWidth={1}
							shape={SHAPES[key]}
							// The grow-in animation kept restarting and left the bars undrawn.
							isAnimationActive={false}
							// The clicked segment's own bar: the chart's idea of the
							// active bar can still be the last one (after a dialog, or
							// on a tap).
							onClick={(item) => open(item.payload as Point)}
						>
							{labeled && <LabelList content={rateLabel(key)} />}
						</Bar>
					))}
				</BarChart>
			</ChartContainer>
			{/* Laid out below the chart rather than inside it: Recharts reserved
			    one line for it, so a legend wrapped onto two ran into the axis. */}
			<Legend />
			<TaskBreakdownDialog
				open={opened !== undefined}
				onOpenChange={(o) => {
					if (!o) setOpenDate(null);
				}}
				title={opened ? barTitle(opened, bucket) : ""}
				description={opened ? rateLine(opened) : ""}
				groups={opened ? groupsOf(opened) : []}
			/>
		</>
	);
}

// In stack order, bottom first.
function Legend() {
	return (
		<div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs">
			{STACK.map((key) => (
				<div key={key} className="flex items-center gap-1.5 whitespace-nowrap">
					<div
						className="h-2 w-2 shrink-0 rounded-[2px]"
						style={{ background: swatchOf(key) }}
					/>
					{config[key].label}
				</div>
			))}
		</div>
	);
}

function barTitle(p: Point, bucket: "day" | "week") {
	return bucket === "week"
		? `Week of ${formatShortDay(p.date)}`
		: formatLongDay(p.date);
}

function rateLine(p: Point) {
	const rate = rateOf(p);
	return rate === null ? (
		"Nothing finished or due."
	) : (
		<>
			{percent(rate)} of {p.base} planned.
			<PlanNote />
		</>
	);
}

// What "planned" means, on wider screens: on a phone it crowds the dialog.
function PlanNote() {
	return (
		<span className="hidden md:inline">
			{" "}
			Planned is due as the day began, started and finished early, or in Work.
			Other work scores as a bonus.
		</span>
	);
}

// A bar's tasks by outcome, bottom of the stack first, then the open ones.
function groupsOf(p: Point): TaskGroup[] {
	const of = (key: Point["tasks"][number]["outcome"]) =>
		p.tasks.filter((t) => t.outcome === key);
	return [
		...STACK.map((key) => ({
			key,
			label: config[key].label,
			color: swatchOf(key),
			tasks: of(key),
			note: percent(p[key] / Math.max(1, total(p))),
		})),
		{ key: "open", label: "Still open", color: null, tasks: of("open") },
	];
}

// A bar's day (or week), its rate, and each outcome's count, share and
// first few tasks, then the tasks due in it that are still open.
function BarTooltip({
	point: p,
	bucket,
	clickable,
}: {
	point: Point | undefined;
	bucket: "day" | "week";
	clickable: boolean;
}) {
	if (!p) return null;
	const rate = rateOf(p);
	return (
		<div className="rounded-lg border border-border/50 bg-background px-2.5 py-1.5 shadow-xl">
			<TaskGroupsPreview
				title={
					<>
						{barTitle(p, bucket)}
						{rate !== null && (
							<span className="block font-normal text-muted-foreground">
								{percent(rate)} rate
							</span>
						)}
					</>
				}
				groups={groupsOf(p)}
				hint={clickable ? "Click the bar for every task." : undefined}
			/>
		</div>
	);
}
