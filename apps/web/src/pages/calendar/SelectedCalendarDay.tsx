import { useLayoutEffect, useRef, useState, type Ref } from "react";
import { format } from "date-fns";
import { CalendarEvent } from "./CalendarEvent";
import { CalendarDaySearch } from "./CalendarDaySearch";
import { CalendarDeadlineShortcut } from "./CalendarDeadlineShortcut";
import {
  dateFromKey,
  groupCalendarEntriesByTime,
  matchingDayEntries,
  type CalendarEntry,
} from "./model";

export interface CalendarTimeJump {
  dateKey: string;
  minutes: number | null;
}

export function SelectedCalendarDay({
  ref,
  dateKey,
  entries,
  timeJump,
  onReturnToWeek,
  searchReset = 0,
  filtersActive,
  rangeHasEntries,
  rangeName,
  onCreate,
  dragEnabled = false,
  onOpenEntry,
  onClearFilters,
}: {
  ref?: Ref<HTMLElement>;
  dateKey: string;
  entries: CalendarEntry[];
  timeJump?: CalendarTimeJump | null;
  onReturnToWeek?(): void;
  searchReset?: number;
  filtersActive: boolean;
  rangeHasEntries: boolean;
  rangeName: string;
  onCreate(): void;
  dragEnabled?: boolean;
  onOpenEntry(entry: CalendarEntry): void;
  onClearFilters(): void;
}) {
  const [search, setSearch] = useState<{
    dateKey: string;
    value: string;
    timeJump: CalendarTimeJump | null | undefined;
    reset: number;
  } | null>(null);
  const query =
    search?.dateKey === dateKey &&
    search.reset === searchReset &&
    search.timeJump === timeJump
      ? search.value
      : "";
  const dayList = useRef<HTMLDivElement>(null);
  const focusedTime = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (dayList.current) dayList.current.scrollTop = 0;
  }, [dateKey]);
  useLayoutEffect(() => {
    const list = dayList.current;
    const target = focusedTime.current;
    if (!list || !target || timeJump?.dateKey !== dateKey) return;
    if (list.scrollHeight > list.clientHeight) {
      list.scrollTop +=
        target.getBoundingClientRect().top - list.getBoundingClientRect().top;
      target.scrollIntoView?.({ block: "nearest" });
    } else {
      target.scrollIntoView?.({ block: "center" });
    }
    target.focus({ preventScroll: true });
  }, [dateKey, timeJump]);
  const overdueCount = entries.filter(
    ({ overdueLabel }) => overdueLabel,
  ).length;
  const showGroups = entries.length >= 4 || timeJump?.dateKey === dateKey;
  const visible = matchingDayEntries(entries, query);
  const byTime = groupCalendarEntriesByTime(visible, showGroups);
  const emptyMessage = filtersActive
    ? rangeHasEntries
      ? "No matching items on this day."
      : `No matching items ${rangeName}.`
    : rangeHasEntries
      ? "Nothing scheduled for this day."
      : `Nothing scheduled ${rangeName}.`;

  return (
    <section
      ref={ref}
      className="oc-selected-day"
      aria-label="Selected calendar day"
      tabIndex={-1}
    >
      <header>
        <div>
          <h2>{format(dateFromKey(dateKey), "EEEE d MMMM")}</h2>
          {entries.length > 0 ? (
            <p>
              {entries.length} {entries.length === 1 ? "item" : "items"}
              {overdueCount ? (
                <span className="oc-overdue-count">
                  {" "}
                  · {overdueCount} overdue
                </span>
              ) : null}
            </p>
          ) : null}
        </div>
        <button type="button" onClick={onCreate}>
          Add to-do
        </button>
      </header>
      <CalendarDaySearch
        query={query}
        total={entries.length}
        matches={visible.length}
        onChange={(value) =>
          setSearch({ dateKey, value, timeJump, reset: searchReset })
        }
      />
      {!query.trim() ? (
        <CalendarDeadlineShortcut entries={visible} onOpenEntry={onOpenEntry} />
      ) : null}
      {entries.length ? (
        <div className="oc-selected-day-list" ref={dayList}>
          {!visible.length ? (
            <p className="oc-inline-empty" role="status">
              No items match your search.
            </p>
          ) : null}
          {byTime.map(({ label, minutes, entries: group }) => (
            <div className="oc-day-group" key={minutes ?? "date-only"}>
              {label ? (
                <div className="oc-time-group-heading">
                  <h3
                    ref={
                      timeJump?.minutes === minutes ? focusedTime : undefined
                    }
                    tabIndex={-1}
                  >
                    {label}
                  </h3>
                  {onReturnToWeek &&
                  timeJump?.dateKey === dateKey &&
                  timeJump.minutes === minutes ? (
                    <button
                      type="button"
                      className="oc-back-to-week"
                      onClick={onReturnToWeek}
                    >
                      Week controls
                    </button>
                  ) : null}
                </div>
              ) : null}
              {group.map((entry) => (
                <CalendarEvent
                  key={entry.item.id}
                  entry={entry}
                  variant="agenda"
                  hideTime={showGroups}
                  showContext
                  draggable={dragEnabled}
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData(
                      "application/x-organato-item",
                      entry.item.id,
                    );
                  }}
                  onOpen={() => onOpenEntry(entry)}
                />
              ))}
            </div>
          ))}
        </div>
      ) : (
        <div className="oc-inline-empty">
          <p>{emptyMessage}</p>
          {filtersActive ? (
            <button type="button" onClick={onClearFilters}>
              Clear filters
            </button>
          ) : null}
        </div>
      )}
    </section>
  );
}
