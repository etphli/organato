import { format } from "date-fns";
import { dateKeyFromDate, weekTimeBands, type CalendarEntry } from "./model";

export function WeekTimeBands({
  dates,
  entries,
  selectedDateKey,
  onJump,
}: {
  dates: Date[];
  entries: Map<string, CalendarEntry[]>;
  selectedDateKey: string;
  onJump(
    dateKey: string,
    minutes: number | null,
    origin: HTMLButtonElement,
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
      <colgroup>
        <col />
        {days.map(({ key }) => (
          <col key={key} />
        ))}
      </colgroup>
      <thead>
        <tr>
          <th scope="col">Time of day</th>
          {days.map(({ date, key }) => (
            <th key={key} scope="col">
              {format(date, "EEE d MMM")}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {bands.map((band) => (
          <tr key={band.label}>
            <th scope="row">{band.label}</th>
            {days.map(({ date, key }) => {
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
                <td
                  key={key}
                  className={
                    key === selectedDateKey ? "is-selected" : undefined
                  }
                >
                  {first ? (
                    <button
                      type="button"
                      aria-label={`${format(date, "EEEE d MMMM")}, ${band.label.toLowerCase()}, ${group.length} ${group.length === 1 ? "item" : "items"}${overdueCount ? `, ${overdueCount} overdue` : ""}`}
                      onClick={(event) =>
                        onJump(key, first.startMinutes, event.currentTarget)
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
