import { useCallback, useMemo, useSyncExternalStore } from "react";

// Which spaces and folders are collapsed in the breakdowns. Saved per device,
// so a folded-away space stays folded across ranges and reloads.

const KEY = "collapsedRows";
const listeners = new Set<() => void>();

// The raw string is the snapshot: stable between reads, unlike a parsed Set.
function read(): string {
	try {
		return localStorage.getItem(KEY) ?? "[]";
	} catch {
		return "[]";
	}
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

function parse(raw: string): Set<string> {
	try {
		const ids = JSON.parse(raw);
		return new Set(Array.isArray(ids) ? ids.map(String) : []);
	} catch {
		return new Set();
	}
}

function write(ids: Set<string>) {
	try {
		if (ids.size > 0) localStorage.setItem(KEY, JSON.stringify([...ids]));
		else localStorage.removeItem(KEY);
	} catch {}
	for (const l of listeners) l();
}

export function useCollapsed() {
	const raw = useSyncExternalStore(subscribe, read, () => "[]");
	const collapsed = useMemo(() => parse(raw), [raw]);
	const toggle = useCallback((id: string) => {
		const next = parse(read());
		if (!next.delete(id)) next.add(id);
		write(next);
	}, []);
	// Sets every given id at once, for collapse all / expand all.
	const setAll = useCallback((ids: string[], fold: boolean) => {
		const next = parse(read());
		for (const id of ids) {
			if (fold) next.add(id);
			else next.delete(id);
		}
		write(next);
	}, []);
	return { collapsed, toggle, setAll };
}
