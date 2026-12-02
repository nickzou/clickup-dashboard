import { useSyncExternalStore } from "react";

// Whether the main pointer can hover (a mouse or trackpad, not a finger).
// Hover previews get in the way on touch screens, where a tap should just
// act. Assumed true while server rendering.
const QUERY = "(hover: hover)";

function subscribe(onChange: () => void) {
	const mql = window.matchMedia(QUERY);
	mql.addEventListener("change", onChange);
	return () => mql.removeEventListener("change", onChange);
}

export function useCanHover() {
	return useSyncExternalStore(
		subscribe,
		() => window.matchMedia(QUERY).matches,
		() => true,
	);
}
