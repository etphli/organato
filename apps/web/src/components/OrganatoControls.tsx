import { Check, ChevronDown, MoreHorizontal } from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  menuStyle,
  useFloatingMenu,
  useFloatingMenuDismissal,
} from "./floatingControls";

export interface OrganatoSelectOption {
  value: string;
  label: ReactNode;
  triggerLabel?: string;
  disabled?: boolean;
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
