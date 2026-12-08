import { useSyncExternalStore } from "react";

// Whether the screen is md (768px) or wider: room for panels beside the
// page rather than over all of it. Assumed true while server rendering.
const QUERY = "(min-width: 768px)";

function subscribe(onChange: () => void) {
	const mql = window.matchMedia(QUERY);
	mql.addEventListener("change", onChange);
	return () => mql.removeEventListener("change", onChange);
}

export function useWide() {
	return useSyncExternalStore(
		subscribe,
		() => window.matchMedia(QUERY).matches,
		() => true,
	);
}
