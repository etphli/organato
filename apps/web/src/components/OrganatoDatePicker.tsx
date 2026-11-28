import {
  addDays,
  addMonths,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { localDateKey } from "@organato/domain/core";
import { usePlannerClock } from "../lib/usePlannerClock";
import { focusableElements } from "./useDialogFocus";
import {
  menuStyle,
  useFloatingMenu,
  useFloatingMenuDismissal,
} from "./floatingControls";

function parseDateKey(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const result = new Date(year, month - 1, day, 12);
  return result.getFullYear() === year &&
    result.getMonth() === month - 1 &&
    result.getDate() === day
    ? result
    : null;
}

export function OrganatoDatePicker({
  ariaLabel,
  className = "",
  clearable = true,
  firstDayOfWeek = 1,
  placeholder = "Choose date",
  timezone,
  value,
  onChange,
}: {
  ariaLabel: string;
  className?: string;
  clearable?: boolean;
  firstDayOfWeek?: 0 | 1;
  placeholder?: ReactNode;
  timezone: string;
  value: string;
  onChange(value: string): void;
}) {
  const now = usePlannerClock();
  const todayKey = localDateKey(now, timezone);
  const today = parseDateKey(todayKey) ?? now;
  const selectedDate = parseDateKey(value);
  const [open, setOpen] = useState(false);
  const [activeDate, setActiveDate] = useState(() => selectedDate ?? today);
  const month = startOfMonth(activeDate);
  const activeDateKey = format(activeDate, "yyyy-MM-dd");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const dateButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const id = useId().replaceAll(":", "");
  const popoverId = `organato-date-picker-${id}`;
  const position = useFloatingMenu(triggerRef, open, 320, 400);

  const close = useFloatingMenuDismissal({
    triggerRef,
    menuRef,
    open,
    setOpen,
  });

  const openPicker = () => {
    setActiveDate(selectedDate ?? today);
    setOpen(true);
  };

  const firstDate = startOfWeek(startOfMonth(month), {
    weekStartsOn: firstDayOfWeek,
  });
  const lastDate = endOfWeek(endOfMonth(month), {
    weekStartsOn: firstDayOfWeek,
  });
  const weeks: Date[][] = [];
  for (let start = firstDate; start <= lastDate; start = addDays(start, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, day) => addDays(start, day)));
  }
  const weekdays = weeks[0] ?? [];

  const pickerReady = open && position !== null;
  useLayoutEffect(() => {
    if (
      !pickerReady ||
      menuRef.current?.querySelector("header")?.contains(document.activeElement)
    )
      return;
    dateButtonRefs.current[activeDateKey]?.focus({ preventScroll: true });
  }, [activeDateKey, pickerReady]);

  const moveMonth = (amount: number) =>
    setActiveDate((date) => addMonths(date, amount));

  return (
    <span className="organato-date-picker">
      <button
        ref={triggerRef}
        type="button"
        className={`organato-date-picker__trigger ${className}`.trim()}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? popoverId : undefined}
        onClick={(event) => {
          event.stopPropagation();
          if (open) close();
          else openPicker();
        }}
      >
        <CalendarDays size={15} aria-hidden="true" />
        <span>
          {selectedDate ? format(selectedDate, "d MMM yyyy") : placeholder}
        </span>
        <ChevronDown
          className={`organato-select__chevron${open ? " is-open" : ""}`}
          size={14}
          aria-hidden="true"
        />
      </button>
      {open
        ? createPortal(
            <div
              ref={menuRef}
              id={popoverId}
              className="organato-date-picker__popover"
              data-dialog-popover
              role="dialog"
              aria-label={`${ariaLabel} calendar`}
              style={menuStyle(position, 400)}
              onKeyDown={(event) => {
                if (event.key !== "Tab") return;
                const popup = event.currentTarget;
                const controls = focusableElements(popup);
                const boundary = event.shiftKey ? controls[0] : controls.at(-1);
                if (document.activeElement !== boundary) return;
                const trigger = triggerRef.current;
                const dialog = trigger?.closest<HTMLElement>(
                  "[data-modal-popovers]",
                );
                if (trigger && dialog) {
                  const peers = focusableElements(dialog).filter(
                    (element) => !popup.contains(element),
                  );
                  const anchorIndex = peers.indexOf(trigger);
                  if (anchorIndex >= 0) {
                    const nextIndex =
                      (anchorIndex + (event.shiftKey ? -1 : 1) + peers.length) %
                      peers.length;
                    event.preventDefault();
                    close();
                    peers[nextIndex]?.focus();
                    return;
                  }
                }
                close();
              }}
            >
              <header className="organato-date-picker__header">
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() => moveMonth(-1)}
                >
                  <ChevronLeft size={16} aria-hidden="true" />
                </button>
                <strong>{format(month, "MMMM yyyy")}</strong>
                <button
                  type="button"
                  aria-label="Next month"
                  onClick={() => moveMonth(1)}
                >
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </header>
              <div
                className="organato-date-picker__weekdays"
                aria-hidden="true"
              >
                {weekdays.map((date) => (
                  <span key={date.getDay()}>{format(date, "EEE")}</span>
                ))}
              </div>
              <div
                className="organato-date-picker__grid"
                role="grid"
                aria-label={format(month, "MMMM yyyy")}
              >
                {weeks.map((week, index) => (
                  <div
                    className="organato-date-picker__row"
                    role="row"
                    key={index}
                  >
                    {week.map((date) => {
                      const dateKey = format(date, "yyyy-MM-dd");
                      const selected = Boolean(
                        selectedDate && isSameDay(date, selectedDate),
                      );
                      return (
                        <div
                          key={dateKey}
                          role="gridcell"
                          aria-selected={selected}
                        >
                          <button
                            ref={(element) => {
                              dateButtonRefs.current[dateKey] = element;
                            }}
                            type="button"
                            className={`${isSameMonth(date, month) ? "" : "is-outside"}${selected ? " is-selected" : ""}${dateKey === todayKey ? " is-today" : ""}`}
                            aria-label={format(date, "EEEE d MMMM yyyy")}
                            aria-current={
                              dateKey === todayKey ? "date" : undefined
                            }
                            tabIndex={dateKey === activeDateKey ? 0 : -1}
                            onKeyDown={(event) => {
                              const offsets: Record<string, number> = {
                                ArrowLeft: -1,
                                ArrowRight: 1,
                                ArrowUp: -7,
                                ArrowDown: 7,
                              };
                              const offset = offsets[event.key];
                              if (offset !== undefined) {
                                event.preventDefault();
                                setActiveDate(addDays(date, offset));
                              } else if (
                                event.key === "Home" ||
                                event.key === "End"
                              ) {
                                event.preventDefault();
                                const dayIndex =
                                  (date.getDay() - firstDayOfWeek + 7) % 7;
                                setActiveDate(
                                  addDays(
                                    date,
                                    (event.key === "End" ? 6 : 0) - dayIndex,
                                  ),
                                );
                              } else if (
                                event.key === "PageUp" ||
                                event.key === "PageDown"
                              ) {
                                event.preventDefault();
                                moveMonth(event.key === "PageUp" ? -1 : 1);
                              } else if (
                                event.key === "Enter" ||
                                event.key === " "
                              ) {
                                event.preventDefault();
                                onChange(dateKey);
                                close();
                              }
                            }}
                            onClick={(event) => {
                              event.stopPropagation();
                              onChange(dateKey);
                              close();
                            }}
                          >
                            {format(date, "d")}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
              <footer className="organato-date-picker__footer">
                <button
                  type="button"
                  onClick={() => {
                    onChange(localDateKey(new Date(), timezone));
                    close();
                  }}
                >
                  Today
                </button>
                {clearable && value ? (
                  <button
                    type="button"
                    className="is-muted"
                    onClick={() => {
                      onChange("");
                      close();
                    }}
                  >
                    Clear date
                  </button>
                ) : null}
              </footer>
            </div>,
            triggerRef.current?.closest("[data-modal-popovers]") ??
              document.body,
          )
        : null}
    </span>
  );
}
