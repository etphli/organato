import {
  daysRemainingLabel,
  itemDeadline,
  localDateKey,
  visibleStatus,
} from "@organato/domain/core";
import type { OrganatoItem, WorkspaceSettings } from "@organato/domain";

type DatePreferences = Pick<WorkspaceSettings, "timezone" | "timeFormat">;

export function deadlineTime(
  deadline: Date,
  { timezone, timeFormat }: DatePreferences,
): string {
  return deadline.toLocaleTimeString("en-AU", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
    hour12: timeFormat === "12h",
  });
}

export function deadlineDateTime(
  deadline: Date | null,
  settings: DatePreferences,
  includeTime: boolean,
): string {
  if (!deadline) return "No due date";
  const date = deadline.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: settings.timezone,
  });
  return includeTime ? `${date}, ${deadlineTime(deadline, settings)}` : date;
}

export function deadlineStatusLabel(
  item: OrganatoItem,
  now: Date,
  settings: DatePreferences,
): string {
  const due = itemDeadline(item, settings.timezone);
  const overnight =
    due &&
    localDateKey(due, settings.timezone) !==
      localDateKey(now, settings.timezone);
  if (
    due &&
    !overnight &&
    visibleStatus(item, now, settings.timezone) === "overdue"
  ) {
    return `Overdue since ${deadlineTime(due, settings)}`;
  }
  const label = daysRemainingLabel(due, now, settings.timezone);
  if (label === "Today") return "Due today";
  if (label === "1 day") return "Due tomorrow";
  return /^\d+ days$/.test(label) ? `Due in ${label}` : label;
}
