import { useState, type Ref } from "react";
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
  dragEnabled = false,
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
  dragEnabled?: boolean;
  onOpenEntry(entry: CalendarEntry): void;
  onClearFilters(): void;
}) {
  const [search, setSearch] = useState<{
    dateKey: string;
    value: string;
  } | null>(null);
  const query = search?.dateKey === dateKey ? search.value : "";
  const showGroups = entries.length >= 4;
  const visible = query.trim()
    ? entries.filter((entry) =>
        `${entry.item.displayName} ${entry.subject?.displayName ?? ""}`
          .toLocaleLowerCase()
          .includes(query.trim().toLocaleLowerCase()),
      )
    : entries;
  const byTime = new Map<string, CalendarEntry[]>();
  for (const entry of visible) {
    const label = showGroups
      ? entry.isAllDay
        ? "No time set"
        : entry.timeLabel
      : "";
    const group = byTime.get(label);
    if (group) group.push(entry);
    else byTime.set(label, [entry]);
  }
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
      {entries.length ? (
        <div className="oc-selected-day-list">
          {entries.length >= 10 ? (
            <input
              type="search"
              className="oc-day-search"
              aria-label="Search this day"
              placeholder="Search this day"
              value={query}
              onChange={(event) =>
                setSearch({ dateKey, value: event.target.value })
              }
            />
          ) : null}
          {!visible.length ? (
            <p className="oc-inline-empty" role="status">
              No items match your search.
            </p>
          ) : null}
          {[...byTime].map(([label, group]) => (
            <div className="oc-day-group" key={label}>
              {label ? <h3>{label}</h3> : null}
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
