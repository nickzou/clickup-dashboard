import { createFileRoute, redirect } from "@tanstack/react-router";

// Kept for a true overview. Until then it opens Productivity, the view that
// used to live here, keeping any range or space in old links.
export const Route = createFileRoute("/_authed/")({
	beforeLoad: ({ search }) => {
		throw redirect({ to: "/productivity", search, replace: true });
	},
});
