import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { addDays, format } from "date-fns";
import {
  createItemComparator,
  itemDeadline,
  localDateKey,
  visibleStatus,
  type OrganatoItem,
  type WorkspaceSettings,
} from "@organato/domain/core";
import { deadlineStatusLabel, deadlineTime } from "../lib/deadlineDisplay";
import { PageHeader } from "../components/PageHeader";
import { AiQuickAdd } from "../components/ai/AiQuickAdd";
import { useAiAvailable } from "../components/ai/useAiSuggestion";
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

function useToday() {
  const [today, setToday] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setToday(new Date());
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return today;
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

function effortMinutes(item: OrganatoItem): number {
  if (item.estimatedMinutes) return item.estimatedMinutes;
  if (item.kind === "todo") return 15;
  if (item.classification === "checkpoint") return 30;
  if (item.classification === "both") return 150;
  return 120;
}

function ForecastStrip({ today }: { today: Date }) {
  const { items, settings } = useOrganatoData();
  const days = useMemo(() => {
    const buckets: Array<{ key: string; label: string; minutes: number }> = [];
    // Key buckets by workspace-local dates: UTC ISO slices shift work around
    // midnight for non-UTC timezones.
    const [year = 0, month = 1, dayOfMonth = 1] = localDateKey(
      today,
      settings.timezone,
    )
      .split("-")
      .map(Number);
    const anchor = new Date(Date.UTC(year, month - 1, dayOfMonth, 12));
    for (let offset = 0; offset < 14; offset += 1) {
      const day = new Date(anchor.getTime() + offset * 86_400_000);
      buckets.push({
        key: localDateKey(day, settings.timezone),
        label: day.toLocaleDateString("en-AU", {
          timeZone: settings.timezone,
          weekday: "narrow",
        }),
        minutes: 0,
      });
    }
    for (const item of items) {
      if (
        item.archivedAt ||
        item.workingStatus === "completed" ||
        item.workingStatus === "submitted"
      ) {
        continue;
      }
      const due = itemDeadline(item, settings.timezone);
      if (!due) continue;
      const key = localDateKey(due, settings.timezone);
      const bucket = buckets.find((entry) => entry.key === key);
      if (bucket) bucket.minutes += effortMinutes(item);
    }
    return buckets;
  }, [items, settings.timezone, today]);
  const max = Math.max(240, ...days.map((day) => day.minutes));
  const overloaded = days.filter((day) => day.minutes > 240);
  const total = days.reduce((sum, day) => sum + day.minutes, 0);
  if (!total) return null;
  return (
    <section className="forecast-strip" aria-label="Workload forecast">
      <h2>Estimated work over the next 14 days</h2>
      {overloaded.length ? (
        <p className="forecast-warning" role="status">
          More than four hours due on{" "}
          {overloaded
            .map(
              (day) => `${day.key.slice(5)} (${Math.round(day.minutes / 60)}h)`,
            )
            .join(", ")}
          . <Link to="/calendar">Open calendar</Link>
        </p>
      ) : null}
      <div className="forecast-bars" role="list" aria-label="Daily effort">
        {days.map((day) => (
          <div
            key={day.key}
            role="listitem"
            aria-label={`${day.key}: ${day.minutes} minutes estimated`}
            title={`${day.key}: ${day.minutes} min`}
          >
            <span
              aria-hidden="true"
              style={{ height: `${Math.max(2, (day.minutes / max) * 44)}px` }}
            />
            <small aria-hidden="true">{day.label}</small>
          </div>
        ))}
      </div>
    </section>
  );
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
  }> = [];
  const missedToday: typeof overdue = [];
  const approaching: typeof overdue = [];
  const dueToday: typeof overdue = [];
  const todayKey = localDateKey(today, timezone);
  for (const item of items.toSorted(compare)) {
    if (
      item.archivedAt ||
      ["completed", "submitted"].includes(item.workingStatus)
    )
      continue;
    const due = itemDeadline(item, timezone);
    if (!due) continue;
    const isDueToday = localDateKey(due, timezone) === todayKey;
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
  return { overdue: [...missedToday, ...overdue], approaching, dueToday };
}

function DeadlineList({
  deadlines,
  title,
  previewSize = 2,
  highlight = false,
}: {
  deadlines: ReturnType<typeof attentionItems>["overdue"];
  title: string;
  previewSize?: number;
  highlight?: boolean;
}) {
  const { subjectsById } = useOrganatoData();
  const { dispatch } = useOrganatoActions();
  const [expanded, setExpanded] = useState(false);
  const headingId = useId();
  const listId = useId();
  const visible = expanded ? deadlines : deadlines.slice(0, previewSize);
  return (
    <section
      className={`home-deadlines${highlight ? " home-deadlines--featured" : ""}`}
      aria-labelledby={headingId}
    >
      <header>
        <h2 id={headingId}>{title}</h2>
        {deadlines.length > 0 ? (
          <span className={title === "Overdue" ? "danger-text" : undefined}>
            {deadlines.length} {deadlines.length === 1 ? "item" : "items"}
          </span>
        ) : null}
      </header>
      {visible.length > 0 ? (
        <ul
          id={listId}
          className={expanded ? "home-deadlines-expanded" : undefined}
          tabIndex={expanded ? 0 : undefined}
        >
          {visible.map(({ item, label, overdue }) => (
            <li key={item.id}>
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => dispatch({ type: "select", id: item.id })}
              >
                <SubjectDot subjectId={item.subjectId} />
                <span>
                  {item.displayName}
                  <small>
                    {subjectsById.get(item.subjectId ?? "")?.displayName ??
                      (item.kind === "todo" ? "To-do" : "Assignment")}
                  </small>
                </span>
                <span className={overdue ? "danger-text" : undefined}>
                  {label}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="home-empty-state">No overdue work.</p>
      )}
      {deadlines.length > previewSize ? (
        <button
          type="button"
          className="text-button"
          aria-controls={listId}
          aria-expanded={expanded}
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? "Show fewer" : `Show all ${deadlines.length} items`}
        </button>
      ) : null}
    </section>
  );
}

function MiniCalendar({ today }: { today: Date }) {
  const { items, settings, subjectsById } = useOrganatoData();
  const { dispatch } = useOrganatoActions();
  const currentDateKey = localDateKey(today, settings.timezone);
  const [selectedKey, setSelectedKey] = useState(currentDateKey);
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
            onClick={() =>
              setSelectedKey((key) => moveAnchor(key, "month", -1))
            }
          >
            <ChevronLeft size={15} />
          </button>
          <button
            aria-label="Today"
            onClick={() => setSelectedKey(currentDateKey)}
          >
            <span className="mini-today-label">Today</span>
          </button>
          <button
            aria-label="Next month"
            onClick={() => setSelectedKey((key) => moveAnchor(key, "month", 1))}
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
              aria-pressed={key === selectedKey}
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
                  (item.kind === "todo" ? "To-do" : "Assignment")}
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
  const [name, setName] = useState("");
  const aiAvailable = useAiAvailable();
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
  const create = () => {
    if (!name.trim()) return;
    dispatch({ type: "addTodo", name: name.trim() });
    setName("");
  };
  return (
    <section className="today-list">
      <header>
        <h2>To-dos</h2>
        <Link to="/todo">All to-dos</Link>
      </header>
      {settings.showQuickTodo && aiAvailable ? (
        <AiQuickAdd variant="toolbar" />
      ) : settings.showQuickTodo ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            create();
          }}
        >
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Add a to-do…"
            aria-label="Quick add todo"
          />
          <button type="submit" className="text-button" disabled={!name.trim()}>
            Add
          </button>
        </form>
      ) : null}
      {todos.map((todo) => (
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
          </button>
          <span>
            <SubjectDot subjectId={todo.subjectId} />
            {subjectsById.get(todo.subjectId ?? "")?.displayName}
          </span>
        </div>
      ))}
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
  emphasizeNext,
}: {
  today: Date;
  risks: Map<string, string>;
  emphasizeNext: boolean;
}) {
  const { items, subjectsById, settings } = useOrganatoData();
  const { dispatch } = useOrganatoActions();
  const limit = settings.upcomingAssignmentCount;
  const [expanded, setExpanded] = useState(false);
  const groups = useMemo(() => {
    const active = items.filter(
      (item) =>
        item.kind === "work" &&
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
      .sort((a, b) => a.due.getTime() - b.due.getTime())
      .slice(0, limit);
    const byDay = new Map<string, typeof upcoming>();
    for (const entry of upcoming) {
      const key = localDateKey(entry.due, settings.timezone);
      const scheduled = byDay.get(key);
      if (scheduled) scheduled.push(entry);
      else byDay.set(key, [entry]);
    }
    return [...byDay];
  }, [items, limit, settings.timezone, today]);

  const preview = groups.slice(0, 3);
  const visibleGroups = expanded ? groups : preview;
  return (
    <section className="upcoming-list" aria-labelledby="home-upcoming-title">
      <header>
        <h2 id="home-upcoming-title">Upcoming assignments</h2>
        <Link to="/assignments">All assignments</Link>
      </header>
      {groups.length ? (
        <ol className="upcoming-days" id="home-upcoming-days">
          {visibleGroups.map(([key, entries], groupIndex) => (
            <li key={key}>
              <time dateTime={key}>
                {format(dateFromKey(key), "EEE d MMM")}
              </time>
              <ul>
                {entries.map(({ item, due }, entryIndex) => (
                  <li
                    className={
                      emphasizeNext && groupIndex === 0 && entryIndex === 0
                        ? "next-assignment"
                        : undefined
                    }
                    key={item.id}
                  >
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      onClick={() => dispatch({ type: "select", id: item.id })}
                    >
                      <SubjectDot subjectId={item.subjectId} />
                      <span>
                        {item.displayName}
                        <small>
                          {subjectsById.get(item.subjectId ?? "")?.displayName}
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
      {groups.length > preview.length ? (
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

function WorkloadStrip({ today }: { today: Date }) {
  const { items, settings } = useOrganatoData();
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(today, index);
    const dateKey = localDateKey(date, settings.timezone);
    const count = items.filter((item) => {
      if (
        item.archivedAt ||
        ["completed", "submitted"].includes(item.workingStatus)
      ) {
        return false;
      }
      const due = itemDeadline(item, settings.timezone);
      if (!due) return false;
      return localDateKey(due, settings.timezone) === dateKey;
    }).length;
    const level =
      count === 0
        ? "Clear"
        : count === 1
          ? "Low"
          : count < 4
            ? "Medium"
            : "High";
    return [format(date, "EEE d MMM"), level, count] as const;
  });
  if (days.every(([, , count]) => count === 0)) return null;
  return (
    <section className="workload-strip" aria-label="7-day item counts">
      <h2>
        Items due over the next 7 days <Link to="/calendar">Open calendar</Link>
      </h2>
      <div>
        {days.map(([date, level, count]) => (
          <span key={date}>
            <small>{date}</small>
            <strong>{level}</strong>
            <em>
              <i className={`workload-level workload-${level.toLowerCase()}`} />
              {count} {count === 1 ? "item" : "items"}
            </em>
          </span>
        ))}
      </div>
    </section>
  );
}

export default function HomePage() {
  const { items, settings } = useOrganatoData();
  const today = useToday();
  const deadlines = useMemo(
    () =>
      attentionItems(items, today, {
        timezone: settings.timezone,
        timeFormat: settings.timeFormat,
      }),
    [items, today, settings.timezone, settings.timeFormat],
  );
  const attentionIds = useMemo(
    () =>
      new Set(
        [...deadlines.overdue, ...deadlines.dueToday].map(
          ({ item }) => item.id,
        ),
      ),
    [deadlines],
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
  return (
    <div className="page home-page">
      <PageHeader title="Home" meta={dateLabel} />
      {!items.some((item) => !item.archivedAt) ? (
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
          {deadlines.overdue.length || deadlines.dueToday.length ? (
            <div className="home-priority">
              {deadlines.dueToday.length ? (
                <DeadlineList
                  title="Due today"
                  deadlines={deadlines.dueToday}
                  highlight
                />
              ) : null}
              {deadlines.overdue.length ? (
                <DeadlineList
                  title="Overdue"
                  deadlines={deadlines.overdue}
                  previewSize={deadlines.dueToday.length ? 1 : 2}
                />
              ) : null}
            </div>
          ) : null}
          <UpcomingList
            today={today}
            risks={risks}
            emphasizeNext={!deadlines.dueToday.length}
          />
          <HomeTodoList today={today} attentionIds={attentionIds} />
          <div className="home-tools">
            {settings.showMiniCalendar ? <MiniCalendar today={today} /> : null}
            <AiNextAction />
          </div>
        </div>
      )}
      {settings.showWorkloadStrip ? <WorkloadStrip today={today} /> : null}
      <ForecastStrip today={today} />
    </div>
  );
}
