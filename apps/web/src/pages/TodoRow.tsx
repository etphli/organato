import { Check, ChevronRight, Flag, Pin, Repeat2 } from "lucide-react";
import {
  visibleStatus,
  type OrganatoItem,
  type Priority,
} from "@organato/domain/core";
import { OrganatoSelect } from "../components/OrganatoControls";
import { SubjectDot } from "../components/SubjectDot";
import { describeDeadline } from "../lib/deadlineDisplay";
import { useOrganatoActions, useOrganatoData } from "../state/OrganatoProvider";

const priorityOptions: Array<{ value: NonNullable<Priority>; label: string }> =
  [
    { value: "low", label: "Low" },
    { value: "medium", label: "Medium" },
    { value: "high", label: "High" },
    { value: "urgent", label: "Urgent" },
  ];

export function TodoRow({
  todo,
  now,
  dateHeading,
  beforeComplete,
}: {
  todo: OrganatoItem;
  now: Date;
  dateHeading: boolean;
  beforeComplete(): void;
}) {
  const { subjects, subjectsById, settings } = useOrganatoData();
  const { dispatch } = useOrganatoActions();
  const status = visibleStatus(todo, now, settings.timezone);
  const deadline = describeDeadline(todo, now, settings);
  const subject = subjectsById.get(todo.subjectId ?? "")?.displayName;
  const priorityText = priorityOptions.find(
    ({ value }) => value === todo.priority,
  )?.label;
  return (
    <li className={`todo-record${status === "completed" ? " completed" : ""}`}>
      <button
        type="button"
        className="todo-check"
        onClick={(event) => {
          if (event.currentTarget === document.activeElement) beforeComplete();
          dispatch({
            type: "patchItem",
            id: todo.id,
            patch:
              status === "completed"
                ? { workingStatus: "not_started", completedAt: null }
                : {
                    workingStatus: "completed",
                    completedAt: new Date().toISOString(),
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
        data-dialog-return-target
        id={`todo-title-${todo.id}`}
        type="button"
        aria-haspopup="dialog"
        onClick={() => dispatch({ type: "select", id: todo.id })}
      >
        {todo.pinned ? <Pin size={14} aria-label="Pinned" /> : null}
        <span>{todo.displayName}</span>
        <ChevronRight size={14} aria-hidden="true" />
      </button>
      <div className="todo-context">
        {deadline ? (
          <span className={`todo-due${dateHeading ? " todo-due--in-day" : ""}`}>
            {deadline.relative && !dateHeading ? (
              <strong
                className={status === "overdue" ? "danger-text" : undefined}
              >
                {deadline.relative}
              </strong>
            ) : null}
            <time dateTime={deadline.iso}>
              {dateHeading
                ? deadline.time || "No set time"
                : [deadline.shortDate, deadline.time]
                    .filter(Boolean)
                    .join(" · ")}
            </time>
          </span>
        ) : null}
        <div className="todo-properties">
          {todo.subjectId ? <SubjectDot subjectId={todo.subjectId} /> : null}
          {subject ? (
            <span className="todo-mobile-context">{subject}</span>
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
        {priorityText ? (
          <span
            className={`todo-mobile-context todo-priority-label${todo.priority === "urgent" || todo.priority === "high" ? " danger-text" : ""}`}
          >
            {priorityText}
          </span>
        ) : null}
        <div className="todo-priority-control">
          {!todo.priority ? <Flag size={15} aria-hidden="true" /> : null}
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
                    priorityOptions.find((option) => option.value === value)
                      ?.value ?? null,
                },
              })
            }
          />
        </div>
      </div>
    </li>
  );
}
