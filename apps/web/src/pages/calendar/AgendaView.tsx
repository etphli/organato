import { useLayoutEffect, useRef } from "react";
import { format } from "date-fns";
import { CalendarEvent } from "./CalendarEvent";
import { dateFromKey, type CalendarEntry } from "./model";

export function AgendaView({
  anchorKey,
  entries,
  selectedDateKey,
  todayDateKey,
  filtersActive,
  onSelectDate,
  onCreate,
  onOpenEntry,
  onClearFilters,
}: {
  anchorKey: string;
  entries: CalendarEntry[];
  selectedDateKey: string;
  todayDateKey: string;
  filtersActive: boolean;
  onSelectDate(dateKey: string): void;
  onCreate(dateKey: string): void;
  onOpenEntry(entry: CalendarEntry): void;
  onClearFilters(): void;
}) {
  const selectedHeading = useRef<HTMLButtonElement>(null);
  const requestedDate = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (requestedDate.current !== selectedDateKey || !selectedHeading.current)
      return;
    requestedDate.current = null;
    selectedHeading.current.focus({ preventScroll: true });
    selectedHeading.current.scrollIntoView?.({ block: "start" });
  }, [selectedDateKey]);
  const monthKey = anchorKey.slice(0, 7);
  const monthEntries = entries.filter((entry) =>
    entry.dateKey.startsWith(monthKey),
  );
  const grouped = new Map<string, CalendarEntry[]>();
  for (const entry of monthEntries) {
    const current = grouped.get(entry.dateKey);
    if (current) current.push(entry);
    else grouped.set(entry.dateKey, [entry]);
  }

  const days = [...grouped];
  const earlier = days.filter(([dateKey]) => dateKey < selectedDateKey);
  const upcoming = days.filter(([dateKey]) => dateKey >= selectedDateKey);
  if (upcoming[0]?.[0] !== selectedDateKey)
    upcoming.unshift([selectedDateKey, []]);

  function renderDay([dateKey, dayEntries]: [string, CalendarEntry[]]) {
    const date = dateFromKey(dateKey);
    const isToday = dateKey === todayDateKey;
    return (
      <section
        className={`oc-agenda-day${dateKey === selectedDateKey ? " is-selected" : ""}`}
        key={dateKey}
      >
        <header>
          <button
            type="button"
            ref={dateKey === selectedDateKey ? selectedHeading : undefined}
            onClick={() => {
              if (dateKey !== selectedDateKey) requestedDate.current = dateKey;
              onSelectDate(dateKey);
            }}
            aria-current={isToday ? "date" : undefined}
          >
            <strong>{isToday ? "Today" : format(date, "EEEE")}</strong>
            <span>{format(date, "d MMMM")}</span>
          </button>
          <button type="button" onClick={() => onCreate(dateKey)}>
            Add to-do
          </button>
        </header>
        <div>
          {dayEntries.length ? (
            dayEntries.map((entry) => (
              <CalendarEvent
                key={entry.item.id}
                entry={entry}
                variant="agenda"
                onOpen={() => onOpenEntry(entry)}
              />
            ))
          ) : (
            <div className="oc-inline-empty">
              <p>
                {filtersActive
                  ? "No matching items on this day."
                  : monthEntries.length
                    ? "Nothing scheduled for this day."
                    : `Nothing scheduled for ${format(date, "MMMM")}.`}
              </p>
              {filtersActive ? (
                <button type="button" onClick={onClearFilters}>
                  Clear filters
                </button>
              ) : null}
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <section
      className="oc-agenda"
      aria-label={`${format(dateFromKey(anchorKey), "MMMM yyyy")} agenda`}
    >
      {upcoming.map(renderDay)}
      {earlier.length ? (
        <details className="oc-agenda-earlier">
          <summary>Earlier this month</summary>
          {earlier.map(renderDay)}
        </details>
      ) : null}
    </section>
  );
}
