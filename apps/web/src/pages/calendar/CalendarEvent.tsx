import type { CSSProperties, DragEvent } from "react";
import {
  CalendarOff,
  CheckSquare2,
  CircleAlert,
  ClipboardList,
  Clock3,
  Flag,
  TriangleAlert,
} from "lucide-react";
import { itemKindLabel, itemStatusLabel } from "../../lib/itemDisplay";
import type { CalendarEntry } from "./model";

function TypeIcon({ entry }: { entry: CalendarEntry }) {
  const props = { size: 11, strokeWidth: 1.8, "aria-hidden": true };
  if (entry.type === "todo") return <CheckSquare2 {...props} />;
  return <ClipboardList {...props} />;
}

function SyncStateIcon({ entry }: { entry: CalendarEntry }) {
  const props = { size: 11, strokeWidth: 1.8, "aria-hidden": true };
  if (
    !entry.item.calendarEnabled ||
    entry.item.calendarSyncState === "suppressed"
  ) {
    return <CalendarOff {...props} />;
  }
  if (entry.item.calendarSyncState === "pending") return <Clock3 {...props} />;
  if (entry.item.calendarSyncState === "conflict") {
    return <TriangleAlert {...props} />;
  }
  if (entry.item.calendarSyncState === "error") {
    return <CircleAlert {...props} />;
  }
  return null;
}

export function CalendarEvent({
  entry,
  variant,
  draggable = false,
  tabIndex,
  hideTime = false,
  showContext = false,
  onOpen,
  onDragStart,
}: {
  entry: CalendarEntry;
  variant: "month" | "week" | "agenda";
  draggable?: boolean;
  tabIndex?: number;
  hideTime?: boolean;
  showContext?: boolean;
  onOpen(): void;
  onDragStart?(event: DragEvent<HTMLButtonElement>): void;
}) {
  const isDeadline = entry.item.kind === "work";
  const typeLabel = itemKindLabel(entry.item);
  const timeLabel = entry.timeLabel;
  const completionLabel =
    entry.visibleStatus === "submitted" || entry.visibleStatus === "completed"
      ? itemStatusLabel(entry.visibleStatus)
      : null;
  const syncState =
    !entry.item.calendarEnabled || entry.item.calendarSyncState === "suppressed"
      ? "not in Google Calendar"
      : entry.item.calendarSyncState === "synced"
        ? "synchronized"
        : entry.item.calendarSyncState;
  return (
    <button
      type="button"
      data-calendar-entry={entry.item.id}
      data-dialog-item={variant === "agenda" ? entry.item.id : undefined}
      data-dialog-return-target={variant === "agenda" || undefined}
      className={`oc-event oc-event--${variant}${
        isDeadline ? " oc-event--deadline" : ""
      }${entry.isCompleted ? " is-completed" : ""}${entry.overdueLabel ? " is-overdue" : ""}`}
      style={{ "--oc-subject": entry.subjectColour } as CSSProperties}
      draggable={draggable}
      tabIndex={tabIndex}
      onDragStart={onDragStart}
      onClick={(event) => {
        event.stopPropagation();
        onOpen();
      }}
      aria-label={[
        entry.item.displayName,
        timeLabel,
        entry.overdueLabel ?? completionLabel,
        entry.subject?.displayName ?? "no subject",
        typeLabel,
        syncState,
      ]
        .filter(Boolean)
        .join(", ")}
      title={[
        entry.item.displayName,
        timeLabel,
        entry.overdueLabel ?? completionLabel,
      ]
        .filter(Boolean)
        .join(" · ")}
    >
      {isDeadline ? (
        <span className="oc-event__rail" aria-hidden="true" />
      ) : (
        <span className="oc-event__dot" aria-hidden="true" />
      )}
      {variant === "month" ? (
        <span className="oc-event__month-preview" aria-hidden="true">
          <strong>{entry.item.displayName}</strong>
          <small>{timeLabel}</small>
        </span>
      ) : (
        <span className="oc-event__copy">
          <span className="oc-event__primary">
            <strong>{entry.item.displayName}</strong>
          </span>
          {variant === "agenda" ? (
            <small>
              {entry.overdueLabel ? (
                <span className="oc-event__overdue">
                  {entry.overdueLabel} ·{" "}
                </span>
              ) : null}
              {[
                completionLabel,
                hideTime || entry.overdueLabel?.startsWith("Overdue since")
                  ? null
                  : timeLabel,
                showContext ? entry.subject?.displayName : null,
                showContext ? typeLabel : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
          ) : isDeadline || !entry.isAllDay || completionLabel ? (
            <small>{completionLabel ?? timeLabel}</small>
          ) : null}
        </span>
      )}
      <span className="oc-event__signals">
        {entry.item.priority === "high" || entry.item.priority === "urgent" ? (
          <Flag
            className={`oc-priority oc-priority--${entry.item.priority}`}
            size={11}
            strokeWidth={1.8}
            aria-label={`${entry.item.priority} priority`}
          />
        ) : null}
        <TypeIcon entry={entry} />
        <SyncStateIcon entry={entry} />
      </span>
    </button>
  );
}
