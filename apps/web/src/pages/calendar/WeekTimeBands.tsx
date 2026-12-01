import type { ReactNode } from "react";
import { format } from "date-fns";
import type { CalendarTimeJump } from "./CalendarDayItems";
import { dateKeyFromDate, weekTimeBands, type CalendarEntry } from "./model";

export function WeekTimeBands({
  dates,
  entries,
  selectedDateKey,
  onJump,
  renderDay,
  timeJump,
}: {
  dates: Date[];
  entries: Map<string, CalendarEntry[]>;
  selectedDateKey: string;
  renderDay(date: Date): ReactNode;
  timeJump: CalendarTimeJump | null;
  onJump(
    dateKey: string,
    minutes: number | null,
    origin: HTMLButtonElement,
    band: string,
  ): void;
}) {
  const days = dates.map((date) => ({ date, key: dateKeyFromDate(date) }));
  const hasNoSetTime = days.some(({ key }) =>
    entries.get(key)?.some(({ startMinutes }) => startMinutes === null),
  );
  const bands = hasNoSetTime
    ? [...weekTimeBands, { label: "No set time" }]
    : weekTimeBands;
  return (
    <table className="oc-week-time-bands" aria-label="Items by day and time">
      <thead>
        <tr>
          <th scope="col">Day</th>
          {bands.map(({ label }) => (
            <th key={label} scope="col">
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {days.map(({ date, key }) => (
          <tr
            key={key}
            className={key === selectedDateKey ? "is-selected" : undefined}
          >
            <th scope="row">{renderDay(date)}</th>
            {bands.map((band) => {
              const group =
                entries
                  .get(key)
                  ?.filter(({ startMinutes }) =>
                    "from" in band
                      ? startMinutes !== null &&
                        startMinutes >= band.from &&
                        startMinutes < band.to
                      : startMinutes === null,
                  ) ?? [];
              const first = group[0];
              const overdueCount = group.filter(
                ({ overdueLabel }) => overdueLabel,
              ).length;
              return (
                <td key={band.label}>
                  {first ? (
                    <button
                      type="button"
                      aria-current={
                        (timeJump?.dateKey === key &&
                          timeJump.band === band.label) ||
                        undefined
                      }
                      aria-label={`${format(date, "EEEE d MMMM")}, ${band.label.toLowerCase()}, ${group.length} ${group.length === 1 ? "item" : "items"}${overdueCount ? `, ${overdueCount} overdue` : ""}`}
                      onClick={(event) =>
                        onJump(
                          key,
                          first.startMinutes,
                          event.currentTarget,
                          band.label,
                        )
                      }
                    >
                      {group.length}
                      {overdueCount ? (
                        <span className="oc-overdue-mark" aria-hidden="true" />
                      ) : null}
                    </button>
                  ) : (
                    <span aria-hidden="true">–</span>
                  )}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
