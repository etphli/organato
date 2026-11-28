import { ChevronRight } from "lucide-react";
import { nextTimedCalendarEntry, type CalendarEntry } from "./model";

export function CalendarDeadlineShortcut({
  entries,
  onOpenEntry,
}: {
  entries: CalendarEntry[];
  onOpenEntry(entry: CalendarEntry): void;
}) {
  const next = nextTimedCalendarEntry(entries);
  if (!next || entries.length < 4 || entries.indexOf(next) < 2) return null;
  return (
    <div className="oc-deadline-shortcut">
      <span>Next timed deadline</span>
      <button
        type="button"
        aria-haspopup="dialog"
        data-dialog-item={next.item.id}
        data-dialog-return-target
        onClick={() => onOpenEntry(next)}
      >
        <strong>{next.timeLabel}</strong>
        <span>{next.item.displayName}</span>
        <ChevronRight size={15} aria-hidden="true" />
      </button>
    </div>
  );
}
