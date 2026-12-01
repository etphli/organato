import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type MouseEvent,
} from "react";
import { format } from "date-fns";
import { CalendarEvent } from "./CalendarEvent";
import { WeekTimeBands } from "./WeekTimeBands";
import type { CalendarTimeJump } from "./CalendarDayItems";
import { SelectedCalendarDay } from "./SelectedCalendarDay";
import {
  dateKeyFromDate,
  minutesInTimezone,
  weekTimeBands,
  type CalendarEntry,
} from "./model";

const emptyEntries: CalendarEntry[] = [];
const startHour = 0;
const endHour = 24;
const visibleMinutes = (endHour - startHour) * 60;
const hours = Array.from(
  { length: endHour - startHour },
  (_, index) => startHour + index,
);

function scrollToWeekHour(timeline: HTMLElement, hour: number) {
  const label = timeline
    .querySelector(".oc-week__time-axis")
    ?.children.item(Math.max(0, hour - startHour));
  if (!label) return;
  const origin = timeline.getBoundingClientRect().top - timeline.scrollTop;
  const wanted = Math.max(0, label.getBoundingClientRect().top - origin - 3);
  const boxes = Array.from(
    timeline.querySelectorAll(
      ".oc-week-event-slot > button, .oc-week__time-axis span",
    ),
    (element) => element.getBoundingClientRect(),
  ).sort((a, b) => a.top - b.top);
  const occupied: Array<{ top: number; bottom: number }> = [];
  for (const box of boxes) {
    const top = Math.floor(box.top - origin);
    const bottom = Math.ceil(box.bottom - origin);
    const previous = occupied.at(-1);
    if (previous && top <= previous.bottom)
      previous.bottom = Math.max(previous.bottom, bottom);
    else occupied.push({ top, bottom });
  }
  const overlap = occupied.find(
    ({ top, bottom }) => top < wanted && wanted < bottom,
  );
  timeline.scrollTop = overlap
    ? wanted - overlap.top <= overlap.bottom - wanted
      ? overlap.top
      : overlap.bottom
    : wanted;
}

function minuteFromPointer(
  event: MouseEvent<HTMLElement> | DragEvent<HTMLElement>,
): number {
  const bounds = event.currentTarget.getBoundingClientRect();
  const ratio = Math.max(
    0,
    Math.min(1, (event.clientY - bounds.top) / bounds.height),
  );
  return Math.min(
    23 * 60 + 45,
    Math.max(
      startHour * 60,
      Math.round((startHour * 60 + ratio * visibleMinutes) / 15) * 15,
    ),
  );
}

function groupsByStart(entries: CalendarEntry[]) {
  const groups: Array<{ minutes: number; entries: CalendarEntry[] }> = [];
  const scheduled = entries.toSorted(
    (first, second) => (first.startMinutes ?? 0) - (second.startMinutes ?? 0),
  );
  for (const entry of scheduled) {
    const minutes = Math.max(
      startHour * 60,
      entry.startMinutes ?? startHour * 60,
    );
    const previous = groups.at(-1);
    if (previous && minutes - previous.minutes < 60)
      previous.entries.push(entry);
    else groups.push({ minutes, entries: [entry] });
  }
  return groups;
}

export function WeekView({
  dates,
  entries,
  selectedDateKey,
  todayDateKey,
  timezone,
  now,
  timeFormat,
  dragEnabled,
  filtersActive,
  todayJump,
  searchReset,
  onSelectDate,
  onCreate,
  onOpenEntry,
  onMoveEntry,
  onClearFilters,
}: {
  dates: Date[];
  entries: Map<string, CalendarEntry[]>;
  selectedDateKey: string;
  todayDateKey: string;
  timezone: string;
  now: Date;
  timeFormat: "12h" | "24h";
  dragEnabled: boolean;
  filtersActive: boolean;
  todayJump: number;
  searchReset: number;
  onSelectDate(dateKey: string): void;
  onCreate(dateKey: string, minutes: number | null): void;
  onOpenEntry(entry: CalendarEntry): void;
  onMoveEntry(
    entry: CalendarEntry,
    dateKey: string,
    minutes: number | null,
  ): void;
  onClearFilters(): void;
}) {
  const weekKeys = dates.map(dateKeyFromDate);
  const visibleEntries = weekKeys.flatMap(
    (dateKey) => entries.get(dateKey) ?? [],
  );
  const nowDateKey = todayDateKey;
  const currentMinutes = minutesInTimezone(now, timezone);
  const currentTop = ((currentMinutes - startHour * 60) / visibleMinutes) * 100;
  const selectedEntries = entries.get(selectedDateKey) ?? emptyEntries;
  const timedMinutes = visibleEntries.flatMap(({ startMinutes }) =>
    startMinutes === null ? [] : [startMinutes],
  );
  const weekBands = weekTimeBands.map(({ label, from, to }) => {
    const minutes = timedMinutes.filter(
      (minute) => minute >= from && minute < to,
    );
    return { label, count: minutes.length, firstMinute: Math.min(...minutes) };
  });
  const showTimeBands = weekBands.some(({ count }) => count > 0);

  const weekGrid = useRef<HTMLDivElement>(null);
  const weekJumpOrigin = useRef<HTMLButtonElement | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const dayListRef = useRef<HTMLElement>(null);
  const [timeJump, setTimeJump] = useState<CalendarTimeJump | null>(null);
  const jumpToTime = (
    dateKey: string,
    minutes: number | null,
    origin: HTMLButtonElement,
    band?: string,
  ) => {
    weekJumpOrigin.current = origin;
    onSelectDate(dateKey);
    setTimeJump({ dateKey, minutes, ...(band ? { band } : {}) });
  };
  const positioned = useRef<{ dateKey: string; todayJump: number } | null>(
    null,
  );
  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    const previous = positioned.current;
    if (
      !scroll ||
      (previous?.dateKey === selectedDateKey &&
        previous.todayJump === todayJump)
    )
      return;
    const explicitToday = previous !== null && previous.todayJump !== todayJump;
    const firstScheduled = selectedEntries.find(
      (entry) => entry.startMinutes !== null,
    )?.startMinutes;
    const nextScheduled = selectedEntries.find(
      (entry) => (entry.startMinutes ?? -1) >= currentMinutes,
    )?.startMinutes;
    const track = scroll.querySelector(".oc-week__time-axis");
    const visibleSpan =
      (scroll.clientHeight / (track?.clientHeight ?? scroll.scrollHeight)) *
      visibleMinutes;
    const focusMinute =
      selectedDateKey === todayDateKey
        ? explicitToday ||
          nextScheduled == null ||
          nextScheduled - currentMinutes < visibleSpan - 90
          ? currentMinutes
          : nextScheduled
        : (firstScheduled ?? 8.5 * 60);
    positioned.current = { dateKey: selectedDateKey, todayJump };
    scrollToWeekHour(scroll, Math.floor((focusMinute - 90) / 60));
  }, [
    selectedDateKey,
    todayDateKey,
    todayJump,
    currentMinutes,
    selectedEntries,
  ]);

  const findDragged = (event: DragEvent<HTMLElement>) => {
    const itemId = event.dataTransfer.getData("application/x-organato-item");
    return visibleEntries.find((entry) => entry.item.id === itemId);
  };

  const renderDay = (date: Date) => {
    const dateKey = dateKeyFromDate(date);
    const isToday = dateKey === todayDateKey;
    const isSelected = dateKey === selectedDateKey;
    const itemCount = entries.get(dateKey)?.length ?? 0;
    return (
      <button
        type="button"
        key={dateKey}
        className={`oc-week-date${isToday ? " is-today" : ""}${isSelected ? " is-selected" : ""}`}
        onClick={() => {
          weekJumpOrigin.current = null;
          setTimeJump(null);
          onSelectDate(dateKey);
        }}
        aria-current={isToday ? "date" : undefined}
        aria-pressed={isSelected}
        aria-label={`${format(date, "EEEE d MMMM")}${itemCount ? `, ${itemCount} ${itemCount === 1 ? "item" : "items"}` : ""}`}
      >
        <span>{format(date, "EEE")}</span>
        <strong>{date.getDate()}</strong>
        <span className="oc-week-day-count" aria-hidden="true">
          {itemCount || null}
        </span>
      </button>
    );
  };

  return (
    <section
      className={`oc-week${visibleEntries.length ? "" : " is-empty"}`}
      aria-label="Week calendar"
    >
      <div
        ref={weekGrid}
        className={`oc-week-grid${visibleEntries.length ? " has-time-bands" : ""}`}
      >
        <div className="oc-week__header">
          <span aria-hidden="true" />
          {dates.map(renderDay)}
        </div>
        {visibleEntries.length ? (
          <WeekTimeBands
            dates={dates}
            entries={entries}
            selectedDateKey={selectedDateKey}
            onJump={jumpToTime}
            renderDay={renderDay}
            timeJump={timeJump}
          />
        ) : null}
        <div className="oc-week__all-day">
          <span>No set time</span>
          {dates.map((date) => {
            const dateKey = dateKeyFromDate(date);
            const allDayEntries = (entries.get(dateKey) ?? []).filter(
              (entry) => entry.isAllDay,
            );
            const visibleAllDay = allDayEntries.slice(0, 2);
            const moreAllDay = allDayEntries.length - visibleAllDay.length;
            return (
              <div
                key={dateKey}
                onClick={() => {
                  onSelectDate(dateKey);
                  onCreate(dateKey, null);
                }}
                onDragOver={(event) => {
                  if (dragEnabled) event.preventDefault();
                }}
                onDrop={(event) => {
                  if (!dragEnabled) return;
                  event.preventDefault();
                  const entry = findDragged(event);
                  if (entry) onMoveEntry(entry, dateKey, null);
                }}
              >
                {visibleAllDay.map((entry) => (
                  <CalendarEvent
                    key={entry.item.id}
                    entry={entry}
                    variant="week"
                    draggable={dragEnabled}
                    onDragStart={(event) => {
                      event.stopPropagation();
                      event.dataTransfer.setData(
                        "application/x-organato-item",
                        entry.item.id,
                      );
                    }}
                    onOpen={() => onOpenEntry(entry)}
                  />
                ))}
                {moreAllDay ? (
                  <button
                    type="button"
                    className="oc-week-all-day-more"
                    aria-label={`View ${allDayEntries.length} all-day items on ${format(date, "EEEE d MMMM")}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      dayListRef.current?.focus();
                      jumpToTime(dateKey, null, event.currentTarget);
                    }}
                  >
                    +{moreAllDay} more
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
        {showTimeBands ? (
          <div
            className="oc-week-jumps"
            role="group"
            aria-label="Jump within week timeline"
          >
            {weekBands.map(({ label, firstMinute, count }) => (
              <button
                key={label}
                type="button"
                disabled={!count}
                aria-label={`${label}, ${count} scheduled ${count === 1 ? "item" : "items"}`}
                onClick={() => {
                  const timeline = scrollRef.current;
                  if (!timeline || !count) return;
                  scrollToWeekHour(
                    timeline,
                    Math.floor((firstMinute - 35) / 60),
                  );
                  timeline.focus({ preventScroll: true });
                }}
              >
                <span>{label}</span>
                <strong>{count}</strong>
              </button>
            ))}
          </div>
        ) : null}
        <div
          ref={scrollRef}
          className="oc-week__scroll"
          role="region"
          aria-label="Week timeline"
          tabIndex={0}
          style={
            {
              "--oc-week-hours": hours.length,
              "--oc-week-track-height": `${hours.length * 52}px`,
            } as CSSProperties
          }
        >
          <div className="oc-week__time-axis" aria-hidden="true">
            {hours.map((hour) => (
              <span
                key={hour}
                style={
                  {
                    "--oc-hour-position": `${
                      ((hour - startHour) / (endHour - startHour)) * 100
                    }%`,
                  } as CSSProperties
                }
              >
                {timeFormat === "12h"
                  ? `${hour % 12 || 12} ${hour < 12 ? "am" : "pm"}`
                  : `${String(hour).padStart(2, "0")}:00`}
              </span>
            ))}
          </div>
          <div className="oc-week__days">
            {dates.map((date) => {
              const dateKey = dateKeyFromDate(date);
              const timedEntries = (entries.get(dateKey) ?? []).filter(
                (entry) => !entry.isAllDay,
              );
              return (
                <div
                  className="oc-week-day-column"
                  key={dateKey}
                  onDragOver={(event) => {
                    if (dragEnabled) event.preventDefault();
                  }}
                  onDrop={(event) => {
                    if (!dragEnabled) return;
                    event.preventDefault();
                    const entry = findDragged(event);
                    if (entry) {
                      onMoveEntry(entry, dateKey, minuteFromPointer(event));
                    }
                  }}
                >
                  <button
                    type="button"
                    className="oc-week-create-area"
                    aria-label={`Add timed to-do on ${format(date, "EEEE d MMMM")}`}
                    onClick={(event) => {
                      onSelectDate(dateKey);
                      onCreate(
                        dateKey,
                        event.detail ? minuteFromPointer(event) : 9 * 60,
                      );
                    }}
                  />
                  {dateKey === nowDateKey &&
                  currentTop >= 0 &&
                  currentTop <= 100 ? (
                    <span
                      className="oc-current-time"
                      style={{ top: `${currentTop}%` }}
                      aria-hidden="true"
                    />
                  ) : null}
                  {groupsByStart(timedEntries).map(
                    ({ minutes, entries: group }) => {
                      const entry = group[0];
                      if (!entry) return null;
                      const lastTime = group.at(-1)?.timeLabel;
                      const firstTime = entry.timeLabel;
                      const meridiem = lastTime?.match(/ (am|pm)$/)?.[0];
                      const timeLabel =
                        !lastTime || lastTime === firstTime
                          ? firstTime
                          : `${meridiem && firstTime.endsWith(meridiem) ? firstTime.slice(0, -meridiem.length) : firstTime}–${lastTime}`;
                      const overdueCount = group.filter(
                        ({ overdueLabel }) => overdueLabel,
                      ).length;
                      const top =
                        ((minutes - startHour * 60) / visibleMinutes) * 100;
                      const renderEvent = (item: CalendarEntry) => (
                        <CalendarEvent
                          key={item.item.id}
                          entry={item}
                          variant="week"
                          draggable={dragEnabled}
                          onDragStart={(event) => {
                            event.stopPropagation();
                            event.dataTransfer.setData(
                              "application/x-organato-item",
                              item.item.id,
                            );
                          }}
                          onOpen={() => onOpenEntry(item)}
                        />
                      );
                      return (
                        <div
                          className="oc-week-event-slot"
                          key={entry.item.id}
                          style={
                            { "--oc-event-top": `${top}%` } as CSSProperties
                          }
                        >
                          {group.length === 1 ? (
                            renderEvent(entry)
                          ) : (
                            <button
                              type="button"
                              className="oc-week-group-trigger"
                              title={`${timeLabel}, ${group.length} items${overdueCount ? `, ${overdueCount} overdue` : ""}`}
                              aria-label={`${timeLabel}, ${group.length} items${overdueCount ? `, ${overdueCount} overdue` : ""}`}
                              onClick={(event) => {
                                event.stopPropagation();
                                jumpToTime(
                                  dateKey,
                                  entry.startMinutes,
                                  event.currentTarget,
                                );
                              }}
                            >
                              <strong>
                                {overdueCount && overdueCount < group.length
                                  ? `${group.length} · `
                                  : null}
                                {overdueCount ? (
                                  <span className="oc-overdue-count">
                                    {overdueCount} overdue
                                  </span>
                                ) : (
                                  `${group.length} items`
                                )}
                              </strong>
                              <span>{firstTime}</span>
                              {lastTime && lastTime !== firstTime ? (
                                <span className="oc-week-group-end">
                                  {lastTime}
                                </span>
                              ) : null}
                            </button>
                          )}
                        </div>
                      );
                    },
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <SelectedCalendarDay
        key={selectedDateKey}
        ref={dayListRef}
        timeJump={timeJump}
        onReturnToWeek={() => {
          const grid = weekGrid.current;
          const origin = weekJumpOrigin.current;
          const selectedDates = grid?.querySelectorAll<HTMLButtonElement>(
            '.oc-week-date[aria-pressed="true"]',
          );
          const target =
            origin?.isConnected && origin.getClientRects().length
              ? origin
              : Array.from(selectedDates ?? []).find(
                  (button) => button.getClientRects().length,
                );
          if (origin?.closest(".oc-week-time-bands")) {
            grid
              ?.closest(".oc-calendar-page")
              ?.querySelector(".oc-toolbar")
              ?.scrollIntoView({ block: "start" });
          }
          target?.scrollIntoView({ block: "nearest", inline: "nearest" });
          target?.focus({ preventScroll: true });
          setTimeJump(null);
        }}
        searchReset={searchReset}
        dragEnabled={dragEnabled}
        dateKey={selectedDateKey}
        entries={selectedEntries}
        filtersActive={filtersActive}
        rangeHasEntries={visibleEntries.length > 0}
        rangeName="this week"
        onCreate={() => onCreate(selectedDateKey, null)}
        onOpenEntry={onOpenEntry}
        onClearFilters={onClearFilters}
      />
    </section>
  );
}
