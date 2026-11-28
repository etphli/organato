import { Check, ChevronRight, Flag, Pin, Repeat2 } from "lucide-react";
import { Link } from "react-router-dom";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createItemComparator,
  itemDeadline,
  localDateKey,
  type OrganatoItem,
  visibleStatus,
  type Priority,
} from "@organato/domain/core";
import { describeDeadline } from "../lib/deadlineDisplay";
import { usePlannerClock } from "../lib/usePlannerClock";
import { PageHeader } from "../components/PageHeader";
import { TodoQuickCapture } from "../components/TodoQuickCapture";
import { OrganatoSelect } from "../components/OrganatoControls";
import { SubjectDot } from "../components/SubjectDot";
import { useOrganatoActions, useOrganatoData } from "../state/OrganatoProvider";
import { CreateTodoControl, type NewTodoItem } from "./CreateWorkForm";

import "./todo.css";

const todoPageSize = 50;
const todoShowCompletedKey = "organato-todo-show-completed-v1";

const priorityOptions: Array<{ value: NonNullable<Priority>; label: string }> =
  [
    { value: "low", label: "Low" },
    { value: "medium", label: "Medium" },
    { value: "high", label: "High" },
    { value: "urgent", label: "Urgent" },
  ];

function loadShowCompletedPreference(): boolean {
  try {
    return localStorage.getItem(todoShowCompletedKey) === "true";
  } catch {
    return false;
  }
}

const todoGroups = {
  today: "Due today",
  overdue: "Overdue",
  upcoming: "Upcoming",
  undated: "No due date",
  completed: "Completed",
} as const;

type TodoGroup = keyof typeof todoGroups;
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
  const [selectedGroup, setSelectedGroup] = useState<TodoGroup | null>(null);
  const now = usePlannerClock();
  const listRef = useRef<HTMLElement>(null);
  const pendingCapture = useRef<{
    name: string;
    existingIds: Set<string>;
  } | null>(null);
  const [focusTaskId, setFocusTaskId] = useState<string | null>(null);
  const watchCapture = useCallback(
    (name: string) => {
      pendingCapture.current = {
        name,
        existingIds: new Set(items.map(({ id }) => id)),
      };
    },
    [items],
  );
  const [showCompleted, setShowCompleted] = useState(
    loadShowCompletedPreference,
  );
  const openItem = useCallback(
    (id: string) => dispatch({ type: "select", id }),
    [dispatch],
  );
  const todos = useMemo(() => {
    const compare = createItemComparator(now, settings.timezone);
    return items
      .filter((item) => {
        if (item.kind !== "todo" || item.archivedAt) return false;
        if (!showCompleted && item.workingStatus === "completed") return false;
        return true;
      })
      .map((todo) => ({ todo, group: todoGroup(todo, now, settings.timezone) }))
      .toSorted(
        (first, second) =>
          todoGroupOrder.indexOf(first.group) -
            todoGroupOrder.indexOf(second.group) ||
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
    .filter(({ count }) => count > 0);
  const activeGroup = groups.some(({ key }) => key === selectedGroup)
    ? selectedGroup
    : null;
  useEffect(() => {
    const capture = pendingCapture.current;
    if (!capture) return;
    const created = todos.find(
      ({ todo }) =>
        todo.displayName === capture.name && !capture.existingIds.has(todo.id),
    );
    if (!created) return;
    pendingCapture.current = null;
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
  }, [activeGroup, todos]);
  useEffect(() => {
    if (!focusTaskId) return;
    const target = document.getElementById(`todo-title-${focusTaskId}`);
    if (!target) return;
    setFocusTaskId(null);
    target.focus({ preventScroll: true });
    target.scrollIntoView?.({ block: "nearest" });
  }, [focusTaskId, pageIndex]);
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
    setPageIndex(0);
  };
  const createFromDialog = useCallback(
    (item: NewTodoItem) => {
      watchCapture(item.name);
      dispatch({
        type: "addTodo",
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
    [dispatch, watchCapture],
  );
  const movePage = (page: number) => {
    setPageIndex(page);
    listRef.current?.focus({ preventScroll: true });
    listRef.current?.scrollIntoView?.({ block: "start" });
  };
  return (
    <div className="page todo-page">
      <PageHeader
        title="To-do"
        creation={<TodoQuickCapture onCapture={watchCapture} />}
        meta={`${activeCount} active${showCompleted && completedCount ? ` · ${completedCount} completed` : ""}`}
        actions={
          <CreateTodoControl
            subjects={subjects}
            timezone={settings.timezone}
            calendarDefault={settings.todoCalendarDefault}
            remindersDefault={settings.todoRemindersDefault}
            settings={settings}
            onCreate={createFromDialog}
          />
        }
      />
      <section
        ref={listRef}
        className="todo-list"
        aria-label="To-dos"
        tabIndex={-1}
      >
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
        {showCompleted && !completedCount && activeCount ? (
          <p className="empty-line">No completed to-dos yet.</p>
        ) : null}
        {groups.map(({ label, key: group, count }) => {
          const rows = visibleTodos.filter((record) => record.group === group);
          if (!rows.length) return null;
          return (
            <section className="todo-group" key={group}>
              <h2 className="todo-group-heading">
                {label} <span>{count}</span>
              </h2>
              <ul className="todo-group-rows">
                {rows.map(({ todo, index }) => {
                  const status = visibleStatus(todo, now, settings.timezone);
                  const deadline = describeDeadline(todo, now, settings);
                  return (
                    <li
                      key={todo.id}
                      className={`todo-record${status === "completed" ? " completed" : ""}`}
                    >
                      <button
                        className="todo-check"
                        onClick={(event) => {
                          if (
                            !showCompleted &&
                            event.currentTarget === document.activeElement
                          ) {
                            const controls =
                              listRef.current?.querySelectorAll<HTMLButtonElement>(
                                ".todo-check",
                              );
                            const next =
                              controls?.[index + 1] ?? controls?.[index - 1];
                            (next ?? listRef.current)?.focus();
                          }
                          dispatch({
                            type: "patchItem",
                            id: todo.id,
                            patch: {
                              workingStatus:
                                status === "completed"
                                  ? "not_started"
                                  : "completed",
                              completedAt:
                                status === "completed"
                                  ? null
                                  : new Date().toISOString(),
                            },
                          });
                        }}
                        aria-label={
                          status === "completed"
                            ? `Reopen ${todo.displayName}`
                            : `Complete ${todo.displayName}`
                        }
                      >
                        {status === "completed" ? <Check size={15} /> : null}
                      </button>
                      <div className="todo-task">
                        <button
                          className="todo-name"
                          id={`todo-title-${todo.id}`}
                          type="button"
                          aria-haspopup="dialog"
                          onClick={() => openItem(todo.id)}
                        >
                          {todo.pinned ? (
                            <Pin size={14} aria-label="Pinned" />
                          ) : null}
                          <span>{todo.displayName}</span>
                          <ChevronRight size={14} aria-hidden="true" />
                        </button>
                        <div className="todo-properties">
                          {todo.subjectId ? (
                            <SubjectDot subjectId={todo.subjectId} />
                          ) : null}
                          <OrganatoSelect
                            ariaLabel={`Subject for ${todo.displayName}`}
                            options={[
                              {
                                value: "",
                                label: "No subject",
                                triggerLabel: "Add subject",
                              },
                              ...subjects.map((subject) => ({
                                value: subject.id,
                                label: subject.displayName,
                              })),
                            ]}
                            value={todo.subjectId ?? ""}
                            onChange={(value) =>
                              dispatch({
                                type: "patchItem",
                                id: todo.id,
                                patch: { subjectId: value || null },
                              })
                            }
                          />
                          {todo.recurrenceRule ? (
                            <span className="todo-repeat">
                              <Repeat2 size={14} aria-hidden="true" />
                              Repeats {todo.recurrenceRule.frequency}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      {deadline ? (
                        <span className="todo-due">
                          {deadline.relative ? (
                            <strong
                              className={
                                status === "overdue" ? "danger-text" : undefined
                              }
                            >
                              {deadline.relative}
                            </strong>
                          ) : null}
                          <time dateTime={deadline.iso}>
                            {[deadline.shortDate, deadline.time]
                              .filter(Boolean)
                              .join(" · ")}
                          </time>
                        </span>
                      ) : null}
                      <div className="todo-priority-control">
                        {!todo.priority ? (
                          <Flag size={15} aria-hidden="true" />
                        ) : null}
                        <OrganatoSelect
                          ariaLabel={`Priority for ${todo.displayName}`}
                          className={`todo-priority${todo.priority ? ` priority-${todo.priority}` : ""}`}
                          options={[
                            {
                              value: "",
                              label: "No priority",
                              triggerLabel: "",
                            },
                            ...priorityOptions,
                          ]}
                          value={todo.priority ?? ""}
                          onChange={(value) =>
                            dispatch({
                              type: "patchItem",
                              id: todo.id,
                              patch: {
                                priority:
                                  priorityOptions.find(
                                    (option) => option.value === value,
                                  )?.value ?? null,
                              },
                            })
                          }
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
        {!todos.length ? (
          <div className="empty-line">
            <p>{hasTodos ? "No active to-dos." : "No to-dos yet."}</p>
            <Link className="text-button" to="/todo?new=1">
              Add a to-do
            </Link>
          </div>
        ) : null}
      </section>
      {filteredTodos.length > todoPageSize ? (
        <nav className="list-pagination" aria-label="Todo pages">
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
      ) : null}
    </div>
  );
}
