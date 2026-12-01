import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import type { ReactNode } from "react";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#/components/ui/card";
import { cn } from "#/lib/utils";

// A small labeled count for a tile's footer, red when it needs attention.
// With onClick, the whole row is a button, e.g. to open the full list.
export function KpiFooterStat({
	label,
	value,
	detail,
	tone,
	onClick,
}: {
	label: string;
	value: string;
	detail?: string;
	tone?: "critical";
	onClick?: () => void;
}) {
	const Row = onClick ? "button" : "div";
	return (
		<Row
			{...(onClick && { type: "button", onClick })}
			className={cn(
				"flex w-full items-center justify-between gap-2 text-left text-sm",
				onClick &&
					"-m-1.5 w-[calc(100%+0.75rem)] cursor-pointer rounded-md p-1.5 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
			)}
		>
			<div className="grid min-w-0">
				<span className="font-medium">{label}</span>
				{detail && (
					<span className="text-xs text-muted-foreground">{detail}</span>
				)}
			</div>
			<span
				className={cn(
					"text-xl font-semibold tabular-nums",
					tone === "critical" && "text-[#d03b3b]",
				)}
			>
				{value}
			</span>
		</Row>
	);
}

// With unit "pts", current and previous are whole percentages and the change
// is in percentage points.
export type Delta = {
	current: number;
	previous: number;
	label: string;
	unit?: "pts";
};

// "26 completed · −7 (21%)": the points scored, with their change since the
// comparison period.
export function CompletedLine({
	current,
	previous,
}: {
	current: number;
	previous: number;
}) {
	const diff = current - previous;
	const pct =
		previous > 0 ? Math.round((Math.abs(diff) / previous) * 100) : null;
	return (
		<>
			<span className="font-semibold">{current.toLocaleString()}</span>{" "}
			completed
			<span className="whitespace-nowrap">
				{" · "}
				{diff === 0 ? (
					"same count"
				) : (
					<span className={cn("font-medium", deltaColor(diff > 0))}>
						{diff > 0 ? "+" : "−"}
						{Math.abs(diff).toLocaleString()}
						{pct !== null && ` (${pct}%)`}
					</span>
				)}
			</span>
		</>
	);
}

function deltaColor(up: boolean) {
	return up
		? "text-[#006300] dark:text-[#0ca30c]"
		: "text-[#d03b3b] dark:text-[#e66767]";
}

export function KpiTile({
	label,
	value,
	detail,
	delta,
	tone,
	footer,
}: {
	label: string;
	value: string;
	detail?: ReactNode;
	delta?: Delta;
	// Marks a value that needs attention (e.g. overdue > 0).
	tone?: "critical";
	// A secondary figure under a rule, e.g. Overdue under the completion rate.
	footer?: ReactNode;
}) {
	return (
		<Card className="gap-2">
			<CardHeader>
				<CardDescription>{label}</CardDescription>
				<CardTitle
					className={cn(
						"text-3xl font-semibold",
						tone === "critical" && "text-[#d03b3b]",
					)}
				>
					{value}
				</CardTitle>
			</CardHeader>
			{(delta || detail) && (
				<CardContent className="grid grid-cols-1 gap-0.5 text-sm text-muted-foreground">
					{delta && <DeltaLine {...delta} />}
					{detail && <span>{detail}</span>}
				</CardContent>
			)}
			{footer && (
				<CardContent className="mt-auto border-t pt-3">{footer}</CardContent>
			)}
		</Card>
	);
}

function DeltaLine({ current, previous, label, unit }: Delta) {
	const diff = current - previous;
	if (diff === 0) {
		return (
			<span className="inline-flex items-center gap-1">
				<Minus className="size-4" aria-hidden /> Same as {label}
			</span>
		);
	}
	const up = diff > 0;
	const pct =
		unit !== "pts" && previous > 0
			? Math.round((Math.abs(diff) / previous) * 100)
			: null;
	const Icon = up ? ArrowUpRight : ArrowDownRight;
	return (
		<span className="inline-flex items-center gap-1">
			<span
				className={cn(
					"inline-flex items-center gap-0.5 font-medium",
					deltaColor(up),
				)}
			>
				<Icon className="size-4" aria-hidden />
				<span className="sr-only">{up ? "Up" : "Down"}</span>
				{up ? "+" : "−"}
				{Math.abs(diff).toLocaleString()}
				{unit === "pts" && " pts"}
				{pct !== null && ` (${pct}%)`}
			</span>
			vs {label}
		</span>
	);
}
