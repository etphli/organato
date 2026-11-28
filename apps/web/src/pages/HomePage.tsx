import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useSearchParams } from "react-router-dom";
import { addDays, format } from "date-fns";
import {
  createItemComparator,
  itemDeadline,
  localDateKey,
  type OrganatoItem,
} from "@organato/domain/core";
import { deadlineTime, describeDeadline } from "../lib/deadlineDisplay";
import { usePlannerClock } from "../lib/usePlannerClock";
import { PageHeader } from "../components/PageHeader";
import { TodoQuickCapture } from "../components/TodoQuickCapture";
import { AiNextAction } from "../components/ai/AiNextAction";
import { SubjectDot } from "../components/SubjectDot";
import { useOrganatoActions, useOrganatoData } from "../state/OrganatoProvider";

import { dateFromKey, dateKeyFromDate } from "./calendar/model";

import { buildHomeDeadlines } from "./homeDeadlines";
import { HomeDeadlineList } from "./HomeDeadlineList";
import { HomeCalendarPreview } from "./HomeCalendarPreview";
import { CreateTodoControl, type NewTodoItem } from "./CreateWorkForm";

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
          <p>Estimated effort by due date. Uses defaults where needed.</p>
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
    <section className="today-list" data-dialog-list tabIndex={-1}>
      <header>
        <h2>
          {items.some(
            (item) => item.kind === "todo" && attentionIds.has(item.id),
          )
            ? "Other to-dos"
            : "To-dos"}
        </h2>
        <Link to="/todo" data-dialog-list-fallback>
          All to-dos
        </Link>
      </header>
      {todos.map((todo) => {
        const deadline = describeDeadline(todo, today, settings);
        return (
          <div className="today-row" key={todo.id}>
            <label className="home-todo-check">
              <input
                type="checkbox"
                checked={todo.workingStatus === "completed"}
                onChange={({ currentTarget }) => {
                  const row = currentTarget.closest(".today-row");
                  const neighbor =
                    row?.nextElementSibling?.querySelector<HTMLButtonElement>(
                      ".home-todo-open",
                    ) ??
                    row?.previousElementSibling?.querySelector<HTMLButtonElement>(
                      ".home-todo-open",
                    );
                  (
                    neighbor ?? row?.closest(".today-list")?.querySelector("a")
                  )?.focus();
                  dispatch({
                    type: "patchItem",
                    id: todo.id,
                    patch: {
                      workingStatus: currentTarget.checked
                        ? "completed"
                        : "not_started",
                      completedAt: currentTarget.checked
                        ? new Date().toISOString()
                        : null,
                    },
                  });
                }}
                aria-label={`Complete ${todo.displayName}`}
              />
            </label>
            <button
              className="home-todo-open"
              data-dialog-item={todo.id}
              data-dialog-return-target
              onClick={() => dispatch({ type: "select", id: todo.id })}
            >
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
                            : "No set time"}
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
  const { items, settings, subjects } = useOrganatoData();
  const { dispatch } = useOrganatoActions();
  const [createdTodoId, setCreatedTodoId] = useState<string | null>(null);
  const createTodo = useCallback(
    (item: NewTodoItem) => {
      dispatch({
        type: "addTodo",
        ...item,
        onCreated: setCreatedTodoId,
      });
    },
    [dispatch],
  );
  const today = usePlannerClock();
  const [searchParams] = useSearchParams();
  useEffect(() => {
    if (!createdTodoId || searchParams.get("new") === "1") return;
    dispatch({ type: "select", id: createdTodoId });
    setCreatedTodoId(null);
  }, [createdTodoId, dispatch, searchParams]);
  const queue = searchParams.get("deadlines");
  const isQueue =
    queue === "today" || queue === "overdue" || queue === "missed-today";
  const queueOpener = useRef<string | null>(null);
  const homeHeading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (isQueue) {
      homeHeading.current?.focus({ preventScroll: true });
      homeHeading.current?.scrollIntoView?.({ block: "start" });
      queueOpener.current =
        queue === "missed-today" ? "home-missed-today" : `home-review-${queue}`;
    } else if (queueOpener.current) {
      const reviewLink = document.getElementById(queueOpener.current);
      (reviewLink ?? homeHeading.current)?.focus();
      queueOpener.current = null;
    }
  }, [isQueue, queue]);
  const deadlines = useMemo(
    () =>
      buildHomeDeadlines(items, today, {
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
    const title =
      queue === "today"
        ? "Still due today"
        : queue === "missed-today"
          ? "Missed today"
          : "Overdue";
    const list =
      queue === "today"
        ? deadlines.dueToday
        : queue === "missed-today"
          ? deadlines.missedToday
          : deadlines.overdue;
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
          <HomeDeadlineList
            key={queue}
            pageHeading={homeHeading}
            kind={queue === "today" ? "today" : "overdue"}
            deadlines={list}
            showHeading={false}
          />
        ) : (
          <p className="home-empty-state">
            {queue === "missed-today"
              ? "No deadlines missed today."
              : queue === "today"
                ? "No items due today."
                : "No overdue items."}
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
        actions={
          hasItems && settings.showQuickTodo ? (
            <CreateTodoControl
              label="Add to-do"
              subjects={subjects}
              timezone={settings.timezone}
              calendarDefault={settings.todoCalendarDefault}
              remindersDefault={settings.todoRemindersDefault}
              settings={settings}
              onCreate={createTodo}
            />
          ) : null
        }
      />
      {!hasItems ? (
        <section className="planner-empty">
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
                  <HomeDeadlineList
                    pageHeading={homeHeading}
                    kind="next"
                    deadlines={[featured]}
                    note={risks.get(featured.item.id)}
                    previewSize={1}
                    missedToday={deadlines.missedToday.length}
                  />
                ) : null}
                {deadlines.dueToday.length ? (
                  <HomeDeadlineList
                    pageHeading={homeHeading}
                    kind="today"
                    deadlines={deadlines.dueToday}
                    previewSize={3}
                    reviewLink="/?deadlines=today"
                    missedToday={deadlines.missedToday.length}
                  />
                ) : null}
                {deadlines.overdue.length ? (
                  <HomeDeadlineList
                    pageHeading={homeHeading}
                    kind="overdue"
                    deadlines={deadlines.overdue}
                    previewSize={3}
                    reviewLink="/?deadlines=overdue"
                  />
                ) : null}
              </div>
            ) : null}
            {settings.showQuickTodo ? (
              <div className="home-quick-capture">
                <TodoQuickCapture />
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
              <WorkloadOverview today={today} />
              {settings.showMiniCalendar ? (
                <HomeCalendarPreview today={today} />
              ) : null}
              <AiNextAction />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
