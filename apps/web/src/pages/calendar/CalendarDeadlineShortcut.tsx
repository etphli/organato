import { ChevronRight } from "lucide-react";
import { nextTimedCalendarEntry, type CalendarEntry } from "./model";

export function CalendarDeadlineShortcut({
  entries,
  onOpenEntry,
}: {
  entries: CalendarEntry[];
  onOpenEntry(entry: CalendarEntry): void;
}) {
  if (entries.filter(({ isAllDay }) => isAllDay).length < 3) return null;
  const next = nextTimedCalendarEntry(entries);
  if (!next) return null;
  return (
    <div className="oc-deadline-shortcut">
      <span>Next timed deadline</span>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => onOpenEntry(next)}
      >
        <strong>{next.timeLabel}</strong>
        <span>{next.item.displayName}</span>
        <ChevronRight size={15} aria-hidden="true" />
      </button>
    </div>
  );
}
