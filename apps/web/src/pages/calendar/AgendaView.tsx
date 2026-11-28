import { useLayoutEffect, useRef, useState } from "react";
import { format } from "date-fns";
import { OrganatoSelect } from "../../components/OrganatoControls";
import { CalendarEvent } from "./CalendarEvent";
import { CalendarDaySearch } from "./CalendarDaySearch";
import { CalendarDeadlineShortcut } from "./CalendarDeadlineShortcut";
import {
  dateFromKey,
  groupCalendarEntriesByTime,
  matchingDayEntries,
  type CalendarEntry,
} from "./model";

export function AgendaView({
  anchorKey,
  entries,
  selectedDateKey,
  todayDateKey,
  todayJump,
  searchReset,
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
  todayJump: number;
  searchReset: number;
  filtersActive: boolean;
  onSelectDate(dateKey: string): void;
  onCreate(dateKey: string): void;
  onOpenEntry(entry: CalendarEntry): void;
  onClearFilters(): void;
}) {
  const selectedHeading = useRef<HTMLButtonElement>(null);
  const [search, setSearch] = useState<{
    dateKey: string;
    reset: number;
    value: string;
  } | null>(null);
  const agenda = useRef<HTMLElement>(null);
  const dateIndex = useRef<HTMLDivElement>(null);
  const earlierDates = useRef<HTMLDetailsElement>(null);
  const previousTodayJump = useRef(todayJump);
  const entered = useRef(false);
  const requestedDay = useRef<string | null>(null);
  useLayoutEffect(() => {
    const opening = !entered.current;
    entered.current = true;
    const todayRequested = previousTodayJump.current !== todayJump;
    previousTodayJump.current = todayJump;
    const heading = selectedHeading.current;
    const explicitJump = requestedDay.current === selectedDateKey;
    if (explicitJump) requestedDay.current = null;
    if (
      !heading ||
      (!explicitJump &&
        !todayRequested &&
        !(opening && selectedDateKey !== todayDateKey))
    )
      return;
    const bounds = heading.getBoundingClientRect();
    if (
      bounds.top >= 0 &&
      bounds.bottom <=
        window.innerHeight -
          (document.querySelector(".bottom-nav")?.getBoundingClientRect()
            .height ?? 0) &&
      !todayRequested &&
      !explicitJump
    )
      return;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView?.({ block: "center" });
  }, [todayJump, selectedDateKey, todayDateKey]);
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

  if (!grouped.has(selectedDateKey)) grouped.set(selectedDateKey, []);
  const days = [...grouped].toSorted(([first], [second]) =>
    first.localeCompare(second),
  );
  const currentMonth = monthKey === todayDateKey.slice(0, 7);
  const earlier = currentMonth
    ? days.filter(([dateKey]) => dateKey < todayDateKey)
    : [];
  const upcoming = currentMonth
    ? days.filter(([dateKey]) => dateKey >= todayDateKey)
    : days;

  const showDateIndex = days.length > 1;
  useLayoutEffect(() => {
    const surface = agenda.current;
    const index = dateIndex.current;
    if (!surface || !index) return;
    const measure = () => {
      surface.style.setProperty(
        "--agenda-index-height",
        `${index.getBoundingClientRect().height}px`,
      );
    };
    measure();
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(measure);
    observer?.observe(index);
    return () => {
      observer?.disconnect();
      surface.style.removeProperty("--agenda-index-height");
    };
  }, [showDateIndex]);

  const earlierOverdueCount = earlier.reduce(
    (count, [, entries]) =>
      count + entries.filter(({ overdueLabel }) => overdueLabel).length,
    0,
  );

  function renderDay([dateKey, dayEntries]: [string, CalendarEntry[]]) {
    const date = dateFromKey(dateKey);
    const isToday = dateKey === todayDateKey;
    const selected = dateKey === selectedDateKey;
    const query =
      selected && search?.dateKey === dateKey && search.reset === searchReset
        ? search.value
        : "";
    const visible = matchingDayEntries(dayEntries, query);
    const overdueCount = dayEntries.filter(
      ({ overdueLabel }) => overdueLabel,
    ).length;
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
              if (!selected) setSearch(null);
              onSelectDate(dateKey);
            }}
            aria-current={isToday ? "date" : undefined}
          >
            <strong>{isToday ? "Today" : format(date, "EEEE")}</strong>
            <span>{format(date, "d MMMM")}</span>
          </button>
          <small className="oc-agenda-day-count">
            {dayEntries.length} {dayEntries.length === 1 ? "item" : "items"}
            {overdueCount ? (
              <span className="oc-overdue-count">
                {" "}
                · {overdueCount} overdue
              </span>
            ) : null}
          </small>
          {dateKey === selectedDateKey ? (
            <button
              type="button"
              className="oc-agenda-add"
              onClick={() => onCreate(dateKey)}
            >
              Add to-do
            </button>
          ) : null}
        </header>
        <div className="oc-agenda-items">
          {selected ? (
            <CalendarDaySearch
              query={query}
              total={dayEntries.length}
              matches={visible.length}
              onChange={(value) =>
                setSearch({ dateKey, reset: searchReset, value })
              }
            />
          ) : null}
          {selected && !query.trim() ? (
            <CalendarDeadlineShortcut
              entries={visible}
              onOpenEntry={onOpenEntry}
            />
          ) : null}
          {dayEntries.length && !visible.length ? (
            <p className="oc-inline-empty" role="status">
              No items match your search.
            </p>
          ) : dayEntries.length ? (
            groupCalendarEntriesByTime(visible, dayEntries.length >= 4).map(
              ({ minutes, label, entries: group }) => (
                <div className="oc-day-group" key={minutes ?? "date-only"}>
                  {label ? <h3>{label}</h3> : null}
                  {group.map((entry) => (
                    <CalendarEvent
                      key={entry.item.id}
                      entry={entry}
                      variant="agenda"
                      showContext
                      hideTime={Boolean(label)}
                      onOpen={() => onOpenEntry(entry)}
                    />
                  ))}
                </div>
              ),
            )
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
      ref={agenda}
      aria-label={`${format(dateFromKey(anchorKey), "MMMM yyyy")} agenda`}
    >
      {showDateIndex ? (
        <div className="oc-agenda-index" ref={dateIndex}>
          <span>Jump to date</span>
          <OrganatoSelect
            ariaLabel="Jump to date"
            options={days.map(([key, entries]) => ({
              value: key,
              label: `${format(dateFromKey(key), "EEE d MMM")} · ${entries.length} ${entries.length === 1 ? "item" : "items"}`,
            }))}
            value={selectedDateKey}
            onChange={(dateKey) => {
              if (dateKey < todayDateKey && earlierDates.current) {
                earlierDates.current.open = true;
              }
              if (dateKey === selectedDateKey) {
                requestAnimationFrame(() => {
                  selectedHeading.current?.focus({ preventScroll: true });
                  selectedHeading.current?.scrollIntoView?.({
                    block: "nearest",
                  });
                });
                return;
              }
              requestedDay.current = dateKey;
              setSearch(null);
              onSelectDate(dateKey);
            }}
          />
          {earlier.length ? (
            <button
              className="oc-agenda-earlier-jump"
              type="button"
              onClick={() => {
                const section = earlierDates.current;
                if (!section) return;
                section.open = true;
                const heading = section.querySelector("summary");
                heading?.focus({ preventScroll: true });
                heading?.scrollIntoView({ block: "start" });
              }}
            >
              Earlier dates
              {earlierOverdueCount ? (
                <span className="oc-overdue-count">
                  {" "}
                  · {earlierOverdueCount} overdue
                </span>
              ) : (
                <span>
                  {" "}
                  · {earlier.length} {earlier.length === 1 ? "day" : "days"}
                </span>
              )}
            </button>
          ) : null}
        </div>
      ) : null}
      {upcoming.map(renderDay)}
      {earlier.length ? (
        <details
          className="oc-agenda-earlier"
          ref={earlierDates}
          open={selectedDateKey < todayDateKey || undefined}
        >
          <summary>
            Earlier this month{" "}
            <small>
              {earlier.length} {earlier.length === 1 ? "day" : "days"}
            </small>
          </summary>
          {earlier.map(renderDay)}
        </details>
      ) : null}
    </section>
  );
}
