import {
	CalendarClock,
	FolderKanban,
	Gauge,
	HeartPulse,
	Inbox,
	ListChecks,
	type LucideIcon,
	Settings,
	TrendingUp,
} from "lucide-react";

export type NavItem = {
	to:
		| "/productivity"
		| "/inbox"
		| "/throughput"
		| "/deadlines"
		| "/projects"
		| "/tasks"
		| "/health"
		| "/settings";
	label: string;
	icon: LucideIcon;
};

export const navItems: NavItem[] = [
	{ to: "/productivity", label: "Productivity", icon: Gauge },
	{ to: "/inbox", label: "Inbox", icon: Inbox },
	{ to: "/throughput", label: "Throughput", icon: TrendingUp },
	{ to: "/deadlines", label: "Deadlines", icon: CalendarClock },
	{ to: "/projects", label: "Projects", icon: FolderKanban },
	{ to: "/tasks", label: "Tasks", icon: ListChecks },
	{ to: "/health", label: "Health", icon: HeartPulse },
];

// Sits in the sidebar footer, above Sign out.
export const settingsItem: NavItem = {
	to: "/settings",
	label: "Settings",
	icon: Settings,
};
