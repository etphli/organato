import type { Ref } from "react";
import { format } from "date-fns";
import { CalendarEvent } from "./CalendarEvent";
import { dateFromKey, type CalendarEntry } from "./model";

export function SelectedCalendarDay({
  ref,
  dateKey,
  entries,
  filtersActive,
  rangeHasEntries,
  rangeName,
  onCreate,
  onOpenEntry,
  onClearFilters,
}: {
  ref?: Ref<HTMLElement>;
  dateKey: string;
  entries: CalendarEntry[];
  filtersActive: boolean;
  rangeHasEntries: boolean;
  rangeName: string;
  onCreate(): void;
  onOpenEntry(entry: CalendarEntry): void;
  onClearFilters(): void;
}) {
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
        <h2>{format(dateFromKey(dateKey), "EEEE d MMMM")}</h2>
        <button type="button" onClick={onCreate}>
          Add to-do
        </button>
      </header>
      {entries.length ? (
        <div className="oc-selected-day-list">
          {entries.map((entry) => (
            <CalendarEvent
              key={entry.item.id}
              entry={entry}
              variant="agenda"
              onOpen={() => onOpenEntry(entry)}
            />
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
