import { useLayoutEffect, useRef } from "react";
import { format } from "date-fns";
import { OrganatoSelect } from "../../components/OrganatoControls";
import { CalendarDayItems } from "./CalendarDayItems";
import { dateFromKey, entriesByDate, type CalendarEntry } from "./model";

export function AgendaView({
  anchorKey,
  entries,
  selectedDateKey,
  todayDateKey,
  todayJump,
  searchReset,
  filtersActive,
  onSelectDate,
  onReturnToToday,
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
  onReturnToToday(): void;
  onCreate(dateKey: string): void;
  onOpenEntry(entry: CalendarEntry): void;
  onClearFilters(): void;
}) {
  const selectedHeading = useRef<HTMLButtonElement>(null);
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
  const grouped = entriesByDate(monthEntries);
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

  const canJumpDates = days.length > 1;
  const offToday = selectedDateKey !== todayDateKey;
  const showDateIndex = canJumpDates || (offToday && monthEntries.length > 0);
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
            onClick={() => onSelectDate(dateKey)}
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
          <CalendarDayItems
            key={selected ? `${dateKey}-selected` : dateKey}
            entries={dayEntries}
            searchable={selected}
            searchReset={searchReset}
            onOpenEntry={onOpenEntry}
            emptyMessage={
              filtersActive
                ? "No matching items on this day."
                : monthEntries.length
                  ? "Nothing scheduled for this day."
                  : `Nothing scheduled for ${format(date, "MMMM")}.`
            }
            onClearFilters={filtersActive ? onClearFilters : undefined}
          />
        </div>
      </section>
    );
  }

  return (
    <section
      className="oc-agenda"
      ref={agenda}
      onFocusCapture={({ target }) => {
        const index = dateIndex.current;
        if (
          !index ||
          !(target instanceof HTMLElement) ||
          !agenda.current?.contains(target) ||
          index.contains(target)
        )
          return;
        const reveal = () => {
          if (document.activeElement !== target) return;
          const bounds = index.getBoundingClientRect();
          if (
            bounds.bottom > 0 &&
            target.getBoundingClientRect().top < bounds.bottom
          )
            target.scrollIntoView?.({ block: "start" });
        };
        requestAnimationFrame(reveal);
      }}
      aria-label={`${format(dateFromKey(anchorKey), "MMMM yyyy")} agenda`}
    >
      {showDateIndex ? (
        <div className="oc-agenda-index" ref={dateIndex}>
          {canJumpDates ? (
            <>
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
                  onSelectDate(dateKey);
                }}
              />
            </>
          ) : null}
          {offToday ? (
            <button
              type="button"
              className="oc-agenda-earlier-jump"
              onClick={onReturnToToday}
            >
              Back to today
            </button>
          ) : null}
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
