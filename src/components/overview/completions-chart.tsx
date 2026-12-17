import { TrendingUp } from "lucide-react";
import { useState } from "react";
import {
	Bar,
	type BarShapeProps,
	CartesianGrid,
	ComposedChart,
	LabelList,
	type LabelProps,
	Line,
	Rectangle,
	ReferenceArea,
	ReferenceLine,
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
import { Toggle } from "#/components/ui/toggle";
import { useCanHover } from "#/hooks/use-can-hover";
import { useStoredFlag } from "#/hooks/use-stored-flag";
import { useBigScreen } from "#/lib/big-screen";
import { formatLongDay, formatShortDay, shiftDay } from "#/lib/format";
import { type TrendStats, trendOf } from "#/lib/trend";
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

// Each segment as its share of the bar: 100% stacks, worked out here rather
// than with Recharts' "expand" offset, which pins the axis to 0-100% and
// would cut off rates past it. Defined once, like the shapes.
const SHARES = Object.fromEntries(
	STACK.map((key) => [
		key,
		(p: Point) => {
			const n = total(p);
			return n > 0 ? p[key] / n : 0;
		},
	]),
) as Record<(typeof STACK)[number], (p: Point) => number>;
const shareOf = (key: (typeof STACK)[number]) => SHARES[key];

// The bar's completion rate, worked out on the server like the tile's. Null
// when nothing was planned in it.
function rateOf(p: Point) {
	return p.base > 0 ? p.points / p.base : null;
}

const percent = (x: number) => `${Math.round(x * 100)}%`;

// The trend overlay's switch, kept per device. Shared by the card header's
// toggle and the chart.
const useTrend = () => useStoredFlag("completionsTrend");

export function TrendToggle() {
	const [on, setOn] = useTrend();
	return (
		<Toggle
			size="sm"
			variant="outline"
			pressed={on}
			onPressedChange={setOn}
			aria-label="Show the rate trend"
		>
			<TrendingUp />
			Trend
		</Toggle>
	);
}

// The bar still filling up: today's, or this week's. Drawn on the line,
// left out of the stats so a half-done day doesn't drag them down.
function inProgress(p: Point, bucket: "day" | "week", today: string) {
	return bucket === "day"
		? p.date === today
		: p.date <= today && today < shiftDay(p.date, 7);
}

// Room above 100% for rates past it (bonus work) and the band's top.
function yTop(rates: (number | null)[], stats: TrendStats | null) {
	const high = Math.max(
		1,
		...rates.filter((r) => r !== null),
		stats ? stats.mean + (stats.sd ?? 0) : 0,
	);
	return Math.ceil(high * 4) / 4;
}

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
	today,
}: {
	data: Point[];
	bucket: "day" | "week";
	today: string;
}) {
	const [trend] = useTrend();
	const rates = data.map(rateOf);
	const stats = trendOf(
		data.map((p, i) => (inProgress(p, bucket, today) ? null : rates[i])),
	);
	const top = trend ? yTop(rates, stats) : 1;
	const plotted = data.map((p, i) => ({ ...p, rate: rates[i] }));
	// With the trend on, the line carries each bar's rate instead.
	const labeled = !trend && data.length <= MAX_LABELED_BARS;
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
			{trend && <TrendLine stats={stats} bucket={bucket} />}
			<ChartContainer
				config={config}
				className={cn(
					"aspect-auto h-64 w-full",
					!bigScreen && "cursor-pointer",
				)}
			>
				{/* 100% stacks: each bar is that day's mix of outcomes. The tooltip
			    keeps the actual counts. */}
				<ComposedChart
					data={plotted}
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
						domain={[0, top]}
						ticks={Array.from({ length: top * 4 + 1 }, (_, i) => i / 4)}
						allowDataOverflow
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
							dataKey={shareOf(key)}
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
					{trend && <TrendLayer stats={stats} />}
				</ComposedChart>
			</ChartContainer>
			{/* Laid out below the chart rather than inside it: Recharts reserved
			    one line for it, so a legend wrapped onto two ran into the axis. */}
			<Legend trend={trend} />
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

// The band (average ± 1 SD), the average, and each bar's rate on top. Drawn
// after the bars: the band is faint enough to see them through.
function TrendLayer({ stats }: { stats: TrendStats | null }) {
	return (
		<>
			{stats?.sd != null && (
				<ReferenceArea
					y1={Math.max(0, stats.mean - stats.sd)}
					y2={stats.mean + stats.sd}
					fill="var(--foreground)"
					fillOpacity={0.08}
					stroke="none"
					ifOverflow="visible"
				/>
			)}
			{stats && (
				<ReferenceLine
					y={stats.mean}
					stroke="var(--foreground)"
					strokeOpacity={0.6}
					strokeDasharray="4 4"
				/>
			)}
			{/* A card-colored halo under the line keeps it apart from the bars. */}
			<Line
				dataKey="rate"
				stroke="var(--card)"
				strokeWidth={5}
				dot={false}
				activeDot={false}
				connectNulls
				isAnimationActive={false}
				legendType="none"
			/>
			<Line
				dataKey="rate"
				stroke="var(--foreground)"
				strokeWidth={2}
				dot={{ r: 3, fill: "var(--foreground)", stroke: "var(--card)" }}
				activeDot={{ r: 4, fill: "var(--foreground)", stroke: "var(--card)" }}
				connectNulls
				isAnimationActive={false}
			/>
		</>
	);
}

// The range's average rate, how much bars stray from it, and which way
// they're heading.
function TrendLine({
	stats,
	bucket,
}: {
	stats: TrendStats | null;
	bucket: "day" | "week";
}) {
	if (!stats) {
		return (
			<p className="mb-3 text-xs text-muted-foreground">
				Nothing planned yet to show a trend.
			</p>
		);
	}
	const per = bucket === "week" ? "week" : "day";
	const slope = stats.slope === null ? null : Math.round(stats.slope * 100);
	return (
		<div className="mb-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
			<span>
				<span className="text-muted-foreground">Average </span>
				<span className="font-medium tabular-nums">{percent(stats.mean)}</span>
			</span>
			{stats.sd !== null && (
				<span>
					<span className="text-muted-foreground">Std dev </span>
					<span className="font-medium tabular-nums">
						±{Math.round(stats.sd * 100)} pts
					</span>
				</span>
			)}
			{slope !== null && (
				<span>
					<span className="text-muted-foreground">Trend </span>
					<span className="font-medium tabular-nums">
						{slope > 0 ? "+" : slope < 0 ? "−" : "±"}
						{Math.abs(slope)} pts a {per}
					</span>
				</span>
			)}
			<span className="text-xs text-muted-foreground">
				Over {stats.n} {per}s with a plan, the current {per} left out until it's
				over.
			</span>
		</div>
	);
}

// In stack order, bottom first, then the trend overlay's marks.
function Legend({ trend }: { trend: boolean }) {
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
			{trend && (
				<>
					<div className="flex items-center gap-1.5 whitespace-nowrap">
						<div className="h-0.5 w-3 shrink-0 rounded-full bg-foreground" />
						Rate
					</div>
					<div className="flex items-center gap-1.5 whitespace-nowrap">
						<div className="h-2 w-3 shrink-0 rounded-[2px] border-t border-dashed border-foreground/60 bg-foreground/10" />
						Average ± 1 std dev
					</div>
				</>
			)}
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
