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
import {
	type ChartConfig,
	ChartContainer,
	ChartLegend,
	ChartLegendContent,
	ChartTooltip,
} from "#/components/ui/chart";
import { formatLongDay, formatShortDay } from "#/lib/format";

type Point = {
	date: string;
	completed: number;
	partial: number;
	putOff: number;
	notDone: number;
	// Due in the bucket and still open: not drawn, but part of the rate.
	open: number;
	// The tasks behind the counts, open ones included.
	tasks: { name: string; outcome: (typeof STACK)[number] | "open" }[];
};

// Bottom to top. Colors match the Outcomes card.
const STACK = ["completed", "partial", "putOff", "notDone"] as const;

const config = {
	completed: { label: "Completed", color: "var(--outcome-completed)" },
	partial: { label: "Partial", color: "var(--outcome-partial)" },
	putOff: { label: "Put off", color: "var(--outcome-put-off)" },
	notDone: { label: "Not done", color: "var(--outcome-not-done)" },
} satisfies ChartConfig;

// Only the topmost non-empty segment of a stack gets the rounded data-end.
function topOf(p: Point) {
	return [...STACK].reverse().find((k) => p[k] > 0);
}

const total = (p: Point) => STACK.reduce((n, k) => n + p[k], 0);

// The bar's completion rate, worked out like the tile's: points (completed
// 1, partial ½) over every resolved task plus the open ones due in it. Null
// when there's nothing in it.
function rateOf(p: Point) {
	const n = total(p) + p.open;
	return n > 0 ? (p.completed + p.partial / 2) / n : null;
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
		<ChartContainer config={config} className="aspect-auto h-64 w-full">
			{/* 100% stacks: each bar is that day's mix of outcomes. The tooltip
			    keeps the actual counts. */}
			<BarChart
				data={data}
				stackOffset="expand"
				margin={{ top: labeled ? 22 : 8, right: 0, left: 0, bottom: 0 }}
			>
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
				<ChartTooltip
					cursor={{ fill: "var(--muted)", opacity: 0.6 }}
					// Tall lists may hang below the chart rather than squeeze.
					allowEscapeViewBox={{ y: true }}
					wrapperStyle={{ zIndex: 10 }}
					content={({ active, payload }) =>
						active ? (
							<BarTooltip
								point={payload?.[0]?.payload as Point | undefined}
								bucket={bucket}
							/>
						) : null
					}
				/>
				{/* Legend in stack order (Recharts would sort it alphabetically). */}
				<ChartLegend
					content={<ChartLegendContent />}
					itemSorter={(item) =>
						STACK.indexOf(item.dataKey as (typeof STACK)[number])
					}
				/>
				{STACK.map((key) => (
					<Bar
						key={key}
						dataKey={key}
						stackId="outcomes"
						fill={`var(--color-${key})`}
						maxBarSize={24}
						// A thin card-colored edge separates stacked segments.
						stroke="var(--card)"
						strokeWidth={1}
						shape={SHAPES[key]}
						// The grow-in animation kept restarting and left the bars undrawn.
						isAnimationActive={false}
					>
						{labeled && <LabelList content={rateLabel(key)} />}
					</Bar>
				))}
			</BarChart>
		</ChartContainer>
	);
}

// Names listed per outcome before the rest are summed up.
const SHOWN_TASKS = 5;

// A bar's day (or week), its rate, and each outcome's count, share and
// tasks, then the tasks due in it that are still open.
function BarTooltip({
	point: p,
	bucket,
}: {
	point: Point | undefined;
	bucket: "day" | "week";
}) {
	if (!p) return null;
	const rate = rateOf(p);
	const groups = [
		...STACK.map((key) => ({
			key,
			label: config[key].label,
			count: p[key],
			share: percent(p[key] / Math.max(1, total(p))),
		})),
		{ key: "open" as const, label: "Still open", count: p.open, share: null },
	].filter((g) => g.count > 0);
	return (
		<div className="grid w-64 max-w-[80vw] gap-2 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl">
			<div className="font-medium">
				{bucket === "week"
					? `Week of ${formatShortDay(p.date)}`
					: formatLongDay(p.date)}
				{rate !== null && (
					<span className="block font-normal text-muted-foreground">
						{percent(rate)} rate
					</span>
				)}
			</div>
			{groups.map((g) => {
				const names = p.tasks
					.filter((t) => t.outcome === g.key)
					.map((t) => t.name);
				const more = names.length - SHOWN_TASKS;
				return (
					<div key={g.key} className="grid gap-1">
						<div className="flex items-center gap-2">
							<span
								className={
									g.key === "open"
										? "size-2.5 shrink-0 rounded-[2px] border border-muted-foreground border-dashed"
										: "size-2.5 shrink-0 rounded-[2px]"
								}
								style={
									g.key === "open"
										? undefined
										: { background: `var(--color-${g.key})` }
								}
								aria-hidden
							/>
							<span className="flex-1 text-muted-foreground">{g.label}</span>
							<span className="font-mono font-medium text-foreground tabular-nums">
								{g.count.toLocaleString()}
								{g.share && (
									<span className="ml-1.5 text-muted-foreground">
										{g.share}
									</span>
								)}
							</span>
						</div>
						<ul className="grid gap-0.5 pl-4.5">
							{names.slice(0, SHOWN_TASKS).map((name, i) => (
								// Names can repeat (recurring tasks).
								// biome-ignore lint/suspicious/noArrayIndexKey: static list
								<li key={i} className="truncate">
									{name}
								</li>
							))}
							{more > 0 && (
								<li className="text-muted-foreground">+{more} more</li>
							)}
						</ul>
					</div>
				);
			})}
		</div>
	);
}
