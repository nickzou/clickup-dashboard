import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { HeartPulse } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "#/components/empty-state";
import { Button } from "#/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "#/components/ui/card";
import { Skeleton } from "#/components/ui/skeleton";
import { ago, formatLongDay } from "#/lib/format";
import { type HealthDay, healthQuery, registerPolarUser } from "#/server/polar";

export const Route = createFileRoute("/_authed/health")({
	loader: ({ context }) => context.queryClient.ensureQueryData(healthQuery()),
	pendingComponent: HealthSkeleton,
	component: HealthPage,
});

// Polar's numbers, a card per day, newest first.
function HealthPage() {
	const { data } = useSuspenseQuery(healthQuery());
	if (data.state === "unconfigured") {
		return (
			<EmptyState
				icon={HeartPulse}
				title="Polar isn't connected"
				description="Set POLAR_ACCESS_TOKEN and POLAR_USER_ID in .env, then recreate the container."
			/>
		);
	}
	if (data.days.length === 0) {
		return data.error ? (
			<PolarError status={data.error.status} path={data.error.path} />
		) : (
			<EmptyState
				icon={HeartPulse}
				title="Nothing from Polar yet"
				description="Days show up after the next sync, once the watch has synced to Polar Flow."
			/>
		);
	}
	return (
		<div className="grid grid-cols-1 gap-4 md:gap-6">
			{data.error && (
				<PolarError status={data.error.status} path={data.error.path} />
			)}
			<p className="text-sm text-muted-foreground">
				Copied from Polar on every sync
				{data.syncedAt && <>, last {ago(data.syncedAt)}</>}. Polar serves 28
				days; the rest is kept here. Sleep is filed under the morning it ended.
			</p>
			{data.days.map((d) => (
				<DayCard key={d.date} day={d} />
			))}
		</div>
	);
}

function DayCard({ day }: { day: HealthDay }) {
	return (
		<Card>
			<CardHeader>
				<CardTitle>{formatLongDay(day.date)}</CardTitle>
			</CardHeader>
			<CardContent className="grid grid-cols-1 gap-6 md:grid-cols-3">
				<Activity activity={day.activity} />
				<Sleep sleep={day.sleep} />
				<Recharge recharge={day.recharge} />
			</CardContent>
		</Card>
	);
}

function Section({
	title,
	children,
}: {
	title: string;
	children: React.ReactNode;
}) {
	return (
		<section className="grid content-start gap-3">
			<h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
			{children}
		</section>
	);
}

// The section's headline figure.
function Hero({ value, unit }: { value: React.ReactNode; unit: string }) {
	return (
		<p className="text-3xl font-semibold tabular-nums">
			{value}
			<span className="ml-1 text-base font-normal text-muted-foreground">
				{unit}
			</span>
		</p>
	);
}

function Facts({ rows }: { rows: [string, React.ReactNode][] }) {
	return (
		<dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
			{rows.map(([label, value]) => (
				<div key={label} className="contents">
					<dt className="text-muted-foreground">{label}</dt>
					<dd className="text-right tabular-nums">{value ?? "—"}</dd>
				</div>
			))}
		</dl>
	);
}

const Missing = ({ what }: { what: string }) => (
	<p className="text-sm text-muted-foreground">No {what} for this day.</p>
);

const count = (n: number | null) => (n === null ? null : n.toLocaleString());

function duration(s: number | null) {
	if (s === null) return null;
	const m = Math.round(s / 60);
	const h = Math.floor(m / 60);
	return h > 0 ? `${h}h ${m % 60}m` : `${m}m`;
}

// "2026-12-19T23:41:07-05:00" → "23:41": the watch's local time.
const clock = (iso: string | null) => iso?.slice(11, 16) ?? null;

function Activity({ activity: a }: { activity: HealthDay["activity"] }) {
	return (
		<Section title="Activity">
			{a ? (
				<>
					<Hero value={count(a.calories) ?? "—"} unit="kcal burned" />
					<Facts
						rows={[
							[
								"Active calories",
								a.activeCalories === null
									? null
									: `${count(a.activeCalories)} kcal`,
							],
							["Steps", count(a.steps)],
							["Active time", duration(a.activeSeconds)],
							[
								"Distance",
								a.distance === null
									? null
									: `${(a.distance / 1000).toFixed(1)} km`,
							],
						]}
					/>
				</>
			) : (
				<Missing what="activity" />
			)}
		</Section>
	);
}

// Deepest first, darkest; each labeled, so no reading depends on color.
const STAGES = [
	{ key: "deep", label: "Deep", color: "#1f4e8c" },
	{ key: "rem", label: "REM", color: "#9b5de5" },
	{ key: "light", label: "Light", color: "#7fb2f0" },
] as const;

function Sleep({ sleep: s }: { sleep: HealthDay["sleep"] }) {
	if (!s) {
		return (
			<Section title="Sleep">
				<Missing what="sleep" />
			</Section>
		);
	}
	const asleep = STAGES.reduce((n, st) => n + (s[st.key] ?? 0), 0);
	const start = clock(s.start);
	const end = clock(s.end);
	return (
		<Section title="Sleep">
			<Hero value={duration(asleep) ?? "—"} unit="asleep" />
			{asleep > 0 && (
				<div className="grid gap-2">
					<div
						className="flex h-3 gap-0.5 overflow-hidden rounded-full"
						role="img"
						aria-label={STAGES.map(
							(st) => `${st.label}: ${duration(s[st.key]) ?? "none"}`,
						).join(", ")}
					>
						{STAGES.map((st) =>
							(s[st.key] ?? 0) > 0 ? (
								<div
									key={st.key}
									className="h-full"
									style={{
										width: `${((s[st.key] ?? 0) / asleep) * 100}%`,
										background: st.color,
									}}
								/>
							) : null,
						)}
					</div>
					<ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
						{STAGES.map((st) => (
							<li key={st.key} className="flex items-center gap-1.5">
								<span
									className="size-2 rounded-[2px]"
									style={{ background: st.color }}
									aria-hidden
								/>
								{st.label}
								<span className="tabular-nums text-muted-foreground">
									{duration(s[st.key]) ?? "—"}
								</span>
							</li>
						))}
					</ul>
				</div>
			)}
			<Facts
				rows={[
					["In bed", start && end ? `${start}–${end}` : null],
					["Sleep score", s.score],
					["Interruptions", duration(s.interruptions)],
					["Cycles", s.cycles],
				]}
			/>
		</Section>
	);
}

// Polar's Nightly Recharge scale.
const RECHARGE = [
	"",
	"Very poor",
	"Poor",
	"Compromised",
	"OK",
	"Good",
	"Very good",
];

function Recharge({ recharge: r }: { recharge: HealthDay["recharge"] }) {
	return (
		<Section title="Nightly Recharge">
			{r ? (
				<>
					<Hero
						value={(r.status !== null && RECHARGE[r.status]) || "—"}
						unit=""
					/>
					<Facts
						rows={[
							[
								"ANS charge",
								r.ansCharge === null
									? null
									: `${r.ansCharge > 0 ? "+" : ""}${r.ansCharge.toFixed(1)}`,
							],
							[
								"Heart rate",
								r.heartRate === null ? null : `${r.heartRate} bpm`,
							],
							["HRV", r.hrv === null ? null : `${r.hrv} ms`],
							[
								"Breathing",
								r.breathing === null ? null : `${r.breathing.toFixed(1)} /min`,
							],
						]}
					/>
				</>
			) : (
				<Missing what="Nightly Recharge" />
			)}
		</Section>
	);
}

// 403 usually means the user was never registered with the API client:
// offer to do that, then read again.
function PolarError({ status, path }: { status: number; path: string }) {
	const queryClient = useQueryClient();
	const [result, setResult] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const register = async () => {
		setBusy(true);
		try {
			const r = await registerPolarUser();
			if (r.ok) await queryClient.invalidateQueries({ queryKey: ["health"] });
			else setResult(`Registering failed: Polar answered ${r.status}.`);
		} finally {
			setBusy(false);
		}
	};
	return (
		<EmptyState
			icon={HeartPulse}
			title="Polar didn't hand over the data"
			description={
				status === 401
					? `Polar rejected the access token (401 on ${path}). Check POLAR_ACCESS_TOKEN.`
					: status === 403
						? `Polar answered 403 on ${path}: the user is likely not registered with this API client yet.`
						: `Polar answered ${status} on ${path}.`
			}
			action={
				status === 403 ? (
					<div className="grid justify-items-center gap-2">
						<Button onClick={register} disabled={busy}>
							Register with Polar
						</Button>
						{result && (
							<p className="text-sm text-muted-foreground">{result}</p>
						)}
					</div>
				) : undefined
			}
		/>
	);
}

function HealthSkeleton() {
	return (
		<div className="grid grid-cols-1 gap-4 md:gap-6">
			<Skeleton className="h-4 w-72" />
			<Skeleton className="h-64 w-full rounded-xl" />
			<Skeleton className="h-64 w-full rounded-xl" />
		</div>
	);
}
