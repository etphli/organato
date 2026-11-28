import {
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type DragEvent,
  type MouseEvent,
} from "react";
import { format } from "date-fns";
import { CalendarEvent } from "./CalendarEvent";
import { SelectedCalendarDay } from "./SelectedCalendarDay";
import {
  dateKeyFromDate,
  minutesInTimezone,
  type CalendarEntry,
} from "./model";

const startHour = 0;
const endHour = 24;
const visibleMinutes = (endHour - startHour) * 60;
const hours = Array.from(
  { length: endHour - startHour },
  (_, index) => startHour + index,
);

function minuteFromPointer(
  event: MouseEvent<HTMLElement> | DragEvent<HTMLElement>,
): number {
  const bounds = event.currentTarget.getBoundingClientRect();
  const ratio = Math.max(
    0,
    Math.min(1, (event.clientY - bounds.top) / bounds.height),
  );
  return Math.min(
    23 * 60 + 45,
    Math.max(
      startHour * 60,
      Math.round((startHour * 60 + ratio * visibleMinutes) / 15) * 15,
    ),
  );
}

function groupsByStart(entries: CalendarEntry[]) {
  const groups: Array<{ minutes: number; entries: CalendarEntry[] }> = [];
  const scheduled = entries.toSorted(
    (first, second) => (first.startMinutes ?? 0) - (second.startMinutes ?? 0),
  );
  for (const entry of scheduled) {
    const minutes = Math.max(
      startHour * 60,
      entry.startMinutes ?? startHour * 60,
    );
    const previous = groups.at(-1);
    if (previous && minutes - previous.minutes < 60)
      previous.entries.push(entry);
    else groups.push({ minutes, entries: [entry] });
  }
  return groups;
}

export function WeekView({
  dates,
  entries,
  selectedDateKey,
  todayDateKey,
  timezone,
  now,
  timeFormat,
  dragEnabled,
  filtersActive,
  onSelectDate,
  onCreate,
  onOpenEntry,
  onMoveEntry,
  onClearFilters,
}: {
  dates: Date[];
  entries: Map<string, CalendarEntry[]>;
  selectedDateKey: string;
  todayDateKey: string;
  timezone: string;
  now: Date;
  timeFormat: "12h" | "24h";
  dragEnabled: boolean;
  filtersActive: boolean;
  onSelectDate(dateKey: string): void;
  onCreate(dateKey: string, minutes: number | null): void;
  onOpenEntry(entry: CalendarEntry): void;
  onMoveEntry(
    entry: CalendarEntry,
    dateKey: string,
    minutes: number | null,
  ): void;
  onClearFilters(): void;
}) {
  const weekKeys = dates.map(dateKeyFromDate);
  const visibleEntries = weekKeys.flatMap(
    (dateKey) => entries.get(dateKey) ?? [],
  );
  const nowDateKey = todayDateKey;
  const currentMinutes = minutesInTimezone(now, timezone);
  const currentTop = ((currentMinutes - startHour * 60) / visibleMinutes) * 100;
  const selectedEntries = entries.get(selectedDateKey) ?? [];

  const scrollRef = useRef<HTMLDivElement>(null);
  const positionedDate = useRef<string | null>(null);
  const firstScheduledMinute = selectedEntries.find(
    (entry) => entry.startMinutes !== null,
  )?.startMinutes;
  const focusMinute =
    selectedDateKey === todayDateKey
      ? currentMinutes
      : (firstScheduledMinute ?? 8.5 * 60);
  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (
      !scroll ||
      focusMinute == null ||
      positionedDate.current === selectedDateKey
    )
      return;
    positionedDate.current = selectedDateKey;
    const ratio = (focusMinute - startHour * 60 - 90) / visibleMinutes;
    scroll.scrollTop = Math.max(0, ratio * scroll.scrollHeight);
  }, [selectedDateKey, focusMinute]);

  const findDragged = (event: DragEvent<HTMLElement>) => {
    const itemId = event.dataTransfer.getData("application/x-organato-item");
    return visibleEntries.find((entry) => entry.item.id === itemId);
  };

  return (
    <section className="oc-week" aria-label="Week calendar">
      <div className="oc-week__header">
        <span aria-hidden="true" />
        {dates.map((date) => {
          const dateKey = dateKeyFromDate(date);
          const isToday = dateKey === todayDateKey;
          const isSelected = dateKey === selectedDateKey;
          const itemCount = entries.get(dateKey)?.length ?? 0;
          return (
            <button
              type="button"
              key={dateKey}
              className={`${isToday ? "is-today" : ""}${
                isSelected ? " is-selected" : ""
              }`}
              onClick={() => onSelectDate(dateKey)}
              aria-current={isToday ? "date" : undefined}
              aria-pressed={isSelected}
            >
              <span>{format(date, "EEE")}</span>
              <strong>{date.getDate()}</strong>
              <span className="oc-week-day-count" aria-hidden={!itemCount}>
                {itemCount > 0
                  ? `${itemCount} ${itemCount === 1 ? "item" : "items"}`
                  : null}
              </span>
            </button>
          );
        })}
      </div>
      <div className="oc-week__all-day">
        <span>All day</span>
        {dates.map((date) => {
          const dateKey = dateKeyFromDate(date);
          const allDayEntries = (entries.get(dateKey) ?? []).filter(
            (entry) => entry.isAllDay,
          );
          return (
            <div
              key={dateKey}
              onClick={() => {
                onSelectDate(dateKey);
                onCreate(dateKey, null);
              }}
              onDragOver={(event) => {
                if (dragEnabled) event.preventDefault();
              }}
              onDrop={(event) => {
                if (!dragEnabled) return;
                event.preventDefault();
                const entry = findDragged(event);
                if (entry) onMoveEntry(entry, dateKey, null);
              }}
            >
              {allDayEntries.map((entry) => (
                <CalendarEvent
                  key={entry.item.id}
                  entry={entry}
                  variant="week"
                  draggable={dragEnabled}
                  onDragStart={(event) => {
                    event.stopPropagation();
                    event.dataTransfer.setData(
                      "application/x-organato-item",
                      entry.item.id,
                    );
                  }}
                  onOpen={() => onOpenEntry(entry)}
                />
              ))}
            </div>
          );
        })}
      </div>
      <div
        ref={scrollRef}
        className="oc-week__scroll"
        style={
          {
            "--oc-week-hours": hours.length,
            "--oc-week-track-height": `${hours.length * 52}px`,
          } as CSSProperties
        }
      >
        <div className="oc-week__time-axis" aria-hidden="true">
          {hours.map((hour) => (
            <span
              key={hour}
              style={
                {
                  "--oc-hour-position": `${
                    ((hour - startHour) / (endHour - startHour)) * 100
                  }%`,
                } as CSSProperties
              }
            >
              {timeFormat === "12h"
                ? `${hour % 12 || 12} ${hour < 12 ? "am" : "pm"}`
                : `${String(hour).padStart(2, "0")}:00`}
            </span>
          ))}
        </div>
        <div className="oc-week__days">
          {dates.map((date) => {
            const dateKey = dateKeyFromDate(date);
            const timedEntries = (entries.get(dateKey) ?? []).filter(
              (entry) => !entry.isAllDay,
            );
            return (
              <div
                className="oc-week-day-column"
                key={dateKey}
                role="button"
                tabIndex={0}
                aria-label={`Add timed to-do on ${format(date, "EEEE d MMMM")}`}
                onClick={(event) => {
                  const minutes = minuteFromPointer(event);
                  onSelectDate(dateKey);
                  onCreate(dateKey, minutes);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    // Ignore Space/Enter from nested event buttons so
                    // activating an event does not also create a todo.
                    if (event.target !== event.currentTarget) return;
                    event.preventDefault();
                    onSelectDate(dateKey);
                    onCreate(dateKey, 9 * 60);
                  }
                }}
                onDragOver={(event) => {
                  if (dragEnabled) event.preventDefault();
                }}
                onDrop={(event) => {
                  if (!dragEnabled) return;
                  event.preventDefault();
                  const entry = findDragged(event);
                  if (entry) {
                    onMoveEntry(entry, dateKey, minuteFromPointer(event));
                  }
                }}
              >
                {dateKey === nowDateKey &&
                currentTop >= 0 &&
                currentTop <= 100 ? (
                  <span
                    className="oc-current-time"
                    style={{ top: `${currentTop}%` }}
                    aria-hidden="true"
                  />
                ) : null}
                {groupsByStart(timedEntries).map(
                  ({ minutes, entries: group }) => {
                    const entry = group[0];
                    if (!entry) return null;
                    const lastTime = group.at(-1)?.timeLabel;
                    const timeLabel =
                      !lastTime || lastTime === entry.timeLabel
                        ? entry.timeLabel
                        : `${entry.timeLabel}–${lastTime}`;
                    const top =
                      ((minutes - startHour * 60) / visibleMinutes) * 100;
                    const renderEvent = (item: CalendarEntry) => (
                      <CalendarEvent
                        key={item.item.id}
                        entry={item}
                        variant="week"
                        draggable={dragEnabled}
                        onDragStart={(event) => {
                          event.stopPropagation();
                          event.dataTransfer.setData(
                            "application/x-organato-item",
                            item.item.id,
                          );
                        }}
                        onOpen={() => onOpenEntry(item)}
                      />
                    );
                    return (
                      <div
                        className="oc-week-event-slot"
                        key={entry.item.id}
                        style={{ "--oc-event-top": `${top}%` } as CSSProperties}
                      >
                        {group.length === 1 ? (
                          renderEvent(entry)
                        ) : (
                          <details
                            className="oc-week-group"
                            onClick={(event) => event.stopPropagation()}
                            onKeyDown={(event) => {
                              if (
                                event.key !== "Escape" ||
                                !event.currentTarget.open
                              )
                                return;
                              event.stopPropagation();
                              event.currentTarget.open = false;
                              event.currentTarget
                                .querySelector("summary")
                                ?.focus();
                            }}
                          >
                            <summary>
                              <span>{timeLabel}</span>
                              <strong>{group.length} items</strong>
                            </summary>
                            <div
                              className={`oc-week-group-panel${minutes >= 18 * 60 ? " opens-up" : ""}`}
                            >
                              {group.map(renderEvent)}
                            </div>
                          </details>
                        )}
                      </div>
                    );
                  },
                )}
              </div>
            );
          })}
        </div>
      </div>
      <SelectedCalendarDay
        dateKey={selectedDateKey}
        entries={selectedEntries}
        filtersActive={filtersActive}
        rangeHasEntries={visibleEntries.length > 0}
        rangeName="this week"
        onCreate={() => onCreate(selectedDateKey, null)}
        onOpenEntry={onOpenEntry}
        onClearFilters={onClearFilters}
      />
      {!visibleEntries.length ? (
        <div className="oc-week-empty" role="status">
          <p>
            {filtersActive
              ? "No items match these filters."
              : "Nothing scheduled this week."}
          </p>
          <button
            type="button"
            onClick={
              filtersActive
                ? onClearFilters
                : () => onCreate(selectedDateKey, null)
            }
          >
            {filtersActive ? "Clear filters" : "Add a to-do"}
          </button>
        </div>
      ) : null}
    </section>
  );
}
