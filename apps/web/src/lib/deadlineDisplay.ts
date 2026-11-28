import {
  daysBetweenLocalDates,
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
  if (due && visibleStatus(item, now, settings.timezone) === "overdue") {
    const days = daysBetweenLocalDates(now, due, settings.timezone);
    if (days === 0) return `Overdue since ${deadlineTime(due, settings)}`;
    if (days === -1)
      return item.dueHasExplicitTime
        ? `Overdue since yesterday at ${deadlineTime(due, settings)}`
        : "Due yesterday";
  }
  const label = daysRemainingLabel(due, now, settings.timezone);
  if (label === "Today") return "Due today";
  if (label === "1 day") return "Due tomorrow";
  return /^\d+ days$/.test(label) ? `Due in ${label}` : label;
}

export function describeDeadline(
  item: OrganatoItem,
  now: Date,
  settings: DatePreferences,
) {
  const due = itemDeadline(item, settings.timezone);
  if (!due) return null;
  const { timezone } = settings;
  const dateKey = localDateKey(due, timezone);
  const currentKey = localDateKey(now, timezone);
  const overdue = visibleStatus(item, now, timezone) === "overdue";
  const relative =
    item.workingStatus === "completed" || item.workingStatus === "submitted"
      ? null
      : deadlineStatusLabel(item, now, settings);
  const calendarDate = (includeYear: boolean) =>
    due.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      timeZone: timezone,
      ...(includeYear ? { year: "numeric" } : {}),
    });
  return {
    iso: due.toISOString(),
    date: calendarDate(true),
    shortDate: calendarDate(dateKey.slice(0, 4) !== currentKey.slice(0, 4)),
    isToday: dateKey === currentKey,
    time: item.dueHasExplicitTime ? deadlineTime(due, settings) : null,
    relative,
    overdue,
  };
}
