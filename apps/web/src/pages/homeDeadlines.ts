import { format } from "date-fns";
import {
  createItemComparator,
  itemDeadline,
  localDateKey,
  visibleStatus,
  type OrganatoItem,
  type WorkspaceSettings,
} from "@organato/domain/core";
import { deadlineStatusLabel, deadlineTime } from "../lib/deadlineDisplay";
import { dateFromKey } from "./calendar/model";

export interface HomeDeadline {
  item: OrganatoItem;
  label: string;
  overdue: boolean;
  dateLabel?: string;
}

function movedCloserByCanvas(item: OrganatoItem, now: Date): boolean {
  const weekAgo = now.getTime() - 7 * 86_400_000;
  return (item.history ?? []).some((entry) => {
    if (entry.action !== "canvas_source_updated") return false;
    if (Date.parse(entry.createdAt) < weekAgo) return false;
    const before = Date.parse(String(entry.before?.dueAt ?? ""));
    const after = Date.parse(String(entry.after?.dueAt ?? ""));
    return Number.isFinite(before) && Number.isFinite(after) && after < before;
  });
}

export function buildHomeDeadlines(
  items: OrganatoItem[],
  today: Date,
  settings: Pick<WorkspaceSettings, "timezone" | "timeFormat">,
) {
  const { timezone } = settings;
  const soon = today.getTime() + 2 * 86_400_000;
  const stale = today.getTime() - 2 * 86_400_000;
  const compare = createItemComparator(today, timezone);
  const overdue: HomeDeadline[] = [];
  const missedToday: typeof overdue = [];
  const approaching: typeof overdue = [];
  const dueToday: typeof overdue = [];
  const todayKey = localDateKey(today, timezone);
  let next: { item: OrganatoItem; due: Date } | undefined;
  for (const item of items.toSorted(compare)) {
    if (
      item.archivedAt ||
      ["completed", "submitted"].includes(item.workingStatus)
    )
      continue;
    const due = itemDeadline(item, timezone);
    if (!due) continue;
    const isDueToday = localDateKey(due, timezone) === todayKey;
    if (!isDueToday && due > today && (!next || due < next.due)) {
      next = { item, due };
    }
    if (visibleStatus(item, today, timezone) === "overdue") {
      const missed = isDueToday ? missedToday : overdue;
      missed.push({
        item,
        label: deadlineStatusLabel(item, today, settings),
        overdue: true,
      });
    } else if (isDueToday) {
      dueToday.push({
        item,
        label: item.dueHasExplicitTime
          ? deadlineTime(due, settings)
          : "All day",
        overdue: false,
      });
    } else if (
      due.getTime() <= soon &&
      item.workingStatus === "not_started" &&
      Date.parse(item.createdAt) < stale
    ) {
      approaching.push({
        item,
        label: "Due soon, not started",
        overdue: false,
      });
    } else if (movedCloserByCanvas(item, today)) {
      approaching.push({
        item,
        label: "Canvas moved the deadline earlier",
        overdue: false,
      });
    }
  }
  const nextDue = next
    ? {
        item: next.item,
        label: next.item.dueHasExplicitTime
          ? deadlineTime(next.due, settings)
          : "No set time",
        dateLabel: format(
          dateFromKey(localDateKey(next.due, timezone)),
          "EEE d MMM",
        ),
        overdue: false,
      }
    : null;
  return {
    overdue: [...missedToday, ...overdue],
    approaching,
    dueToday,
    nextDue,
  };
}

export function previewTodayDeadlines(
  deadlines: HomeDeadline[],
  count: number,
) {
  const preview = deadlines.slice(0, count);
  if (count < 2 || deadlines.length <= count) return preview;
  const priority = deadlines.find(({ item }) => item.priority === "urgent");
  const assignment = deadlines.find(({ item }) => item.kind === "work");
  const featured = [preview[0], priority, assignment].filter(
    (deadline): deadline is HomeDeadline => Boolean(deadline),
  );
  const selected = new Set(
    [...new Set([...featured, ...preview])].slice(0, count),
  );
  return deadlines.filter((deadline) => selected.has(deadline));
}
