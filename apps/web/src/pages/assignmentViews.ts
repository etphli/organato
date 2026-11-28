import {
  createItemComparator,
  itemDeadline,
  localDateKey,
  visibleStatus,
  type OrganatoItem,
  type SavedView,
  type WorkspaceSettings,
} from "@organato/domain/core";

export const assignmentViewOptions = [
  { value: "active", label: "Active assignments", triggerLabel: "Active" },
  { value: "due-today", label: "Due today", triggerLabel: "Today" },
  { value: "past-due", label: "Overdue assignments", triggerLabel: "Overdue" },
  { value: "all", label: "All assignments", triggerLabel: "All" },
];

function isActiveAssignment(
  status: ReturnType<typeof visibleStatus>,
  showSubmitted: boolean,
): boolean {
  return status !== "completed" && (status !== "submitted" || showSubmitted);
}

function matchesSavedAssignment(
  item: OrganatoItem,
  filters: SavedView["filters"] | undefined,
  status: ReturnType<typeof visibleStatus>,
  now: Date,
  timezone: string,
) {
  if (!filters) return true;
  if (filters.statuses?.length && !filters.statuses.includes(status))
    return false;
  if (filters.kinds?.length && !filters.kinds.includes(item.kind)) return false;
  if (
    filters.classifications?.length &&
    !filters.classifications.includes(item.classification)
  )
    return false;
  if (filters.sources?.length && !filters.sources.includes(item.sourceType))
    return false;
  if (
    filters.subjectIds?.length &&
    (!item.subjectId || !filters.subjectIds.includes(item.subjectId))
  )
    return false;
  const deadline = itemDeadline(item, timezone);
  switch (filters.due) {
    case "overdue":
      return status === "overdue";
    case "unscheduled":
      return deadline === null;
    case "today":
      return (
        deadline !== null &&
        localDateKey(deadline, timezone) === localDateKey(now, timezone)
      );
    case "this_week":
      return (
        (Boolean(filters.statuses?.length) ||
          (status !== "submitted" && status !== "completed")) &&
        deadline !== null &&
        deadline.getTime() >= now.getTime() &&
        deadline.getTime() <= now.getTime() + 7 * 86_400_000
      );
    default:
      return true;
  }
}

type AssignmentFilters = SavedView["filters"];

export function assignmentScopeFilters(
  id: string,
  showCompleted: boolean,
  showSubmitted: boolean,
): AssignmentFilters | undefined {
  switch (id) {
    case "active":
      return {
        statuses: [
          "not_started",
          "in_progress",
          "overdue",
          ...(showCompleted ? ["completed" as const] : []),
          ...(showSubmitted ? ["submitted" as const] : []),
        ],
      };
    case "due-today":
      return { due: "today", statuses: ["not_started", "in_progress"] };
    case "past-due":
      return { due: "overdue" };
    default:
      return undefined;
  }
}

export function buildAssignmentView(
  assignments: OrganatoItem[],
  filters: AssignmentFilters | undefined,
  priority: string,
  now: Date,
  settings: Pick<WorkspaceSettings, "timezone" | "showSubmittedActive">,
) {
  const today = assignmentScopeFilters("due-today", false, false);
  const result: OrganatoItem[] = [];
  let activeCount = 0;
  let completedCount = 0;
  let todayCount = 0;
  let overdueCount = 0;
  for (const item of assignments) {
    const status = visibleStatus(item, now, settings.timezone);
    if (isActiveAssignment(status, settings.showSubmittedActive))
      activeCount += 1;
    if (status === "completed") completedCount += 1;
    if (status === "overdue") overdueCount += 1;
    else if (
      matchesSavedAssignment(item, today, status, now, settings.timezone)
    )
      todayCount += 1;
    if (priority && item.priority !== priority) continue;
    if (matchesSavedAssignment(item, filters, status, now, settings.timezone))
      result.push(item);
  }
  return { result, activeCount, completedCount, todayCount, overdueCount };
}

export function assignmentsInDeadlineOrder(
  items: OrganatoItem[],
  now: Date,
  timezone: string,
) {
  const today = localDateKey(now, timezone);
  const compareEqualDeadlines = createItemComparator(now, timezone);
  return items
    .map((item) => {
      const deadline = itemDeadline(item, timezone);
      const status = visibleStatus(item, now, timezone);
      const finished = status === "completed" || status === "submitted";
      const order = finished
        ? 4
        : !deadline
          ? 3
          : status === "overdue"
            ? 1
            : localDateKey(deadline, timezone) === today
              ? 0
              : 2;
      return {
        item,
        order,
        deadline: deadline?.getTime() ?? Number.POSITIVE_INFINITY,
      };
    })
    .sort(
      (first, second) =>
        first.order - second.order ||
        (first.order === 1
          ? second.deadline - first.deadline
          : first.deadline - second.deadline) ||
        compareEqualDeadlines(first.item, second.item),
    )
    .map(({ item }) => item);
}
