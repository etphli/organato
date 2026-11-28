import { format } from "date-fns";
import { useLocation, useNavigate } from "react-router-dom";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createItemComparator,
  itemDeadline,
  localDateKey,
  type OrganatoItem,
  visibleStatus,
} from "@organato/domain/core";
import { usePlannerClock } from "../lib/usePlannerClock";
import { PageHeader } from "../components/PageHeader";
import { TodoQuickCapture } from "../components/TodoQuickCapture";
import { useOrganatoActions, useOrganatoData } from "../state/OrganatoProvider";
import { CreateTodoControl, type NewTodoItem } from "./CreateWorkForm";
import { dateFromKey } from "./calendar/model";
import { TodoRow } from "./TodoRow";

import "./todo.css";

const todoPageSize = 50;
const todoShowCompletedKey = "organato-todo-show-completed-v1";

function loadShowCompletedPreference(): boolean {
  try {
    return localStorage.getItem(todoShowCompletedKey) === "true";
  } catch {
    return false;
  }
}

const todoGroups = {
  today: "Still due today",
  overdue: "Overdue",
  upcoming: "Upcoming",
  undated: "No due date",
  completed: "Completed",
} as const;

type TodoGroup = keyof typeof todoGroups;
const emptyTodoGroup: Record<TodoGroup, string> = {
  today: "No to-dos are still due today.",
  overdue: "No to-dos are overdue.",
  upcoming: "No upcoming to-dos.",
  undated: "Every active to-do has a date.",
  completed: "No completed to-dos to show.",
};
const todoGroupOrder = Object.keys(todoGroups) as TodoGroup[];

function todoGroup(todo: OrganatoItem, now: Date, timezone: string): TodoGroup {
  if (todo.workingStatus === "completed") return "completed";
  if (visibleStatus(todo, now, timezone) === "overdue") return "overdue";
  const due = itemDeadline(todo, timezone);
  if (!due) return "undated";
  return localDateKey(due, timezone) === localDateKey(now, timezone)
    ? "today"
    : "upcoming";
}

export default function TodoPage() {
  const { items, subjects, settings } = useOrganatoData();
  const { dispatch } = useOrganatoActions();
  const [pageIndex, setPageIndex] = useState(0);
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const selectedGroup =
    (state as { todoGroup?: TodoGroup } | null)?.todoGroup ?? null;
  const setSelectedGroup = useCallback(
    (group: TodoGroup | null) => {
      if (selectedGroup === group) return;
      void navigate(
        { pathname, search, hash },
        {
          replace: true,
          preventScrollReset: true,
          state: { ...state, todoGroup: group },
        },
      );
    },
    [hash, navigate, pathname, search, selectedGroup, state],
  );
  const now = usePlannerClock();
  const listRef = useRef<HTMLElement>(null);
  const [createdTodoId, setCreatedTodoId] = useState<string | null>(null);
  const [focusTaskId, setFocusTaskId] = useState<string | null>(null);
  const [showCompleted, setShowCompleted] = useState(
    loadShowCompletedPreference,
  );
  const todos = useMemo(() => {
    const compare = createItemComparator(now, settings.timezone);
    return items
      .filter((item) => {
        if (item.kind !== "todo" || item.archivedAt) return false;
        if (!showCompleted && item.workingStatus === "completed") return false;
        return true;
      })
      .map((todo) => {
        const group = todoGroup(todo, now, settings.timezone);
        const due = itemDeadline(todo, settings.timezone);
        return {
          todo,
          group,
          scheduledAt:
            group === "today" || group === "upcoming"
              ? (due?.getTime() ?? 0)
              : 0,
          upcomingDay:
            group === "upcoming" && due
              ? localDateKey(due, settings.timezone)
              : "",
        };
      })
      .toSorted(
        (first, second) =>
          todoGroupOrder.indexOf(first.group) -
            todoGroupOrder.indexOf(second.group) ||
          first.scheduledAt - second.scheduledAt ||
          Number(second.todo.pinned) - Number(first.todo.pinned) ||
          compare(first.todo, second.todo),
      );
  }, [items, now, settings.timezone, showCompleted]);
  const activeCount = useMemo(
    () =>
      items.filter(
        (item) =>
          item.kind === "todo" &&
          !item.archivedAt &&
          item.workingStatus !== "completed",
      ).length,
    [items],
  );
  const completedCount = items.filter(
    (item) =>
      item.kind === "todo" &&
      !item.archivedAt &&
      item.workingStatus === "completed",
  ).length;
  const hasTodos = activeCount + completedCount > 0;
  const groups = todoGroupOrder
    .map((key) => ({
      label: todoGroups[key],
      key,
      count: todos.filter(({ group }) => group === key).length,
    }))
    .filter(({ count, key }) => count > 0 || key === selectedGroup);
  const activeGroup = selectedGroup;
  useEffect(() => {
    if (!createdTodoId) return;
    const created = todos.find(({ todo }) => todo.id === createdTodoId);
    if (!created) {
      const other = items.find(
        (item) => item.id === createdTodoId && item.kind !== "todo",
      );
      if (other) {
        dispatch({ type: "select", id: other.id });
        setCreatedTodoId(null);
      }
      return;
    }
    setCreatedTodoId(null);
    const nextGroup = activeGroup === null ? null : created.group;
    const nextList =
      nextGroup === null
        ? todos
        : todos.filter(({ group }) => group === nextGroup);
    const position = nextList.findIndex(
      ({ todo }) => todo.id === created.todo.id,
    );
    setSelectedGroup(nextGroup);
    setPageIndex(Math.floor(position / todoPageSize));
    setFocusTaskId(created.todo.id);
  }, [activeGroup, createdTodoId, dispatch, items, setSelectedGroup, todos]);
  useEffect(() => {
    if (!focusTaskId) return;
    const target = document.getElementById(`todo-title-${focusTaskId}`);
    if (!target) return;
    setFocusTaskId(null);
    target.focus({ preventScroll: true });
    target.closest(".todo-record")?.scrollIntoView?.({ block: "center" });
  }, [activeGroup, focusTaskId, pageIndex]);
  const filteredTodos =
    activeGroup === null
      ? todos
      : todos.filter(({ group }) => group === activeGroup);
  const pageCount = Math.max(1, Math.ceil(filteredTodos.length / todoPageSize));
  const visibleTodos = filteredTodos
    .slice(pageIndex * todoPageSize, (pageIndex + 1) * todoPageSize)
    .map((record, index) => ({ ...record, index }));
  useEffect(() => {
    setPageIndex((current) => Math.min(current, pageCount - 1));
  }, [pageCount]);
  const toggleCompleted = () => {
    setShowCompleted((current) => {
      const next = !current;
      try {
        localStorage.setItem(todoShowCompletedKey, String(next));
      } catch {
        // The list still works when browser storage is unavailable.
      }
      return next;
    });
    if (activeGroup === "completed") setSelectedGroup(null);
    setPageIndex(0);
  };
  const createFromDialog = useCallback(
    (item: NewTodoItem) => {
      dispatch({
        type: "addTodo",
        onCreated: setCreatedTodoId,
        name: item.name,
        dueAt: item.dueAt,
        dueDateLocal: item.dueDateLocal,
        dueHasExplicitTime: item.dueHasExplicitTime,
        subjectId: item.subjectId,
        priority: item.priority,
        recurrenceRule: item.recurrenceRule,
        calendarEnabled: item.calendarEnabled,
        remindersEnabled: item.remindersEnabled,
      });
      setPageIndex(0);
    },
    [dispatch],
  );
  const advanceFocus = (index: number) => {
    if (showCompleted) return;
    const controls =
      listRef.current?.querySelectorAll<HTMLButtonElement>(".todo-check");
    const next = controls?.[index + 1] ?? controls?.[index - 1];
    (next ?? listRef.current)?.focus();
  };
  const movePage = (page: number) => {
    setPageIndex(page);
    listRef.current?.focus({ preventScroll: true });
    listRef.current?.scrollIntoView?.({ block: "start" });
  };
  const pagination = (label: string) =>
    filteredTodos.length > todoPageSize ? (
      <nav className="list-pagination" aria-label={label}>
        <span>
          {pageIndex * todoPageSize + 1}–
          {Math.min(filteredTodos.length, (pageIndex + 1) * todoPageSize)} of{" "}
          {filteredTodos.length}
        </span>
        <button
          type="button"
          disabled={pageIndex === 0}
          onClick={() => movePage(pageIndex - 1)}
        >
          Previous
        </button>
        <button
          type="button"
          disabled={pageIndex >= pageCount - 1}
          onClick={() => movePage(pageIndex + 1)}
        >
          Next
        </button>
      </nav>
    ) : null;
  const createTodo = (
    <CreateTodoControl
      subjects={subjects}
      timezone={settings.timezone}
      calendarDefault={settings.todoCalendarDefault}
      remindersDefault={settings.todoRemindersDefault}
      settings={settings}
      onCreate={createFromDialog}
      label={hasTodos ? "Add to-do" : "Add a to-do"}
    />
  );
  return (
    <div className="page todo-page">
      <PageHeader
        title="To-do"
        meta={`${activeCount} active${showCompleted && completedCount ? ` · ${completedCount} completed` : ""}`}
        actions={hasTodos ? createTodo : undefined}
      />
      {hasTodos ? (
        <div className="todo-capture">
          <TodoQuickCapture onCreated={setCreatedTodoId} />
        </div>
      ) : null}
      <section
        ref={listRef}
        className="todo-list"
        aria-label="To-dos"
        tabIndex={-1}
      >
        <div className="todo-list-tools">
          {hasTodos ? (
            <div className="todo-list-toolbar">
              <button
                className="text-button"
                type="button"
                aria-pressed={showCompleted}
                onClick={toggleCompleted}
              >
                {showCompleted ? "Hide completed" : "Show completed"}
              </button>
            </div>
          ) : null}
          {(activeGroup !== null || todos.length > 8) && groups.length > 1 ? (
            <div
              className="todo-group-filters"
              role="group"
              aria-label="Filter to-dos by deadline"
            >
              <button
                type="button"
                aria-pressed={activeGroup === null}
                onClick={() => {
                  setSelectedGroup(null);
                  setPageIndex(0);
                }}
              >
                All
              </button>
              {groups.map(({ label, key, count }) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={activeGroup === key}
                  onClick={() => {
                    setSelectedGroup(key);
                    setPageIndex(0);
                  }}
                >
                  {label} <span>{count}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
        {showCompleted && !completedCount && activeCount ? (
          <p className="empty-line">No completed to-dos yet.</p>
        ) : null}
        {pagination("To-do page controls")}
        {groups.map(({ label, key: group, count }) => {
          const rows = visibleTodos.filter((record) => record.group === group);
          if (!rows.length) return null;
          const sections = new Map<string, typeof rows>();
          for (const row of rows) {
            const day = sections.get(row.upcomingDay);
            if (day) day.push(row);
            else sections.set(row.upcomingDay, [row]);
          }
          return (
            <section className="todo-group" key={group}>
              <h2 className="todo-group-heading">
                {label} <span>{count}</span>
              </h2>
              {[...sections].map(([dateKey, entries]) => (
                <div className="todo-day" key={dateKey}>
                  {dateKey ? (
                    <h3>{format(dateFromKey(dateKey), "EEEE d MMMM")}</h3>
                  ) : null}
                  <ul className="todo-group-rows">
                    {entries.map(({ todo, index }) => (
                      <TodoRow
                        key={todo.id}
                        todo={todo}
                        now={now}
                        dateHeading={group === "today" || Boolean(dateKey)}
                        beforeComplete={() => advanceFocus(index)}
                      />
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          );
        })}
        {!hasTodos ? (
          <section className="planner-empty">
            <h2>No to-dos yet</h2>
            {createTodo}
          </section>
        ) : !visibleTodos.length ? (
          <div className="empty-line">
            <p>
              {activeGroup ? emptyTodoGroup[activeGroup] : "No active to-dos."}
            </p>
            {activeGroup ? (
              <button
                className="text-button"
                type="button"
                onClick={() => {
                  setSelectedGroup(null);
                  setPageIndex(0);
                }}
              >
                Show all to-dos
              </button>
            ) : null}
          </div>
        ) : null}
      </section>
      {pagination("Todo pages")}
    </div>
  );
}
