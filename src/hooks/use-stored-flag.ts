import { useCallback, useSyncExternalStore } from "react";

// An on/off setting saved per device, shared by every component reading the
// same key: a toggle in one place redraws whatever depends on it.

const listeners = new Set<() => void>();

function read(key: string): boolean {
	try {
		return localStorage.getItem(key) === "1";
	} catch {
		return false;
	}
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export function useStoredFlag(key: string) {
	const on = useSyncExternalStore(
		subscribe,
		() => read(key),
		() => false,
	);
	const set = useCallback(
		(value: boolean) => {
			try {
				if (value) localStorage.setItem(key, "1");
				else localStorage.removeItem(key);
			} catch {}
			for (const l of listeners) l();
		},
		[key],
	);
	return [on, set] as const;
}
