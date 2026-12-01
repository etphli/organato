import type { Ref } from "react";
import { format } from "date-fns";
import { ChevronUp } from "lucide-react";
import { CalendarDayItems, type CalendarTimeJump } from "./CalendarDayItems";
import { dateFromKey, type CalendarEntry } from "./model";

export function SelectedCalendarDay({
  ref,
  dateKey,
  entries,
  timeJump,
  onReturnToWeek,
  onReturnToMonth,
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
  onReturnToMonth?: (() => void) | undefined;
  searchReset?: number;
  filtersActive: boolean;
  rangeHasEntries: boolean;
  rangeName: string;
  onCreate(): void;
  dragEnabled?: boolean;
  onOpenEntry(entry: CalendarEntry): void;
  onClearFilters(): void;
}) {
  const activeTimeJump = timeJump?.dateKey === dateKey ? timeJump : null;
  const backToCalendar =
    onReturnToMonth ?? (activeTimeJump ? onReturnToWeek : undefined);
  const overdueCount = entries.filter(
    ({ overdueLabel }) => overdueLabel,
  ).length;
  const emptyMessage = filtersActive
    ? rangeHasEntries
      ? "No matching items on this day."
      : `No matching items ${rangeName}.`
    : rangeHasEntries
      ? "Nothing scheduled for this day."
      : `Nothing scheduled for this day or elsewhere ${rangeName}.`;

  return (
    <section
      ref={ref}
      className="oc-selected-day"
      aria-label="Selected calendar day"
      data-dialog-list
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
      {backToCalendar ? (
        <button
          type="button"
          className="oc-day-return"
          onClick={backToCalendar}
        >
          <ChevronUp size={15} aria-hidden="true" />
          {onReturnToMonth ? "Back to month" : "Back to week"}
        </button>
      ) : null}
      <CalendarDayItems
        key={dateKey}
        entries={entries}
        searchReset={searchReset}
        timeJump={activeTimeJump}
        scrollList
        dragEnabled={dragEnabled}
        onOpenEntry={onOpenEntry}
        emptyMessage={emptyMessage}
        onClearFilters={filtersActive ? onClearFilters : undefined}
      />
    </section>
  );
}
