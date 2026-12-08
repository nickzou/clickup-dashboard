import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { FolderKanban } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "#/components/empty-state";
import { TaskBreakdownDialog } from "#/components/overview/task-breakdown";
import {
	type Breakdown,
	ProjectCard,
} from "#/components/projects/project-card";
import { WeekProgress } from "#/components/projects/week-progress";
import { Skeleton } from "#/components/ui/skeleton";
import { projectsQuery } from "#/server/stats";

export const Route = createFileRoute("/_authed/projects")({
	loader: ({ context }) => context.queryClient.ensureQueryData(projectsQuery()),
	pendingComponent: ProjectsSkeleton,
	component: ProjectsPage,
});

// Every ClickUp folder is a project (clients aside), and a space or two
// (see projects.ts): what's gone into each
// and what's left, most recently active first.
function ProjectsPage() {
	const { data } = useSuspenseQuery(projectsQuery());
	const [breakdown, setBreakdown] = useState<Breakdown | null>(null);
	// Kept while the dialog animates closed.
	const [last, setLast] = useState<Breakdown | null>(null);
	if (data.projects.length === 0) {
		return (
			<EmptyState
				icon={FolderKanban}
				title="No projects yet"
				description="Every ClickUp folder is a project here. Make one for something you're building and it shows up after the next sync."
			/>
		);
	}
	const shown = breakdown ?? last;
	const open = (b: Breakdown) => {
		setBreakdown(b);
		setLast(b);
	};
	return (
		<div className="grid grid-cols-1 gap-4 md:gap-6">
			<p className="text-sm text-muted-foreground">
				Every ClickUp folder is a project, and so is the Just in Thyme space.
				Most recently active first.
			</p>
			<WeekProgress projects={data.projects} today={data.today} onOpen={open} />
			<div className="grid grid-cols-1 gap-4 md:gap-6 xl:grid-cols-2 big-screen:grid-cols-2">
				{data.projects.map((p) => (
					<ProjectCard key={p.id} project={p} onOpen={open} />
				))}
			</div>
			{shown && (
				<TaskBreakdownDialog
					open={breakdown !== null}
					onOpenChange={(open) => !open && setBreakdown(null)}
					title={shown.title}
					description={shown.description}
					groups={shown.groups}
					keepOrder
				/>
			)}
		</div>
	);
}

function ProjectsSkeleton() {
	return (
		<div className="grid grid-cols-1 gap-4 md:gap-6 xl:grid-cols-2">
			{[0, 1].map((i) => (
				<Skeleton key={i} className="h-96 rounded-xl" />
			))}
		</div>
	);
}
