import "@tanstack/react-start/server-only";
import { type Db, getDb } from "../db/client";
import { polarActivity, polarRecharge, polarSleep } from "../db/schema";
import { env } from "../env";

// Polar AccessLink v3's re-readable endpoints, each covering the last 28
// days, copied into polar_* on every sync. A handful of requests a run,
// far inside the rate limits.
// https://www.polar.com/accesslink-api/

const BASE = "https://www.polaraccesslink.com/v3";

export class PolarError extends Error {
	constructor(
		readonly status: number,
		readonly path: string,
	) {
		super(`Polar answered ${status} for ${path}`);
	}
}

type Raw = Record<string, unknown>;

// The last pull's outcome, for the Health page. In memory: a restart
// forgets it until the next sync, a minute or so later.
let lastError: { status: number; path: string; at: number } | null = null;
export const polarState = () => ({ lastError });

export function polarConfig() {
	const { POLAR_ACCESS_TOKEN: token, POLAR_USER_ID: user } = env();
	return token && user ? { token, user } : null;
}

async function get<T>(path: string, token: string): Promise<T | null> {
	const res = await fetch(`${BASE}${path}`, {
		headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
		signal: AbortSignal.timeout(30_000),
	});
	// No data for the period.
	if (res.status === 204 || res.status === 404) return null;
	if (!res.ok) throw new PolarError(res.status, path);
	return (await res.json()) as T;
}

// Durations come as seconds, or as ISO 8601 ("PT7H12M") in some places.
function seconds(v: unknown): number | null {
	if (typeof v === "number") return Math.round(v);
	if (typeof v !== "string") return null;
	const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/.exec(v);
	if (!m) return null;
	const [, d, h, min, s] = m;
	return Math.round(
		Number(d ?? 0) * 86400 +
			Number(h ?? 0) * 3600 +
			Number(min ?? 0) * 60 +
			Number(s ?? 0),
	);
}
const num = (v: unknown) => (typeof v === "number" ? v : null);
const str = (v: unknown) => (typeof v === "string" ? v : null);

// Pulls the last 28 days and upserts them. Returns the days written, or
// null when Polar isn't configured. Throws PolarError on a refusal, after
// noting it for the Health page.
export async function syncPolar(db: Db = getDb()): Promise<number | null> {
	const config = polarConfig();
	if (!config) return null;
	try {
		const [activities, sleep, recharge] = await Promise.all([
			get<Raw[]>("/users/activities", config.token),
			get<{ nights?: Raw[] }>("/users/sleep", config.token),
			get<{ recharges?: Raw[] }>("/users/nightly-recharge", config.token),
		]);
		const syncedAt = Date.now();
		let written = 0;
		db.transaction((tx) => {
			for (const a of activities ?? []) {
				// The day's local start time; its date is the day.
				const date = str(a.start_time)?.slice(0, 10);
				if (!date) continue;
				const row = {
					date,
					calories: num(a.calories),
					activeCalories: num(a.active_calories),
					steps: num(a.steps),
					activeSeconds: seconds(a.active_duration),
					distance: num(a.distance_from_steps),
					raw: a,
					syncedAt,
				};
				tx.insert(polarActivity)
					.values(row)
					.onConflictDoUpdate({ target: polarActivity.date, set: row })
					.run();
				written++;
			}
			for (const n of sleep?.nights ?? []) {
				const date = str(n.date);
				if (!date) continue;
				const row = {
					date,
					sleepStart: str(n.sleep_start_time),
					sleepEnd: str(n.sleep_end_time),
					lightSeconds: seconds(n.light_sleep),
					deepSeconds: seconds(n.deep_sleep),
					remSeconds: seconds(n.rem_sleep),
					interruptionSeconds: seconds(n.total_interruption_duration),
					score: num(n.sleep_score),
					goalSeconds: seconds(n.sleep_goal),
					cycles: num(n.sleep_cycles),
					raw: n,
					syncedAt,
				};
				tx.insert(polarSleep)
					.values(row)
					.onConflictDoUpdate({ target: polarSleep.date, set: row })
					.run();
				written++;
			}
			for (const r of recharge?.recharges ?? []) {
				const date = str(r.date);
				if (!date) continue;
				const row = {
					date,
					status: num(r.nightly_recharge_status),
					ansCharge: num(r.ans_charge),
					heartRateAvg: num(r.heart_rate_avg),
					hrvAvg: num(r.heart_rate_variability_avg),
					breathingRateAvg: num(r.breathing_rate_avg),
					raw: r,
					syncedAt,
				};
				tx.insert(polarRecharge)
					.values(row)
					.onConflictDoUpdate({ target: polarRecharge.date, set: row })
					.run();
				written++;
			}
		});
		lastError = null;
		return written;
	} catch (e) {
		if (e instanceof PolarError) {
			lastError = { status: e.status, path: e.path, at: Date.now() };
		}
		throw e;
	}
}

// AccessLink wants each user registered with the client once before it
// hands over data (403 until then). 409: already registered.
export async function registerPolar(): Promise<{
	ok: boolean;
	status: number;
}> {
	const config = polarConfig();
	if (!config) return { ok: false, status: 0 };
	const res = await fetch(`${BASE}/users`, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${config.token}`,
			Accept: "application/json",
			"Content-Type": "application/json",
		},
		body: JSON.stringify({ "member-id": config.user }),
		signal: AbortSignal.timeout(30_000),
	});
	return { ok: res.ok || res.status === 409, status: res.status };
}
