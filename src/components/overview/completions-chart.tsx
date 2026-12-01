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
	ChartTooltipContent,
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
					content={
						<ChartTooltipContent
							// Each outcome's count and its share of the bar.
							formatter={(value, name, item) => {
								const key = name as (typeof STACK)[number];
								const p = item.payload as Point;
								const n = Number(value);
								return (
									<>
										<span
											className="size-2.5 shrink-0 rounded-[2px]"
											style={{ background: `var(--color-${key})` }}
											aria-hidden
										/>
										<span className="flex flex-1 items-center justify-between gap-3 leading-none">
											<span className="text-muted-foreground">
												{config[key]?.label ?? key}
											</span>
											<span className="font-mono font-medium text-foreground tabular-nums">
												{n.toLocaleString()}
												<span className="ml-1.5 text-muted-foreground">
													{percent(n / Math.max(1, total(p)))}
												</span>
											</span>
										</span>
									</>
								);
							}}
							labelFormatter={(_, payload) => {
								const key = payload?.[0]?.payload?.date as string;
								const p = payload?.[0]?.payload as Point | undefined;
								const label =
									bucket === "week"
										? `Week of ${formatShortDay(key)}`
										: formatLongDay(key);
								const rate = p ? rateOf(p) : null;
								return (
									<>
										{label}
										{rate !== null && (
											<span className="block font-normal text-muted-foreground">
												{percent(rate)} rate
												{p?.open ? ` · ${p.open} still open` : ""}
											</span>
										)}
									</>
								);
							}}
						/>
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
