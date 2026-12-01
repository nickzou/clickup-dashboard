import { CalendarRange, Check, ChevronDown } from "lucide-react";
import { useState } from "react";
import { Button } from "#/components/ui/button";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "#/components/ui/popover";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#/components/ui/select";
import { cn } from "#/lib/utils";
import {
	RANGE_GROUPS,
	RANGE_KEYS,
	RANGES,
	type RangeKey,
} from "#/server/stats/ranges";

const ALL = "all";

export function OverviewFilters({
	range,
	space,
	spaces,
	onChange,
}: {
	range: RangeKey;
	space?: string;
	spaces: { id: string; name: string }[];
	onChange: (next: { range?: RangeKey; space?: string | undefined }) => void;
}) {
	return (
		// On phones the two menus split one row evenly.
		<div className="grid grid-cols-2 gap-2 md:flex md:flex-wrap md:items-center">
			<RangePicker
				range={range}
				onChange={(next) => onChange({ range: next })}
			/>
			<Select
				value={space ?? ALL}
				onValueChange={(v) => onChange({ space: v === ALL ? undefined : v })}
			>
				<SelectTrigger className="w-full min-w-0 md:w-48" aria-label="Space">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					<SelectItem value={ALL}>All spaces</SelectItem>
					{spaces.map((s) => (
						<SelectItem key={s.id} value={s.id}>
							{s.name}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</div>
	);
}

// One button showing the current range; it opens the presets grouped by
// length (see RANGE_GROUPS).
function RangePicker({
	range,
	onChange,
}: {
	range: RangeKey;
	onChange: (range: RangeKey) => void;
}) {
	const [open, setOpen] = useState(false);
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<Button
					variant="outline"
					className="w-full min-w-0 justify-between font-normal md:w-44"
					aria-label={`Time range: ${RANGES[range].label}`}
				>
					<span className="flex min-w-0 items-center gap-2">
						<CalendarRange className="text-muted-foreground" aria-hidden />
						<span className="truncate">{RANGES[range].label}</span>
					</span>
					<ChevronDown className="opacity-50" aria-hidden />
				</Button>
			</PopoverTrigger>
			<PopoverContent align="start" className="w-56 p-1">
				<div className="grid gap-1">
					{RANGE_GROUPS.map((group) => (
						<section key={group} aria-label={group}>
							<h3 className="px-2 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">
								{group}
							</h3>
							{RANGE_KEYS.filter((key) => RANGES[key].group === group).map(
								(key) => (
									<button
										key={key}
										type="button"
										aria-current={key === range ? "true" : undefined}
										onClick={() => {
											setOpen(false);
											onChange(key);
										}}
										className={cn(
											"flex w-full items-center justify-between rounded-sm px-2 py-1.5 text-left text-sm outline-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground",
											key === range && "font-medium",
										)}
									>
										{RANGES[key].label}
										{key === range && <Check className="size-4" aria-hidden />}
									</button>
								),
							)}
						</section>
					))}
				</div>
			</PopoverContent>
		</Popover>
	);
}
