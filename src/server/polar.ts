import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "./auth";
import { env } from "./env";

// Polar AccessLink v3, read live: one person's data, a handful of calls
// per visit, well inside the rate limits. The non-transactional endpoints
// can be read again and again, unlike the old transaction ones.
// https://www.polar.com/accesslink-api/

const BASE = "https://www.polaraccesslink.com/v3";

class PolarError extends Error {
	constructor(
		readonly status: number,
		readonly path: string,
	) {
		super(`Polar answered ${status} for ${path}`);
	}
}

async function polar<T>(path: string, token: string): Promise<T | null> {
	const res = await fetch(`${BASE}${path}`, {
		headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
	});
	// No data for the period.
	if (res.status === 204 || res.status === 404) return null;
	if (!res.ok) throw new PolarError(res.status, path);
	return (await res.json()) as T;
}

// Durations come as seconds, or as ISO 8601 ("PT7H12M") in some places.
function seconds(v: unknown): number | null {
	if (typeof v === "number") return v;
	if (typeof v !== "string") return null;
	const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/.exec(v);
	if (!m) return null;
	const [, d, h, min, s] = m;
	return (
		Number(d ?? 0) * 86400 +
		Number(h ?? 0) * 3600 +
		Number(min ?? 0) * 60 +
		Number(s ?? 0)
	);
}

const num = (v: unknown) => (typeof v === "number" ? v : null);
const str = (v: unknown) => (typeof v === "string" ? v : null);

type Raw = Record<string, unknown>;

export type HealthDay = {
	date: string;
	activity: {
		calories: number | null;
		activeCalories: number | null;
		steps: number | null;
		activeSeconds: number | null;
		distanceM: number | null;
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
	| { state: "error"; status: number; path: string }
	| { state: "ok"; days: HealthDay[] };

async function readHealth(): Promise<Health> {
	const { POLAR_ACCESS_TOKEN: token, POLAR_USER_ID: user } = env();
	if (!token || !user) return { state: "unconfigured" };
	try {
		// Each list covers the last 28 days.
		const [activities, sleep, recharge] = await Promise.all([
			polar<Raw[]>("/users/activities", token),
			polar<{ nights?: Raw[] }>("/users/sleep", token),
			polar<{ recharges?: Raw[] }>("/users/nightly-recharge", token),
		]);
		const days = new Map<string, HealthDay>();
		const day = (date: string) => {
			let d = days.get(date);
			if (!d) {
				d = { date, activity: null, sleep: null, recharge: null };
				days.set(date, d);
			}
			return d;
		};
		for (const a of activities ?? []) {
			// The day's local start time; its date is the day.
			const date = str(a.start_time)?.slice(0, 10);
			if (!date) continue;
			day(date).activity = {
				calories: num(a.calories),
				activeCalories: num(a.active_calories),
				steps: num(a.steps),
				activeSeconds: seconds(a.active_duration),
				distanceM: num(a.distance_from_steps),
			};
		}
		// A night belongs to the date it's filed under: the morning it ended.
		for (const n of sleep?.nights ?? []) {
			const date = str(n.date);
			if (!date) continue;
			day(date).sleep = {
				start: str(n.sleep_start_time),
				end: str(n.sleep_end_time),
				light: seconds(n.light_sleep),
				deep: seconds(n.deep_sleep),
				rem: seconds(n.rem_sleep),
				interruptions: seconds(n.total_interruption_duration),
				score: num(n.sleep_score),
				goal: seconds(n.sleep_goal),
				cycles: num(n.sleep_cycles),
			};
		}
		for (const r of recharge?.recharges ?? []) {
			const date = str(r.date);
			if (!date) continue;
			day(date).recharge = {
				status: num(r.nightly_recharge_status),
				ansCharge: num(r.ans_charge),
				heartRate: num(r.heart_rate_avg),
				hrv: num(r.heart_rate_variability_avg),
				breathing: num(r.breathing_rate_avg),
			};
		}
		return {
			state: "ok",
			days: [...days.values()].sort((a, b) => b.date.localeCompare(a.date)),
		};
	} catch (e) {
		if (e instanceof PolarError) {
			return { state: "error", status: e.status, path: e.path };
		}
		throw e;
	}
}

export const getHealth = createServerFn({ method: "GET" })
	.middleware([requireAuth])
	.handler(() => readHealth());

export const healthQuery = () =>
	queryOptions({
		queryKey: ["health"],
		queryFn: () => getHealth(),
		// Polar syncs from the watch every so often; no need to ask more.
		staleTime: 5 * 60 * 1000,
	});

// AccessLink wants each user registered with the client once before it
// hands over data (403 until then). 409: already registered.
export const registerPolarUser = createServerFn({ method: "POST" })
	.middleware([requireAuth])
	.handler(async () => {
		const { POLAR_ACCESS_TOKEN: token, POLAR_USER_ID: user } = env();
		if (!token || !user) return { ok: false, status: 0 };
		const res = await fetch(`${BASE}/users`, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${token}`,
				Accept: "application/json",
				"Content-Type": "application/json",
			},
			body: JSON.stringify({ "member-id": user }),
		});
		return { ok: res.ok || res.status === 409, status: res.status };
	});
