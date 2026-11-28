import { ChevronLeft, ChevronRight } from "lucide-react";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import { addDays, format } from "date-fns";
import {
  createItemComparator,
  itemDeadline,
  localDateKey,
  visibleStatus,
  type OrganatoItem,
  type WorkspaceSettings,
} from "@organato/domain/core";
import {
  deadlineStatusLabel,
  deadlineTime,
  describeDeadline,
} from "../lib/deadlineDisplay";
import { itemKindLabel } from "../lib/itemDisplay";
import { usePlannerClock } from "../lib/usePlannerClock";
import { PageHeader } from "../components/PageHeader";
import { TodoQuickCapture } from "../components/TodoQuickCapture";
import { AiNextAction } from "../components/ai/AiNextAction";
import { SubjectDot } from "../components/SubjectDot";
import { useOrganatoActions, useOrganatoData } from "../state/OrganatoProvider";

import {
  dateFromKey,
  dateKeyFromDate,
  monthDates,
  moveAnchor,
  weekdayLabels,
} from "./calendar/model";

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

function effortMinutes(item: OrganatoItem): number {
  if (item.estimatedMinutes) return item.estimatedMinutes;
  if (item.kind === "todo") return 15;
  if (item.classification === "checkpoint") return 30;
  if (item.classification === "both") return 150;
  return 120;
}

function WorkloadOverview({ today }: { today: Date }) {
  const { items, settings } = useOrganatoData();
  const [expanded, setExpanded] = useState(false);
  const start = localDateKey(today, settings.timezone);
  const days = useMemo(() => {
    const anchor = dateFromKey(start);
    const buckets = Array.from({ length: 14 }, (_, offset) => {
      const date = addDays(anchor, offset);
      return { date, key: dateKeyFromDate(date), count: 0, minutes: 0 };
    });
    const byKey = new Map(buckets.map((day) => [day.key, day]));
    for (const item of items) {
      if (
        item.archivedAt ||
        item.workingStatus === "completed" ||
        item.workingStatus === "submitted"
      )
        continue;
      const due = itemDeadline(item, settings.timezone);
      if (!due || due < today) continue;
      const bucket = byKey.get(
        item.dueDateLocal ?? localDateKey(due, settings.timezone),
      );
      if (!bucket) continue;
      bucket.count += 1;
      bucket.minutes += effortMinutes(item);
    }
    return buckets;
  }, [items, settings.timezone, today, start]);
  if (days.every(({ count }) => !count)) return null;
  const visible = expanded ? days : days.slice(0, 7);
  const maxMinutes = Math.max(240, ...days.map(({ minutes }) => minutes));
  return (
    <section className="planner-workload" aria-label="Upcoming workload">
      <header>
        <div>
          <h2>Upcoming workload</h2>
          <p>Time estimates use defaults where no estimate is set.</p>
        </div>
        <Link to="/calendar">Open calendar</Link>
      </header>
      <ul>
        {visible.map(({ date, key, count, minutes }) => (
          <li key={key}>
            <time dateTime={key}>{format(date, "EEE d MMM")}</time>
            <span className="planner-workload-track" aria-hidden="true">
              <span style={{ width: `${(minutes / maxMinutes) * 100}%` }} />
            </span>
            <span
              className={minutes > 240 ? "planner-workload-busy" : undefined}
            >
              {minutes ? formatEstimate(minutes) : "Nothing due"}
              {settings.showWorkloadStrip && count ? (
                <small> · {count} due</small>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
      {days.slice(7).some(({ count }) => count > 0) ? (
        <button
          type="button"
          className="text-button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Show 7 days" : "Show 14 days"}
        </button>
      ) : null}
    </section>
  );
}

function formatEstimate(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (!hours) return `${remainder} min`;
  return remainder ? `${hours} hr ${remainder} min` : `${hours} hr`;
}

function attentionItems(
  items: OrganatoItem[],
  today: Date,
  settings: Pick<WorkspaceSettings, "timezone" | "timeFormat">,
) {
  const { timezone } = settings;
  const soon = today.getTime() + 2 * 86_400_000;
  const stale = today.getTime() - 2 * 86_400_000;
  const compare = createItemComparator(today, timezone);
  const overdue: Array<{
    item: OrganatoItem;
    label: string;
    overdue: boolean;
    dateLabel?: string;
  }> = [];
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

function DeadlineList({
  deadlines,
  kind,
  previewSize,
  reviewLink,
  note,
  showHeading = true,
}: {
  deadlines: ReturnType<typeof attentionItems>["overdue"];
  kind: "today" | "overdue" | "next";
  previewSize?: number;
  reviewLink?: string;
  note?: string | undefined;
  showHeading?: boolean;
}) {
  const { settings, subjectsById } = useOrganatoData();
  const { dispatch } = useOrganatoActions();
  const [itemType, setItemType] = useState<"all" | OrganatoItem["kind"]>("all");
  const headingId = useId();
  const fullList = previewSize === undefined;
  const title =
    kind === "today" ? "Due today" : kind === "next" ? "Next due" : "Overdue";
  const showExactTime = kind !== "overdue" && !fullList;
  const section = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const showType =
    kind === "next" ||
    fullList ||
    (deadlines.some(({ item }) => item.kind === "todo") &&
      deadlines.some(({ item }) => item.kind === "work"));
  const visible = fullList
    ? deadlines.filter(
        ({ item }) => itemType === "all" || item.kind === itemType,
      )
    : deadlines.slice(0, previewSize);
  const groups = new Map<string, typeof visible>();
  for (const deadline of visible) {
    const due = itemDeadline(deadline.item, settings.timezone);
    const groupLabel =
      !fullList || !due
        ? ""
        : kind === "today"
          ? deadline.label
          : format(
              dateFromKey(localDateKey(due, settings.timezone)),
              "EEE d MMM yyyy",
            );
    const group = groups.get(groupLabel);
    if (group) group.push(deadline);
    else groups.set(groupLabel, [deadline]);
  }

  return (
    <section
      className={`home-deadlines${showExactTime ? " home-deadlines--featured" : ""}`}
      ref={section}
      tabIndex={-1}
      aria-labelledby={showHeading ? headingId : undefined}
      aria-label={showHeading ? undefined : title}
    >
      {showHeading ? (
        <header>
          <h2 id={headingId} ref={headingRef} tabIndex={-1}>
            {title}
          </h2>
          {kind !== "next" ? (
            <span className={kind === "overdue" ? "danger-text" : undefined}>
              {deadlines.length} {deadlines.length === 1 ? "item" : "items"}
            </span>
          ) : null}
        </header>
      ) : null}
      {fullList &&
      deadlines.some(({ item }) => item.kind === "work") &&
      deadlines.some(({ item }) => item.kind === "todo") ? (
        <label className="home-queue-filter">
          <span>Show</span>
          <select
            value={itemType}
            onChange={(event) =>
              setItemType(event.target.value as typeof itemType)
            }
          >
            <option value="all">All items</option>
            <option value="work">Assignments</option>
            <option value="todo">To-dos</option>
          </select>
          {itemType !== "all" ? (
            <span role="status">
              {visible.length} of {deadlines.length} items
            </span>
          ) : null}
        </label>
      ) : null}
      {[...groups].map(([heading, group]) => (
        <div className="home-deadline-group" key={heading}>
          {heading ? <h3>{heading}</h3> : null}
          <ul>
            {group.map(({ item, label, overdue, dateLabel }) => {
              const itemLabel = itemKindLabel(item);
              const subject = subjectsById.get(
                item.subjectId ?? "",
              )?.displayName;
              return (
                <li key={item.id} className="home-deadline-row">
                  {item.kind === "todo" ? (
                    <button
                      className="home-deadline-complete"
                      type="button"
                      aria-label={`Complete ${item.displayName}`}
                      onClick={(event) => {
                        const row = event.currentTarget.parentElement;
                        const next =
                          row?.nextElementSibling ??
                          row?.previousElementSibling;
                        const details = next?.querySelector<HTMLButtonElement>(
                          ".home-deadline-open",
                        );
                        (
                          details ??
                          (deadlines.length > 1 || fullList
                            ? (headingRef.current ?? section.current)
                            : document.querySelector<HTMLElement>(
                                ".home-page h1",
                              ))
                        )?.focus();
                        dispatch({
                          type: "patchItem",
                          id: item.id,
                          patch: {
                            workingStatus: "completed",
                            completedAt: new Date().toISOString(),
                          },
                        });
                      }}
                    >
                      <span aria-hidden="true" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="home-deadline-open"
                    aria-haspopup="dialog"
                    onClick={() => dispatch({ type: "select", id: item.id })}
                  >
                    <SubjectDot subjectId={item.subjectId} />
                    <span className="home-deadline-copy">
                      <strong>{item.displayName}</strong>
                      <small>
                        {dateLabel ? <span>{dateLabel} ·</span> : null}
                        <span>
                          {subject
                            ? showType
                              ? `${subject} · ${itemLabel}`
                              : subject
                            : itemLabel}
                        </span>
                        {(!fullList && !showExactTime) || overdue ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              className={overdue ? "danger-text" : undefined}
                            >
                              {label}
                            </span>
                          </>
                        ) : null}
                        {note ? (
                          <span className="deadline-note">{note}</span>
                        ) : null}
                      </small>
                    </span>
                    {showExactTime ? (
                      <span className="home-deadline-time">{label}</span>
                    ) : null}
                    <ChevronRight
                      className="home-deadline-arrow"
                      size={15}
                      aria-hidden="true"
                    />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {!visible.length ? (
        <p className="home-empty-state">No items match this view.</p>
      ) : null}
      {reviewLink &&
      previewSize !== undefined &&
      deadlines.length > previewSize ? (
        <Link
          id={`home-review-${kind}`}
          to={reviewLink}
          className="text-button"
        >
          Review {deadlines.length}{" "}
          {kind === "overdue" ? "overdue items" : "items due today"}
        </Link>
      ) : null}
    </section>
  );
}

function MiniCalendar({ today }: { today: Date }) {
  const { items, settings, subjectsById } = useOrganatoData();
  const { dispatch } = useOrganatoActions();
  const currentDateKey = localDateKey(today, settings.timezone);
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const pickedKey = (state as { homeCalendarDate?: string } | null)
    ?.homeCalendarDate;
  const selectedKey = pickedKey ?? currentDateKey;
  const setSelectedKey = (date: string | null) =>
    void navigate(
      { pathname, search, hash },
      {
        replace: true,
        preventScrollReset: true,
        state: { ...state, homeCalendarDate: date },
      },
    );
  const monthKey = selectedKey.slice(0, 7);
  const calendarDays = monthDates(selectedKey, settings.firstDayOfWeek);
  const itemsByDate = useMemo(() => {
    const grouped = new Map<string, OrganatoItem[]>();
    const compare = createItemComparator(today, settings.timezone);
    for (const item of items.toSorted(compare)) {
      if (item.archivedAt) continue;
      const due = itemDeadline(item, settings.timezone);
      if (!due) continue;
      const key = item.dueDateLocal ?? localDateKey(due, settings.timezone);
      const existing = grouped.get(key);
      if (existing) existing.push(item);
      else grouped.set(key, [item]);
    }
    return grouped;
  }, [items, settings.timezone, today]);
  const selectedItems = (itemsByDate.get(selectedKey) ?? []).slice(0, 3);
  return (
    <section className="mini-calendar" aria-label="Upcoming calendar">
      <header>
        <h2>{format(dateFromKey(selectedKey), "MMMM yyyy")}</h2>
        <div>
          <button
            aria-label="Previous month"
            onClick={() => setSelectedKey(moveAnchor(selectedKey, "month", -1))}
          >
            <ChevronLeft size={15} />
          </button>
          <button aria-label="Today" onClick={() => setSelectedKey(null)}>
            <span className="mini-today-label">Today</span>
          </button>
          <button
            aria-label="Next month"
            onClick={() => setSelectedKey(moveAnchor(selectedKey, "month", 1))}
          >
            <ChevronRight size={15} />
          </button>
        </div>
      </header>
      <div className="calendar-weekdays">
        {weekdayLabels(settings.firstDayOfWeek).map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>
      <div className="mini-calendar-grid" role="grid" aria-label="Month picker">
        {calendarDays.map((day) => {
          const key = dateKeyFromDate(day);
          const count = itemsByDate.get(key)?.length ?? 0;
          return (
            <button
              className={`${key === currentDateKey ? "today" : ""}${
                key === selectedKey ? " selected" : ""
              }${!key.startsWith(monthKey) ? " muted" : ""}`}
              key={key}
              role="gridcell"
              data-date-key={key}
              tabIndex={key === selectedKey ? 0 : -1}
              onKeyDown={(event) => {
                const offsets: Record<string, number> = {
                  ArrowLeft: -1,
                  ArrowRight: 1,
                  ArrowUp: -7,
                  ArrowDown: 7,
                };
                const offset = offsets[event.key];
                if (!offset) return;
                event.preventDefault();
                const targetKey = dateKeyFromDate(addDays(day, offset));
                const target = event.currentTarget
                  .closest(".mini-calendar-grid")
                  ?.querySelector<HTMLButtonElement>(
                    `[data-date-key="${targetKey}"]`,
                  );
                if (target) {
                  setSelectedKey(targetKey);
                  target.focus();
                }
              }}
              onClick={() => setSelectedKey(key)}
              aria-label={`${format(day, "EEEE d MMMM")}${
                count ? `, ${count} scheduled` : ""
              }`}
              aria-selected={key === selectedKey}
            >
              {day.getDate()}
              {count ? <span className="mini-event-count">{count}</span> : null}
            </button>
          );
        })}
      </div>
      <div className="mini-calendar-selection">
        <strong>{format(dateFromKey(selectedKey), "EEEE, d MMMM")}</strong>
        {selectedItems.length ? (
          selectedItems.map((item) => (
            <button
              key={item.id}
              onClick={() => dispatch({ type: "select", id: item.id })}
            >
              <SubjectDot subjectId={item.subjectId} />
              <span>{item.displayName}</span>
              <small>
                {subjectsById.get(item.subjectId ?? "")?.displayName ??
                  itemKindLabel(item)}
              </small>
            </button>
          ))
        ) : (
          <span>Nothing due.</span>
        )}
        <Link to={`/calendar?date=${selectedKey}`}>Open calendar</Link>
      </div>
    </section>
  );
}

function HomeTodoList({
  today,
  attentionIds,
}: {
  today: Date;
  attentionIds: Set<string>;
}) {
  const { items, subjectsById, settings } = useOrganatoData();
  const { dispatch } = useOrganatoActions();
  const todos = items
    .filter(
      (item) =>
        item.kind === "todo" &&
        !attentionIds.has(item.id) &&
        !item.archivedAt &&
        item.workingStatus !== "completed",
    )
    .toSorted(createItemComparator(today, settings.timezone))
    .slice(0, 3);
  return (
    <section className="today-list">
      <header>
        <h2>
          {items.some(
            (item) => item.kind === "todo" && attentionIds.has(item.id),
          )
            ? "Other to-dos"
            : "To-dos"}
        </h2>
        <Link to="/todo">All to-dos</Link>
      </header>
      {todos.map((todo) => {
        const deadline = describeDeadline(todo, today, settings);
        return (
          <div className="today-row" key={todo.id}>
            <input
              type="checkbox"
              checked={todo.workingStatus === "completed"}
              onChange={(event) =>
                dispatch({
                  type: "patchItem",
                  id: todo.id,
                  patch: {
                    workingStatus: event.target.checked
                      ? "completed"
                      : "not_started",
                    completedAt: event.target.checked
                      ? new Date().toISOString()
                      : null,
                  },
                })
              }
              aria-label={`Complete ${todo.displayName}`}
            />
            <button onClick={() => dispatch({ type: "select", id: todo.id })}>
              {todo.displayName}
              {deadline ? (
                <time dateTime={deadline.iso}>
                  {deadline.shortDate}
                  {deadline.time ? ` · ${deadline.time}` : ""}
                </time>
              ) : null}
            </button>
            <span>
              <SubjectDot subjectId={todo.subjectId} />
              {subjectsById.get(todo.subjectId ?? "")?.displayName}
            </span>
          </div>
        );
      })}
      {!todos.length ? (
        <p className="home-empty-state">
          {items.some(
            (item) => item.kind === "todo" && attentionIds.has(item.id),
          )
            ? "No other open to-dos."
            : "No open to-dos."}
        </p>
      ) : null}
    </section>
  );
}

function UpcomingList({
  today,
  risks,
  featuredAssignmentId,
}: {
  today: Date;
  risks: Map<string, string>;
  featuredAssignmentId?: string | undefined;
}) {
  const { items, subjectsById, settings } = useOrganatoData();
  const { dispatch } = useOrganatoActions();
  const limit = settings.upcomingAssignmentCount;
  const [expanded, setExpanded] = useState(false);
  const [expandedDays, setExpandedDays] = useState(new Set<string>());
  const groups = useMemo(() => {
    const active = items.filter(
      (item) =>
        item.kind === "work" &&
        item.id !== featuredAssignmentId &&
        !item.archivedAt &&
        item.workingStatus !== "completed" &&
        item.workingStatus !== "submitted",
    );
    const upcoming = active
      .flatMap((item) => {
        const due = itemDeadline(item, settings.timezone);
        return due &&
          due >= today &&
          localDateKey(due, settings.timezone) !==
            localDateKey(today, settings.timezone)
          ? [{ item, due }]
          : [];
      })
      .sort((a, b) => a.due.getTime() - b.due.getTime());
    const byDay = new Map<string, typeof upcoming>();
    for (const entry of upcoming) {
      const key = localDateKey(entry.due, settings.timezone);
      const scheduled = byDay.get(key);
      if (scheduled) scheduled.push(entry);
      else byDay.set(key, [entry]);
    }
    return [...byDay];
  }, [featuredAssignmentId, items, settings.timezone, today]);

  const previewDays = Math.min(3, limit);
  const itemsPerDay = Math.max(1, Math.floor(limit / Math.max(1, previewDays)));
  const visibleGroups = groups.slice(0, expanded ? limit : previewDays);
  if (!groups.length && featuredAssignmentId) return null;
  return (
    <section className="upcoming-list" aria-labelledby="home-upcoming-title">
      <header>
        <h2 id="home-upcoming-title">Upcoming assignments</h2>
        <Link to="/assignments?view=all">All assignments</Link>
      </header>
      {groups.length ? (
        <ol className="upcoming-days" id="home-upcoming-days">
          {visibleGroups.map(([key, entries]) => (
            <li key={key}>
              <time dateTime={key}>
                {format(dateFromKey(key), "EEE d MMM")}
              </time>
              <ul>
                {entries
                  .slice(
                    0,
                    expandedDays.has(key) ? entries.length : itemsPerDay,
                  )
                  .map(({ item, due }) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        aria-haspopup="dialog"
                        onClick={() =>
                          dispatch({ type: "select", id: item.id })
                        }
                      >
                        <SubjectDot subjectId={item.subjectId} />
                        <span>
                          {item.displayName}
                          <small>
                            {
                              subjectsById.get(item.subjectId ?? "")
                                ?.displayName
                            }
                          </small>
                          {risks.has(item.id) ? (
                            <small className="deadline-note">
                              {risks.get(item.id)}
                            </small>
                          ) : null}
                        </span>
                        <time dateTime={due.toISOString()}>
                          {item.dueHasExplicitTime
                            ? deadlineTime(due, settings)
                            : "All day"}
                        </time>
                      </button>
                    </li>
                  ))}
                {entries.length > itemsPerDay ? (
                  <li className="upcoming-overflow">
                    <button
                      type="button"
                      aria-expanded={expandedDays.has(key)}
                      onClick={() =>
                        setExpandedDays((days) => {
                          const next = new Set(days);
                          if (next.has(key)) next.delete(key);
                          else next.add(key);
                          return next;
                        })
                      }
                    >
                      {expandedDays.has(key)
                        ? "Show fewer"
                        : `Show ${entries.length - itemsPerDay} more`}{" "}
                      on {format(dateFromKey(key), "d MMM")}
                    </button>
                  </li>
                ) : null}
              </ul>
            </li>
          ))}
        </ol>
      ) : (
        <p className="home-empty-state">
          No upcoming assignments.{" "}
          <Link to="/assignments?new=1">Add an assignment</Link>
        </p>
      )}
      {Math.min(groups.length, limit) > previewDays ? (
        <button
          className="text-button"
          aria-controls="home-upcoming-days"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Show fewer days" : "Show more dates"}
        </button>
      ) : null}
    </section>
  );
}

export default function HomePage() {
  const { items, settings } = useOrganatoData();
  const today = usePlannerClock();
  const [searchParams] = useSearchParams();
  const queue = searchParams.get("deadlines");
  const isQueue = queue === "today" || queue === "overdue";
  const lastQueue = useRef<string | null>(null);
  const homeHeading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (isQueue) {
      homeHeading.current?.focus({ preventScroll: true });
      homeHeading.current?.scrollIntoView?.({ block: "start" });
    } else if (lastQueue.current) {
      const reviewLink = document.getElementById(
        `home-review-${lastQueue.current}`,
      );
      (reviewLink ?? homeHeading.current)?.focus();
    }
    lastQueue.current = isQueue ? queue : null;
  }, [isQueue, queue]);
  const deadlines = useMemo(
    () =>
      attentionItems(items, today, {
        timezone: settings.timezone,
        timeFormat: settings.timeFormat,
      }),
    [items, today, settings.timezone, settings.timeFormat],
  );
  const featured = deadlines.dueToday.length ? null : deadlines.nextDue;
  const attentionIds = useMemo(
    () =>
      new Set(
        [
          ...deadlines.overdue,
          ...deadlines.dueToday,
          ...(featured ? [featured] : []),
        ].map(({ item }) => item.id),
      ),
    [deadlines, featured],
  );
  const risks = useMemo(
    () =>
      new Map(deadlines.approaching.map(({ item, label }) => [item.id, label])),
    [deadlines],
  );
  const dateLabel = today.toLocaleDateString("en-AU", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: settings.timezone,
  });
  if (isQueue) {
    const title = queue === "today" ? "Due today" : "Overdue";
    const list = queue === "today" ? deadlines.dueToday : deadlines.overdue;
    return (
      <div className="page home-page home-deadline-queue">
        <PageHeader
          title={title}
          headingRef={homeHeading}
          meta={`${list.length} ${list.length === 1 ? "item" : "items"}`}
        />
        <Link to="/" className="text-button">
          Back to Home
        </Link>
        {list.length > 0 ? (
          <DeadlineList kind={queue} deadlines={list} showHeading={false} />
        ) : (
          <p className="home-empty-state">
            No {queue === "today" ? "items due today" : "overdue items"}.
          </p>
        )}
      </div>
    );
  }
  const hasItems = items.some((item) => !item.archivedAt);
  return (
    <div className="page home-page">
      <PageHeader
        title="Home"
        headingRef={homeHeading}
        meta={dateLabel}
        creation={
          hasItems && settings.showQuickTodo ? <TodoQuickCapture /> : null
        }
      />
      {!hasItems ? (
        <section className="home-empty">
          <h2>Your planner is empty</h2>
          <p>Add the first assignment or to-do you want to keep track of.</p>
          <Link className="new-button" to="/assignments?new=1">
            Add an assignment
          </Link>
          <Link className="text-button" to="/todo?new=1">
            Add a to-do
          </Link>
        </section>
      ) : (
        <div className="home-overview">
          <div className="home-schedule">
            {deadlines.overdue.length ||
            deadlines.dueToday.length ||
            featured ? (
              <div className="home-priority">
                {featured ? (
                  <DeadlineList
                    kind="next"
                    deadlines={[featured]}
                    note={risks.get(featured.item.id)}
                    previewSize={1}
                  />
                ) : null}
                {deadlines.dueToday.length ? (
                  <DeadlineList
                    kind="today"
                    deadlines={deadlines.dueToday}
                    previewSize={3}
                    reviewLink="/?deadlines=today"
                  />
                ) : null}
                {deadlines.overdue.length ? (
                  <DeadlineList
                    kind="overdue"
                    deadlines={deadlines.overdue}
                    previewSize={3}
                    reviewLink="/?deadlines=overdue"
                  />
                ) : null}
              </div>
            ) : null}
            <UpcomingList
              today={today}
              risks={risks}
              featuredAssignmentId={
                featured?.item.kind === "work" ? featured.item.id : undefined
              }
            />
          </div>
          <div className="home-support">
            <HomeTodoList today={today} attentionIds={attentionIds} />
            <div className="home-tools">
              {settings.showMiniCalendar ? (
                <MiniCalendar today={today} />
              ) : null}
              <AiNextAction />
            </div>
          </div>
        </div>
      )}
      <WorkloadOverview today={today} />
    </div>
  );
}
