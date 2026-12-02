import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Inbox } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "#/components/empty-state";
import { type RowTask, TaskRow } from "#/components/overview/task-row";
import { TaskDetailDialog } from "#/components/task-detail";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#/components/ui/card";
import { Skeleton } from "#/components/ui/skeleton";
import { daysBetween, formatShortDay, plural } from "#/lib/format";
import { cn } from "#/lib/utils";
import { inboxQuery } from "#/server/stats";

export const Route = createFileRoute("/_authed/inbox")({
	loader: ({ context }) => context.queryClient.ensureQueryData(inboxQuery()),
	pendingComponent: InboxSkeleton,
	component: InboxPage,
});

// Every open capture in the Inbox space, newest first. Open one to file it:
// the edit dialog moves it to a real list, which takes it off this page.
function InboxPage() {
	const { data } = useSuspenseQuery(inboxQuery());
	const [editing, setEditing] = useState<RowTask | null>(null);
	const { tasks, today } = data;
	if (tasks.length === 0) {
		return (
			<EmptyState
				icon={Inbox}
				title="Inbox zero"
				description="Nothing waiting to be filed. Quick captures land here."
			/>
		);
	}
	// The list pill only helps when the Inbox has more than one list.
	const oneList = new Set(tasks.map((t) => t.listId)).size === 1;
	return (
		<Card>
			<CardHeader>
				<CardTitle>
					Inbox
					<span className="ml-2 font-normal text-muted-foreground tabular-nums">
						{tasks.length.toLocaleString()}
					</span>
				</CardTitle>
				<CardDescription>
					Captures waiting to be filed, newest first. Open one to move it to a
					list.
				</CardDescription>
			</CardHeader>
			<CardContent>
				<ul className="grid grid-cols-1 gap-1.5">
					{tasks.map((t) => (
						<TaskRow
							key={t.id}
							task={oneList ? { ...t, category: null } : t}
							onOpen={setEditing}
							end={
								<span className="flex shrink-0 items-baseline gap-2 text-xs text-muted-foreground tabular-nums">
									{t.due && (
										<span
											className={cn(
												t.due < today && "font-medium text-destructive",
											)}
										>
											Due {t.due === today ? "today" : formatShortDay(t.due)}
										</span>
									)}
									<span className="w-20 text-right">
										{age(daysBetween(t.created, today))}
									</span>
								</span>
							}
						/>
					))}
				</ul>
			</CardContent>
			<TaskDetailDialog task={editing} onClose={() => setEditing(null)} />
		</Card>
	);
}

// How long ago it was captured.
function age(days: number) {
	if (days <= 0) return "Today";
	if (days === 1) return "Yesterday";
	return `${plural(days, "day")} ago`;
}

function InboxSkeleton() {
	return <Skeleton className="h-64 w-full rounded-xl" />;
}
