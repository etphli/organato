import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import { format } from "date-fns";
import { ChevronDown } from "lucide-react";
import { CalendarEvent } from "./CalendarEvent";
import { SelectedCalendarDay } from "./SelectedCalendarDay";
import {
  dateFromKey,
  dateKeyFromDate,
  nextTimedCalendarEntry,
  weekdayLabels,
  type CalendarEntry,
} from "./model";

export function MonthView({
  anchorKey,
  dates,
  entries,
  selectedDateKey,
  todayDateKey,
  weekStartsOn,
  dragEnabled,
  filtersActive,
  searchReset,
  onSelectDate,
  onCreate,
  onOpenEntry,
  onMoveEntry,
  onClearFilters,
}: {
  anchorKey: string;
  dates: Date[];
  entries: Map<string, CalendarEntry[]>;
  selectedDateKey: string;
  todayDateKey: string;
  weekStartsOn: 0 | 1;
  dragEnabled: boolean;
  filtersActive: boolean;
  searchReset: number;
  onSelectDate(dateKey: string): void;
  onCreate(dateKey: string): void;
  onOpenEntry(entry: CalendarEntry): void;
  onMoveEntry(entry: CalendarEntry, dateKey: string): void;
  onClearFilters(): void;
}) {
  const selectedDayRef = useRef<HTMLElement>(null);
  const dayJump = useRef<HTMLButtonElement>(null);
  const [jumpedDate, setJumpedDate] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const keyboardDate = useRef<string | null>(null);
  const focusDayAfterSelection = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (keyboardDate.current === selectedDateKey) {
      keyboardDate.current = null;
      gridRef.current
        ?.querySelector<HTMLButtonElement>(
          `[data-oc-date="${selectedDateKey}"]`,
        )
        ?.focus();
    }
    if (focusDayAfterSelection.current !== selectedDateKey) return;
    focusDayAfterSelection.current = null;
    selectedDayRef.current?.focus();
  }, [selectedDateKey]);
  const monthKey = anchorKey.slice(0, 7);
  const visibleDateKeys = new Set(dates.map(dateKeyFromDate));
  const visibleEntryCount = Array.from(entries).reduce(
    (total, [dateKey, dayEntries]) =>
      total + (visibleDateKeys.has(dateKey) ? dayEntries.length : 0),
    0,
  );
  const selectedEntries = entries.get(selectedDateKey) ?? [];
  const visibleDays = dates.map(
    (date) => entries.get(dateKeyFromDate(date)) ?? [],
  );
  const hasDeadlines = visibleDays.some((day) =>
    day.some(({ type }) => type === "assignment"),
  );
  const hasOverdue = dates.some((date) =>
    entries
      .get(dateKeyFromDate(date))
      ?.some(({ overdueLabel }) => overdueLabel),
  );
  // O(1) drag-drop lookup instead of flattening every entry on each drop.
  const entryByItemId = useMemo(() => {
    const index = new Map<string, CalendarEntry>();
    for (const dayEntries of entries.values()) {
      for (const entry of dayEntries) {
        if (!index.has(entry.item.id)) index.set(entry.item.id, entry);
      }
    }
    return index;
  }, [entries]);

  const focusDate = (
    event: KeyboardEvent<HTMLButtonElement>,
    dateKey: string,
  ) => {
    const offsets: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    };
    const offset = offsets[event.key];
    if (!offset) return;
    event.preventDefault();
    const target = new Date(dateFromKey(dateKey));
    target.setDate(target.getDate() + offset);
    const targetKey = dateKeyFromDate(target);
    keyboardDate.current = targetKey;
    onSelectDate(targetKey);
  };

  const weeks: Date[][] = [];
  for (let index = 0; index < dates.length; index += 7) {
    weeks.push(dates.slice(index, index + 7));
  }

  return (
    <section
      className="oc-month"
      aria-label={`${format(dateFromKey(anchorKey), "MMMM yyyy")} calendar`}
    >
      <div className="oc-month-overview">
        {selectedEntries.length ? (
          <button
            type="button"
            ref={dayJump}
            className="oc-month-day-jump"
            onClick={() => {
              setJumpedDate(selectedDateKey);
              const day = selectedDayRef.current;
              day?.focus({ preventScroll: true });
              day?.scrollIntoView({ block: "start" });
            }}
            aria-label={`View ${selectedEntries.length} ${selectedEntries.length === 1 ? "item" : "items"} on ${format(dateFromKey(selectedDateKey), "EEEE d MMMM")}`}
          >
            {format(dateFromKey(selectedDateKey), "EEE d MMM")} ·{" "}
            {selectedEntries.length}{" "}
            {selectedEntries.length === 1 ? "item" : "items"}
            <ChevronDown size={15} aria-hidden="true" />
          </button>
        ) : null}
        <div className="oc-month__weekdays" aria-hidden="true">
          {weekdayLabels(weekStartsOn).map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
        <div
          className="oc-month__grid"
          ref={gridRef}
          role="grid"
          aria-label="Month days"
        >
          {weeks.map((week, weekIndex) => (
            <div
              key={`week-${week[0] ? dateKeyFromDate(week[0]) : weekIndex}`}
              className="oc-month__week"
              role="row"
            >
              {week.map((date) => {
                const dateKey = dateKeyFromDate(date);
                const dayEntries = entries.get(dateKey) ?? [];
                const outside = !dateKey.startsWith(monthKey);
                const isToday = dateKey === todayDateKey;
                const isSelected = dateKey === selectedDateKey;
                const preview = nextTimedCalendarEntry(dayEntries);
                const previews =
                  dayEntries.length > 2
                    ? preview
                      ? [preview]
                      : dayEntries.slice(0, 1)
                    : dayEntries;
                const overdueCount = dayEntries.filter(
                  ({ overdueLabel }) => overdueLabel,
                ).length;
                const work = dayEntries.filter(
                  ({ type }) => type === "assignment",
                );
                const checkpointCount = work.filter(
                  ({ item }) => item.classification === "checkpoint",
                ).length;
                const assignmentCount = work.length - checkpointCount;
                const daySummary = [
                  dayEntries.length
                    ? `${dayEntries.length} scheduled`
                    : "nothing scheduled",
                  assignmentCount
                    ? `${assignmentCount} ${assignmentCount === 1 ? "assignment" : "assignments"}`
                    : null,
                  checkpointCount
                    ? `${checkpointCount} ${checkpointCount === 1 ? "checkpoint" : "checkpoints"}`
                    : null,
                  overdueCount ? `${overdueCount} overdue` : null,
                ]
                  .filter(Boolean)
                  .join(", ");
                return (
                  <div
                    className={`oc-month-day${outside ? " is-outside" : ""}${
                      isToday ? " is-today" : ""
                    }${isSelected ? " is-selected" : ""}${overdueCount ? " has-overdue" : ""}`}
                    key={dateKey}
                    role="gridcell"
                    aria-selected={isSelected}
                    onClick={() => {
                      onSelectDate(dateKey);
                    }}
                    onDragOver={(event) => {
                      if (dragEnabled) event.preventDefault();
                    }}
                    onDrop={(event: DragEvent<HTMLDivElement>) => {
                      if (!dragEnabled) return;
                      event.preventDefault();
                      const itemId = event.dataTransfer.getData(
                        "application/x-organato-item",
                      );
                      const entry = entryByItemId.get(itemId);
                      if (entry) onMoveEntry(entry, dateKey);
                    }}
                  >
                    <button
                      type="button"
                      className="oc-day-number"
                      data-oc-date={dateKey}
                      tabIndex={isSelected ? 0 : -1}
                      aria-current={isToday ? "date" : undefined}
                      aria-label={`${format(date, "EEEE d MMMM yyyy")}, ${daySummary}`}
                      onKeyDown={(event) => focusDate(event, dateKey)}
                      onClick={(event) => {
                        event.stopPropagation();
                        onSelectDate(dateKey);
                      }}
                    >
                      {date.getDate()}
                    </button>
                    {overdueCount ? (
                      <span className="oc-overdue-mark" aria-hidden="true" />
                    ) : null}
                    {dayEntries.length > 2 ? (
                      <button
                        type="button"
                        className="oc-more-events"
                        tabIndex={-1}
                        aria-label={`View ${dayEntries.length} items on ${format(date, "EEEE d MMMM")}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          if (isSelected) selectedDayRef.current?.focus();
                          else {
                            focusDayAfterSelection.current = dateKey;
                            onSelectDate(dateKey);
                          }
                        }}
                      >
                        {dayEntries.length} items
                      </button>
                    ) : null}
                    <div className="oc-day-events">
                      {previews.map((entry) => (
                        <CalendarEvent
                          key={entry.item.id}
                          entry={entry}
                          variant="month"
                          tabIndex={-1}
                          draggable={dragEnabled}
                          onDragStart={(event) => {
                            event.stopPropagation();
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
                    {dayEntries.length ? (
                      <span
                        className={`oc-mobile-day-count${work.length ? " has-assignment" : ""}`}
                        aria-hidden="true"
                      >
                        {dayEntries.length}
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        {hasOverdue || hasDeadlines ? (
          <div className="oc-month-status-key">
            {hasOverdue ? (
              <span>
                <i className="oc-overdue-mark" aria-hidden="true" /> Overdue
                items
              </span>
            ) : null}
            {hasDeadlines ? (
              <span className="oc-month-assignment-key">
                <i aria-hidden="true" /> Assignment or checkpoint
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
      <SelectedCalendarDay
        key={selectedDateKey}
        dragEnabled={dragEnabled}
        searchReset={searchReset}
        ref={selectedDayRef}
        onReturnToMonth={
          jumpedDate === selectedDateKey
            ? () => {
                const control = dayJump.current;
                control?.scrollIntoView({ block: "center" });
                control?.focus({ preventScroll: true });
                setJumpedDate(null);
              }
            : undefined
        }
        dateKey={selectedDateKey}
        entries={selectedEntries}
        filtersActive={filtersActive}
        rangeHasEntries={visibleEntryCount > 0}
        rangeName={`in ${format(dateFromKey(anchorKey), "MMMM")}`}
        onCreate={() => onCreate(selectedDateKey)}
        onOpenEntry={onOpenEntry}
        onClearFilters={onClearFilters}
      />
    </section>
  );
}
