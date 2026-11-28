import { format } from "date-fns";
import { dateKeyFromDate, type CalendarEntry } from "./model";

const timeBands = [
  { label: "Morning", from: 0, to: 12 * 60 },
  { label: "Afternoon", from: 12 * 60, to: 18 * 60 },
  { label: "Evening", from: 18 * 60, to: 24 * 60 },
];

export function WeekTimeBands({
  dates,
  entries,
  selectedDateKey,
}: {
  dates: Date[];
  entries: Map<string, CalendarEntry[]>;
  selectedDateKey: string;
}) {
  const days = dates.map((date) => ({ date, key: dateKeyFromDate(date) }));
  return (
    <table
      className="oc-week-time-bands"
      aria-label="Scheduled items by time of day"
    >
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
        {timeBands.map(({ label, from, to }) => (
          <tr key={label}>
            <th scope="row">{label}</th>
            {days.map(({ key }) => {
              const count =
                entries
                  .get(key)
                  ?.filter(
                    ({ startMinutes }) =>
                      startMinutes !== null &&
                      startMinutes >= from &&
                      startMinutes < to,
                  ).length ?? 0;
              return (
                <td
                  key={key}
                  className={
                    key === selectedDateKey ? "is-selected" : undefined
                  }
                >
                  <span className={count ? "has-items" : undefined}>
                    {count || "–"}
                  </span>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
