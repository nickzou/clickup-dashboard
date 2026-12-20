import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { max } from "drizzle-orm";
import { requireAuth } from "./auth";
import { getDb } from "./db/client";
import { polarActivity, polarRecharge, polarSleep } from "./db/schema";
import {
	PolarError,
	polarConfig,
	polarState,
	registerPolar,
	syncPolar,
} from "./sync/polar";

// The Health page's data: what the syncs copied from Polar, a day per
// entry, newest first.

export type HealthDay = {
	date: string;
	activity: {
		calories: number | null;
		activeCalories: number | null;
		steps: number | null;
		activeSeconds: number | null;
		distance: number | null;
	} | null;
	sleep: {
		start: string | null;
		end: string | null;
		light: number | null;
		deep: number | null;
		rem: number | null;
		interruptions: number | null;
		score: number | null;
		goal: number | null;
		cycles: number | null;
	} | null;
	recharge: {
		status: number | null;
		ansCharge: number | null;
		heartRate: number | null;
		hrv: number | null;
		breathing: number | null;
	} | null;
};

export type Health =
	| { state: "unconfigured" }
	| {
			state: "ok";
			days: HealthDay[];
			// The newest row's sync, if any.
			syncedAt: number | null;
			// The last pull's refusal, if it failed.
			error: { status: number; path: string } | null;
	  };

function readHealth(): Health {
	if (!polarConfig()) return { state: "unconfigured" };
	const db = getDb();
	const days = new Map<string, HealthDay>();
	const day = (date: string) => {
		let d = days.get(date);
		if (!d) {
			d = { date, activity: null, sleep: null, recharge: null };
			days.set(date, d);
		}
		return d;
	};
	for (const a of db.select().from(polarActivity).all()) {
		day(a.date).activity = {
			calories: a.calories,
			activeCalories: a.activeCalories,
			steps: a.steps,
			activeSeconds: a.activeSeconds,
			distance: a.distance,
		};
	}
	for (const s of db.select().from(polarSleep).all()) {
		day(s.date).sleep = {
			start: s.sleepStart,
			end: s.sleepEnd,
			light: s.lightSeconds,
			deep: s.deepSeconds,
			rem: s.remSeconds,
			interruptions: s.interruptionSeconds,
			score: s.score,
			goal: s.goalSeconds,
			cycles: s.cycles,
		};
	}
	for (const r of db.select().from(polarRecharge).all()) {
		day(r.date).recharge = {
			status: r.status,
			ansCharge: r.ansCharge,
			heartRate: r.heartRateAvg,
			hrv: r.hrvAvg,
			breathing: r.breathingRateAvg,
		};
	}
	const syncedAt = Math.max(
		0,
		...[polarActivity, polarSleep, polarRecharge].map(
			(t) =>
				db
					.select({ at: max(t.syncedAt) })
					.from(t)
					.get()?.at ?? 0,
		),
	);
	const { lastError } = polarState();
	return {
		state: "ok",
		days: [...days.values()].sort((a, b) => b.date.localeCompare(a.date)),
		syncedAt: syncedAt || null,
		error: lastError && { status: lastError.status, path: lastError.path },
	};
}

export const getHealth = createServerFn({ method: "GET" })
	.middleware([requireAuth])
	.handler(() => readHealth());

export const healthQuery = () =>
	queryOptions({
		queryKey: ["health"],
		queryFn: () => getHealth(),
	});

// Registers the user with the API client, then pulls straight away rather
// than waiting for the next sync.
export const registerPolarUser = createServerFn({ method: "POST" })
	.middleware([requireAuth])
	.handler(async () => {
		const r = await registerPolar();
		if (!r.ok) return r;
		try {
			await syncPolar();
		} catch (e) {
			if (!(e instanceof PolarError)) throw e;
		}
		return r;
	});
