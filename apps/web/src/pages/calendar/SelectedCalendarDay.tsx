import { useLayoutEffect, useRef, useState, type Ref } from "react";
import { format } from "date-fns";
import { CalendarEvent } from "./CalendarEvent";
import {
  dateFromKey,
  groupCalendarEntriesByTime,
  type CalendarEntry,
} from "./model";

export interface CalendarTimeJump {
  dateKey: string;
  time: string;
}

export function SelectedCalendarDay({
  ref,
  dateKey,
  entries,
  timeJump,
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
    list.scrollTop +=
      target.getBoundingClientRect().top - list.getBoundingClientRect().top;
    target.scrollIntoView?.({ block: "nearest" });
    target.focus({ preventScroll: true });
  }, [dateKey, timeJump]);
  const showGroups = entries.length >= 4 || timeJump?.dateKey === dateKey;
  const visible = query.trim()
    ? entries.filter((entry) =>
        `${entry.item.displayName} ${entry.subject?.displayName ?? ""}`
          .toLocaleLowerCase()
          .includes(query.trim().toLocaleLowerCase()),
      )
    : entries;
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
            </p>
          ) : null}
        </div>
        <button type="button" onClick={onCreate}>
          Add to-do
        </button>
      </header>
      {entries.length >= 10 || query ? (
        <div className="oc-day-search-controls">
          <input
            type="search"
            className="oc-day-search"
            aria-label="Search this day"
            placeholder="Search this day"
            value={query}
            onChange={(event) =>
              setSearch({
                dateKey,
                value: event.target.value,
                timeJump,
                reset: searchReset,
              })
            }
          />
          {query.trim() ? (
            <p role="status">
              {visible.length} of {entries.length} items
            </p>
          ) : null}
        </div>
      ) : null}
      {entries.length ? (
        <div className="oc-selected-day-list" ref={dayList}>
          {!visible.length ? (
            <p className="oc-inline-empty" role="status">
              No items match your search.
            </p>
          ) : null}
          {[...byTime].map(([label, group]) => (
            <div className="oc-day-group" key={label}>
              {label ? (
                <h3
                  ref={timeJump?.time === label ? focusedTime : undefined}
                  tabIndex={-1}
                >
                  {label}
                </h3>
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
