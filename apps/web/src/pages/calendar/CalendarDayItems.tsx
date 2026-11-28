import { useLayoutEffect, useRef, useState } from "react";
import { CalendarEvent } from "./CalendarEvent";
import { CalendarDaySearch } from "./CalendarDaySearch";
import { CalendarDeadlineShortcut } from "./CalendarDeadlineShortcut";
import {
  groupCalendarEntriesByTime,
  matchingDayEntries,
  type CalendarEntry,
} from "./model";

export interface CalendarTimeJump {
  dateKey: string;
  minutes: number | null;
}

export function CalendarDayItems({
  entries,
  searchable = true,
  searchReset,
  timeJump,
  onReturnToWeek,
  scrollList = false,
  dragEnabled = false,
  onOpenEntry,
  emptyMessage,
  onClearFilters,
}: {
  entries: CalendarEntry[];
  searchable?: boolean;
  searchReset: number;
  timeJump?: CalendarTimeJump | null;
  onReturnToWeek?: (() => void) | undefined;
  scrollList?: boolean;
  dragEnabled?: boolean;
  onOpenEntry(entry: CalendarEntry): void;
  emptyMessage: string;
  onClearFilters?: (() => void) | undefined;
}) {
  const [search, setSearch] = useState<{
    value: string;
    reset: number;
    jump: CalendarTimeJump | null | undefined;
  } | null>(null);
  const query =
    searchable && search?.reset === searchReset && search.jump === timeJump
      ? search.value
      : "";
  const listRef = useRef<HTMLDivElement>(null);
  const focusedTime = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    const target = focusedTime.current;
    if (!list || !target || !timeJump) return;
    if (list.scrollHeight > list.clientHeight) {
      list.scrollTop +=
        target.getBoundingClientRect().top - list.getBoundingClientRect().top;
      target.scrollIntoView?.({ block: "nearest" });
    } else {
      target.scrollIntoView?.({ block: "center" });
    }
    target.focus({ preventScroll: true });
  }, [timeJump]);

  const showGroups = entries.length >= 4 || Boolean(timeJump);
  const visible = matchingDayEntries(entries, query);
  const timeGroups = groupCalendarEntriesByTime(visible, showGroups);
  const backInGroup = timeJump
    ? timeGroups.some(
        ({ label, minutes }) => label && minutes === timeJump.minutes,
      )
    : false;
  const backToWeek =
    onReturnToWeek && timeJump ? (
      <button
        type="button"
        className="oc-back-to-week"
        onClick={onReturnToWeek}
      >
        Back to week
      </button>
    ) : null;
  const groups = (
    <>
      {!visible.length ? (
        <p className="oc-inline-empty" role="status">
          No items match your search.
        </p>
      ) : null}
      {timeGroups.map(({ label, minutes, entries: group }) => (
        <div className="oc-day-group" key={minutes ?? "date-only"}>
          {label ? (
            <div className="oc-time-group-heading">
              <h3
                ref={timeJump?.minutes === minutes ? focusedTime : undefined}
                tabIndex={scrollList ? -1 : undefined}
              >
                {label}
              </h3>
              {timeJump?.minutes === minutes ? backToWeek : null}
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
    </>
  );
  return (
    <>
      {searchable ? (
        <CalendarDaySearch
          query={query}
          total={entries.length}
          matches={visible.length}
          onChange={(value) =>
            setSearch({ value, reset: searchReset, jump: timeJump })
          }
        />
      ) : null}
      {!backInGroup ? backToWeek : null}
      {searchable && !query.trim() ? (
        <CalendarDeadlineShortcut entries={visible} onOpenEntry={onOpenEntry} />
      ) : null}
      {!entries.length ? (
        <div className="oc-inline-empty">
          <p>{emptyMessage}</p>
          {onClearFilters ? (
            <button type="button" onClick={onClearFilters}>
              Clear filters
            </button>
          ) : null}
        </div>
      ) : scrollList ? (
        <div className="oc-selected-day-list" ref={listRef}>
          {groups}
        </div>
      ) : (
        groups
      )}
    </>
  );
}
