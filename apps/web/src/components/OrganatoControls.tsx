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
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
} from "lucide-react";
import {
  type CSSProperties,
  type RefObject,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { localDateKey } from "@organato/domain/core";
import { usePlannerClock } from "../lib/usePlannerClock";
import { focusableElements } from "./useDialogFocus";

export interface OrganatoSelectOption {
  value: string;
  label: ReactNode;
  triggerLabel?: string;
  disabled?: boolean;
}

interface FloatingMenuPosition {
  top: number;
  left: number;
  width: number;
}

function useFloatingMenu(
  anchorRef: React.RefObject<HTMLElement | null>,
  open: boolean,
  minWidth: number,
  maxHeight: number,
) {
  const [position, setPosition] = useState<FloatingMenuPosition | null>(null);

  const updatePosition = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const bounds = anchor.getBoundingClientRect();
    const viewportPadding = 10;
    const gap = 6;
    const width = Math.min(
      Math.max(bounds.width, minWidth),
      window.innerWidth - viewportPadding * 2,
    );
    const availableBelow = window.innerHeight - bounds.bottom - viewportPadding;
    const availableAbove = bounds.top - viewportPadding;
    const opensAbove =
      availableBelow < Math.min(maxHeight, 280) &&
      availableAbove > availableBelow;
    const top = opensAbove
      ? Math.max(viewportPadding, bounds.top - Math.min(maxHeight, 340) - gap)
      : Math.min(
          Math.max(viewportPadding, bounds.bottom + gap),
          Math.max(
            viewportPadding,
            window.innerHeight - Math.min(maxHeight, 340) - viewportPadding,
          ),
        );
    const left = Math.min(
      Math.max(viewportPadding, bounds.left),
      Math.max(viewportPadding, window.innerWidth - width - viewportPadding),
    );
    setPosition((current) =>
      current &&
      current.top === top &&
      current.left === left &&
      current.width === width
        ? current
        : { top, left, width },
    );
  }, [anchorRef, maxHeight, minWidth]);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    let frame: number | null = null;
    const handleViewportChange = () => {
      if (frame !== null || document.hidden) return;
      frame = window.requestAnimationFrame(() => {
        frame = null;
        updatePosition();
      });
    };
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, {
      capture: true,
      passive: true,
    });
    document.addEventListener("visibilitychange", handleViewportChange);
    return () => {
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
      document.removeEventListener("visibilitychange", handleViewportChange);
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, [open, updatePosition]);

  return position;
}

function menuStyle(
  position: FloatingMenuPosition | null,
  maxHeight: number,
): CSSProperties {
  if (!position) return { visibility: "hidden" };
  return {
    left: position.left,
    maxHeight,
    top: position.top,
    width: position.width,
  };
}

function useFloatingMenuDismissal({
  triggerRef,
  menuRef,
  open,
  setOpen,
}: {
  triggerRef: RefObject<HTMLElement | null>;
  menuRef: RefObject<HTMLElement | null>;
  open: boolean;
  setOpen(open: boolean): void;
}) {
  const close = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, [setOpen, triggerRef]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      const target = event.target;
      if (
        !triggerRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        event.target instanceof Node &&
        (triggerRef.current?.contains(event.target) ||
          menuRef.current?.contains(event.target))
      ) {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };
    const handleFocusIn = (event: FocusEvent) => {
      if (
        event.target instanceof Node &&
        !triggerRef.current?.contains(event.target) &&
        !menuRef.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("focusin", handleFocusIn);
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [close, menuRef, open, setOpen, triggerRef]);
  return close;
}

function nextEnabledIndex(
  options: OrganatoSelectOption[],
  current: number,
  direction: 1 | -1,
): number {
  if (!options.length) return -1;
  for (let offset = 1; offset <= options.length; offset += 1) {
    const index =
      (current + offset * direction + options.length) % options.length;
    if (!options[index]?.disabled) return index;
  }
  return current;
}

export function OrganatoSelect({
  ariaLabel,
  autoFocus = false,
  className = "",
  disabled = false,
  options,
  initialOption,
  placeholder = "Select…",
  value,
  onChange,
}: {
  ariaLabel: string;
  autoFocus?: boolean;
  className?: string;
  disabled?: boolean;
  options: OrganatoSelectOption[];
  initialOption?: string;
  placeholder?: ReactNode;
  value: string;
  onChange(value: string): void;
}) {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(() =>
    Math.max(
      0,
      options.findIndex((option) => option.value === value),
    ),
  );
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const id = useId().replaceAll(":", "");
  const listboxId = `organato-select-${id}`;
  const position = useFloatingMenu(triggerRef, open, 150, 320);
  const selectedOption = options.find((option) => option.value === value);

  const close = useFloatingMenuDismissal({
    triggerRef,
    menuRef,
    open,
    setOpen,
  });

  const openMenu = useCallback(() => {
    if (disabled) return;
    const selectedIndex = options.findIndex(
      (option) => option.value === (initialOption ?? value),
    );
    setHighlightedIndex(
      selectedIndex >= 0 && !options[selectedIndex]?.disabled
        ? selectedIndex
        : Math.max(
            0,
            options.findIndex((option) => !option.disabled),
          ),
    );
    setOpen(true);
  }, [disabled, initialOption, options, value]);

  useLayoutEffect(() => {
    if (!open || !position) return;
    const option = menuRef.current?.children.item(highlightedIndex);
    if (option instanceof HTMLElement && !option.matches(":disabled")) {
      option.focus({ preventScroll: true });
      option.scrollIntoView?.({ block: "nearest" });
    }
  }, [highlightedIndex, open, position]);

  const choose = (option: OrganatoSelectOption) => {
    if (option.disabled) return;
    onChange(option.value);
    close();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === "Tab" && open) {
      close();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        openMenu();
        return;
      }
      setHighlightedIndex((current) =>
        nextEnabledIndex(options, current, event.key === "ArrowDown" ? 1 : -1),
      );
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      if (!open) return;
      event.preventDefault();
      const index =
        event.key === "Home"
          ? options.findIndex((option) => !option.disabled)
          : options.length -
            1 -
            [...options].reverse().findIndex((option) => !option.disabled);
      if (index >= 0) setHighlightedIndex(index);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!open) {
        openMenu();
        return;
      }
      const option = options[highlightedIndex];
      if (option) choose(option);
    }
  };

  return (
    <span className="organato-select">
      <button
        ref={triggerRef}
        autoFocus={autoFocus}
        type="button"
        className={`organato-select__trigger ${className}`.trim()}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        aria-controls={open ? listboxId : undefined}
        aria-describedby={`${listboxId}-value`}
        disabled={disabled}
        onClick={(event) => {
          event.stopPropagation();
          if (open) close();
          else openMenu();
        }}
        onKeyDown={handleKeyDown}
      >
        <span id={`${listboxId}-value`} className="organato-select__value">
          {selectedOption?.triggerLabel ?? selectedOption?.label ?? placeholder}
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
              id={listboxId}
              className="organato-select__menu"
              role="listbox"
              aria-label={ariaLabel}
              onKeyDown={handleKeyDown}
              style={menuStyle(position, 320)}
            >
              {options.map((option, index) => (
                <button
                  key={option.value || "__empty"}
                  type="button"
                  className={`organato-select__option${
                    index === highlightedIndex ? " is-highlighted" : ""
                  }${option.value === value ? " is-selected" : ""}${
                    option.disabled ? " is-disabled" : ""
                  }`}
                  role="option"
                  aria-selected={option.value === value}
                  disabled={option.disabled}
                  tabIndex={-1}
                  onClick={(event) => {
                    event.stopPropagation();
                    choose(option);
                  }}
                >
                  <span>{option.label}</span>
                  {option.value === value ? (
                    <Check size={14} aria-hidden="true" />
                  ) : null}
                </button>
              ))}
            </div>,
            triggerRef.current?.closest("[data-modal-popovers]") ??
              document.body,
          )
        : null}
    </span>
  );
}

export interface OrganatoActionMenuItem {
  label: string;
  onSelect(): void;
  icon?: ReactNode;
  danger?: boolean;
}

export function OrganatoActionMenu({
  ariaLabel,
  items,
}: {
  ariaLabel: string;
  items: OrganatoActionMenuItem[];
}) {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const id = useId().replaceAll(":", "");
  const menuId = `organato-action-menu-${id}`;
  const position = useFloatingMenu(triggerRef, open, 190, 260);

  const close = useFloatingMenuDismissal({
    triggerRef,
    menuRef,
    open,
    setOpen,
  });

  const openMenu = useCallback(
    (index = 0) => {
      setHighlightedIndex(Math.max(0, Math.min(index, items.length - 1)));
      setOpen(true);
    },
    [items.length],
  );

  const menuReady = open && position !== null;
  useLayoutEffect(() => {
    if (!menuReady) return;
    itemRefs.current[highlightedIndex]?.focus({ preventScroll: true });
  }, [highlightedIndex, menuReady]);

  return (
    <span className="organato-action-menu">
      <button
        ref={triggerRef}
        className="row-menu"
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={open ? menuId : undefined}
        onClick={(event) => {
          event.stopPropagation();
          if (open) close();
          else openMenu();
        }}
        onKeyDown={(event) => {
          if (
            event.key === "ArrowDown" ||
            event.key === "Enter" ||
            event.key === " "
          ) {
            event.preventDefault();
            openMenu();
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            openMenu(items.length - 1);
          }
        }}
      >
        <MoreHorizontal size={16} aria-hidden="true" />
      </button>
      {open
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              className="organato-action-menu__popover"
              role="menu"
              aria-label={ariaLabel}
              style={menuStyle(position, 260)}
            >
              {items.map((item, index) => (
                <button
                  key={item.label}
                  ref={(element) => {
                    itemRefs.current[index] = element;
                  }}
                  type="button"
                  className={item.danger ? "is-danger" : ""}
                  role="menuitem"
                  tabIndex={index === highlightedIndex ? 0 : -1}
                  onMouseEnter={() => setHighlightedIndex(index)}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                      event.preventDefault();
                      setHighlightedIndex(
                        (current) =>
                          (current +
                            (event.key === "ArrowDown" ? 1 : -1) +
                            items.length) %
                          items.length,
                      );
                    } else if (event.key === "Home" || event.key === "End") {
                      event.preventDefault();
                      setHighlightedIndex(
                        event.key === "Home" ? 0 : items.length - 1,
                      );
                    } else if (event.key === "Tab") {
                      close();
                    } else if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      close();
                      item.onSelect();
                    }
                  }}
                  onClick={(event) => {
                    event.stopPropagation();
                    close();
                    item.onSelect();
                  }}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </div>,
            triggerRef.current?.closest("[data-modal-popovers]") ??
              document.body,
          )
        : null}
    </span>
  );
}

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

function timeLabel(value: string, timeFormat: "12h" | "24h"): string {
  if (!value) return "No set time";
  if (timeFormat === "24h") return value;
  const [hourPart = "0", minutePart = "0"] = value.split(":");
  const hourValue = Number(hourPart);
  const minuteValue = Number(minutePart);
  const hour = hourValue % 12 || 12;
  return `${hour}:${String(minuteValue).padStart(2, "0")} ${hourValue >= 12 ? "PM" : "AM"}`;
}

const quarterHourOptions: OrganatoSelectOption[] = [
  { value: "", label: "No set time" },
  ...Array.from({ length: 96 }, (_, index) => {
    const hour = Math.floor(index / 4);
    const minute = (index % 4) * 15;
    const value = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    return { value, label: timeLabel(value, "12h") };
  }),
];

const quarterHourOptions24 = quarterHourOptions.map((option) =>
  option.value ? { ...option, label: option.value } : option,
);

export function dueTimeOptions(
  value: string,
  timeFormat: "12h" | "24h",
): OrganatoSelectOption[] {
  const options =
    timeFormat === "24h" ? quarterHourOptions24 : quarterHourOptions;
  if (options.some((option) => option.value === value)) return options;
  return [...options, { value, label: timeLabel(value, timeFormat) }].toSorted(
    (first, second) => first.value.localeCompare(second.value),
  );
}

export function OrganatoTimeField({
  value,
  timeFormat,
  ariaLabel = "Due time",
  disabled,
  allowAllDay = true,
  onChange,
}: {
  value: string;
  timeFormat: "12h" | "24h";
  ariaLabel?: string;
  disabled?: boolean;
  allowAllDay?: boolean;
  onChange(value: string): void;
}) {
  const [mode, setMode] = useState<"initial" | "manual" | "options">("initial");
  if (mode === "manual" && !disabled) {
    return (
      <span className="organato-manual-time">
        <input
          aria-label="Exact due time"
          autoFocus
          type="time"
          step={60}
          required={!allowAllDay}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <button
          type="button"
          className="text-button"
          onClick={() => setMode("options")}
        >
          Time options
        </button>
      </span>
    );
  }

  const options = dueTimeOptions(value, timeFormat);
  return (
    <OrganatoSelect
      ariaLabel={ariaLabel}
      autoFocus={mode === "options"}
      disabled={Boolean(disabled)}
      initialOption="manual"
      options={[
        { value: "manual", label: "Enter an exact time…" },
        ...(allowAllDay ? options : options.filter((option) => option.value)),
      ]}
      value={value}
      onChange={(next) => {
        if (next === "manual") setMode("manual");
        else onChange(next);
      }}
    />
  );
}
