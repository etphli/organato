import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { addDays, format } from "date-fns";
import {
  createItemComparator,
  itemDeadline,
  localDateKey,
  type OrganatoItem,
} from "@organato/domain/core";
import { itemKindLabel } from "../lib/itemDisplay";
import { SubjectDot } from "../components/SubjectDot";
import { useOrganatoActions, useOrganatoData } from "../state/OrganatoProvider";
import {
  completedItemIsVisible,
  dateFromKey,
  dateKeyFromDate,
  monthDates,
  moveAnchor,
  weekdayLabels,
} from "./calendar/model";

export function HomeCalendarPreview({ today }: { today: Date }) {
  const { items, settings, subjectsById } = useOrganatoData();
  const { dispatch } = useOrganatoActions();
  const currentDateKey = localDateKey(today, settings.timezone);
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const pickedKey = (state as { homeCalendarDate?: string } | null)
    ?.homeCalendarDate;
  const selectedKey = pickedKey ?? currentDateKey;
  const setSelectedKey = (date: string | null) =>
    void navigate(
      { pathname, search, hash },
      {
        replace: true,
        preventScrollReset: true,
        state: { ...state, homeCalendarDate: date },
      },
    );
  const monthKey = selectedKey.slice(0, 7);
  const calendarDays = monthDates(selectedKey, settings.firstDayOfWeek);
  const { completedVisibility, timezone } = settings;
  const itemsByDate = useMemo(() => {
    const grouped = new Map<string, OrganatoItem[]>();
    const compare = createItemComparator(today, timezone);
    for (const item of items.toSorted(compare)) {
      if (
        item.archivedAt ||
        !completedItemIsVisible(item, { completedVisibility, timezone }, today)
      )
        continue;
      const due = itemDeadline(item, timezone);
      if (!due) continue;
      const key = item.dueDateLocal ?? localDateKey(due, timezone);
      const existing = grouped.get(key);
      if (existing) existing.push(item);
      else grouped.set(key, [item]);
    }
    return grouped;
  }, [completedVisibility, items, timezone, today]);
  const selectedItems = (itemsByDate.get(selectedKey) ?? []).slice(0, 3);
  return (
    <section className="mini-calendar" aria-label="Upcoming calendar">
      <header>
        <h2>{format(dateFromKey(selectedKey), "MMMM yyyy")}</h2>
        <div>
          <button
            aria-label="Previous month"
            onClick={() => setSelectedKey(moveAnchor(selectedKey, "month", -1))}
          >
            <ChevronLeft size={15} />
          </button>
          <button aria-label="Today" onClick={() => setSelectedKey(null)}>
            <span className="mini-today-label">Today</span>
          </button>
          <button
            aria-label="Next month"
            onClick={() => setSelectedKey(moveAnchor(selectedKey, "month", 1))}
          >
            <ChevronRight size={15} />
          </button>
        </div>
      </header>
      <div className="calendar-weekdays">
        {weekdayLabels(settings.firstDayOfWeek).map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>
      <div className="mini-calendar-grid" role="grid" aria-label="Month picker">
        {calendarDays.map((day) => {
          const key = dateKeyFromDate(day);
          const count = itemsByDate.get(key)?.length ?? 0;
          return (
            <button
              className={`${key === currentDateKey ? "today" : ""}${
                key === selectedKey ? " selected" : ""
              }${!key.startsWith(monthKey) ? " muted" : ""}`}
              key={key}
              role="gridcell"
              data-date-key={key}
              tabIndex={key === selectedKey ? 0 : -1}
              onKeyDown={(event) => {
                const offsets: Record<string, number> = {
                  ArrowLeft: -1,
                  ArrowRight: 1,
                  ArrowUp: -7,
                  ArrowDown: 7,
                };
                const offset = offsets[event.key];
                if (!offset) return;
                event.preventDefault();
                const targetKey = dateKeyFromDate(addDays(day, offset));
                const target = event.currentTarget
                  .closest(".mini-calendar-grid")
                  ?.querySelector<HTMLButtonElement>(
                    `[data-date-key="${targetKey}"]`,
                  );
                if (target) {
                  setSelectedKey(targetKey);
                  target.focus();
                }
              }}
              onClick={() => setSelectedKey(key)}
              aria-label={`${format(day, "EEEE d MMMM")}${
                count ? `, ${count} scheduled` : ""
              }`}
              aria-selected={key === selectedKey}
            >
              {day.getDate()}
              {count ? (
                <span className="mini-event-dots" aria-hidden="true">
                  {Array.from({ length: Math.min(count, 3) }, (_, dot) => (
                    <i key={dot} />
                  ))}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      <div className="mini-calendar-selection">
        <strong>{format(dateFromKey(selectedKey), "EEEE, d MMMM")}</strong>
        {selectedItems.length ? (
          selectedItems.map((item) => (
            <button
              key={item.id}
              onClick={() => dispatch({ type: "select", id: item.id })}
            >
              <SubjectDot subjectId={item.subjectId} />
              <span>{item.displayName}</span>
              <small>
                {subjectsById.get(item.subjectId ?? "")?.displayName ??
                  itemKindLabel(item)}
              </small>
            </button>
          ))
        ) : (
          <span>Nothing due.</span>
        )}
        <Link to={`/calendar?date=${selectedKey}`}>Open calendar</Link>
      </div>
    </section>
  );
}
