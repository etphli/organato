import { Check, ChevronRight, Repeat2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createItemComparator,
  itemDeadline,
  visibleStatus,
  type Priority,
} from "@organato/domain/core";
import { deadlineStatusLabel, deadlineTime } from "../lib/deadlineDisplay";
import { usePlannerClock } from "../lib/usePlannerClock";
import { PageHeader } from "../components/PageHeader";
import { AiQuickAdd } from "../components/ai/AiQuickAdd";
import { OrganatoSelect } from "../components/OrganatoControls";
import { SubjectDot } from "../components/SubjectDot";
import { useOrganatoActions, useOrganatoData } from "../state/OrganatoProvider";
import { CreateTodoControl, type NewTodoItem } from "./CreateWorkForm";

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

export default function TodoPage() {
  const { items, subjects, subjectsById, settings } = useOrganatoData();
  const { dispatch } = useOrganatoActions();
  const [pageIndex, setPageIndex] = useState(0);
  const now = usePlannerClock();
  const listRef = useRef<HTMLElement>(null);
  const [showCompleted, setShowCompleted] = useState(
    loadShowCompletedPreference,
  );
  const openItem = useCallback(
    (id: string) => dispatch({ type: "select", id }),
    [dispatch],
  );
  const todos = useMemo(
    () =>
      items
        .filter((item) => {
          if (item.kind !== "todo" || item.archivedAt) return false;
          if (!showCompleted && item.workingStatus === "completed")
            return false;
          return true;
        })
        .toSorted(createItemComparator(now, settings.timezone)),
    [items, now, settings.timezone, showCompleted],
  );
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
  const hasTodos = items.some(
    (item) => item.kind === "todo" && !item.archivedAt,
  );
  const pageCount = Math.max(1, Math.ceil(todos.length / todoPageSize));
  const visibleTodos = todos.slice(
    pageIndex * todoPageSize,
    (pageIndex + 1) * todoPageSize,
  );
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
    [dispatch],
  );
  return (
    <div className="page todo-page">
      <PageHeader
        title="To-do"
        creation={<AiQuickAdd variant="toolbar" />}
        meta={`${activeCount} active${showCompleted ? ` · ${todos.length} shown` : ""}`}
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
        {visibleTodos.length > 0 ? (
          <div className="todo-list-head">
            <span>Task</span>
            <span>Due</span>
            <span>Subject</span>
            <span>Priority</span>
            <span>Recurrence</span>
          </div>
        ) : null}
        {visibleTodos.map((todo) => {
          const status = visibleStatus(todo, now, settings.timezone);
          const due = itemDeadline(todo, settings.timezone);
          const priority = priorityOptions.find(
            ({ value }) => value === todo.priority,
          );
          const dueLabel = due?.toLocaleDateString("en-GB", {
            timeZone: settings.timezone,
            day: "numeric",
            month: "short",
          });
          const dueTime =
            due && todo.dueHasExplicitTime ? deadlineTime(due, settings) : null;
          return (
            <div
              className={`todo-record${status === "completed" ? " completed" : ""}`}
              key={todo.id}
            >
              <button
                className="todo-check"
                onClick={(event) => {
                  if (
                    !showCompleted &&
                    event.currentTarget === document.activeElement
                  ) {
                    const row = event.currentTarget.closest(".todo-record");
                    const next =
                      row?.nextElementSibling?.querySelector<HTMLButtonElement>(
                        ".todo-check",
                      ) ??
                      row?.previousElementSibling?.querySelector<HTMLButtonElement>(
                        ".todo-check",
                      );
                    (next ?? listRef.current)?.focus();
                  }
                  dispatch({
                    type: "patchItem",
                    id: todo.id,
                    patch: {
                      workingStatus:
                        status === "completed" ? "not_started" : "completed",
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
              <button
                className="todo-name"
                type="button"
                aria-haspopup="dialog"
                onClick={() => openItem(todo.id)}
              >
                <span>{todo.displayName}</span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
              <span
                className={`todo-due${status === "overdue" ? " danger-text" : ""}`}
              >
                {due ? (
                  <>
                    {status === "completed"
                      ? dueLabel
                      : deadlineStatusLabel(todo, now, settings)}
                    {status !== "completed" || dueTime ? (
                      <small>
                        {status === "completed"
                          ? dueTime
                          : [dueLabel, dueTime].filter(Boolean).join(" · ")}
                      </small>
                    ) : null}
                  </>
                ) : (
                  "No due date"
                )}
              </span>
              <OrganatoSelect
                ariaLabel={`Subject for ${todo.displayName}`}
                options={[
                  { value: "", label: "No subject" },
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
              <span className="todo-subject-mobile">
                <SubjectDot subjectId={todo.subjectId} />
                {subjectsById.get(todo.subjectId ?? "")?.displayName ??
                  "No subject"}
                {priority ? (
                  <span className={`todo-priority priority-${priority.value}`}>
                    {priority.label}
                  </span>
                ) : null}
              </span>
              <OrganatoSelect
                ariaLabel={`Priority for ${todo.displayName}`}
                options={[{ value: "", label: "—" }, ...priorityOptions]}
                value={todo.priority ?? ""}
                onChange={(value) =>
                  dispatch({
                    type: "patchItem",
                    id: todo.id,
                    patch: {
                      priority:
                        priorityOptions.find((option) => option.value === value)
                          ?.value ?? null,
                    },
                  })
                }
              />
              <span className="recurrence-label">
                {todo.recurrenceRule ? (
                  <>
                    <Repeat2 size={14} /> {todo.recurrenceRule.frequency}
                  </>
                ) : (
                  <span className="muted-text" aria-label="Does not repeat">
                    —
                  </span>
                )}
              </span>
            </div>
          );
        })}
        {!todos.length ? (
          <p className="empty-line">
            {showCompleted || !hasTodos
              ? "No to-dos yet. Add your first task above."
              : "No active to-dos."}
          </p>
        ) : null}
      </section>
      {todos.length > todoPageSize ? (
        <nav className="list-pagination" aria-label="Todo pages">
          <span>
            {pageIndex * todoPageSize + 1}–
            {Math.min(todos.length, (pageIndex + 1) * todoPageSize)} of{" "}
            {todos.length}
          </span>
          <button
            type="button"
            disabled={pageIndex === 0}
            onClick={() => setPageIndex((current) => Math.max(0, current - 1))}
          >
            Previous
          </button>
          <button
            type="button"
            disabled={pageIndex >= pageCount - 1}
            onClick={() =>
              setPageIndex((current) => Math.min(pageCount - 1, current + 1))
            }
          >
            Next
          </button>
        </nav>
      ) : null}
    </div>
  );
}
