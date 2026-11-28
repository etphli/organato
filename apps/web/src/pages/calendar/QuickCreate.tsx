import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarDays } from "lucide-react";
import { isValidLocalDate } from "@organato/domain/core";
import { OrganatoTimeField } from "../../components/OrganatoControls";
import { OrganatoDatePicker } from "../../components/OrganatoDatePicker";
import { useDialogFocus } from "../../components/useDialogFocus";

function timeFromMinutes(minutes: number | null): string {
  const value = minutes ?? 9 * 60;
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(
    value % 60,
  ).padStart(2, "0")}`;
}

export function CalendarQuickCreate({
  dateKey,
  initialMinutes,
  timezone,
  timeFormat,
  firstDayOfWeek,
  onCancel,
  onSave,
}: {
  dateKey: string;
  initialMinutes: number | null;
  timezone: string;
  timeFormat: "12h" | "24h";
  firstDayOfWeek: 0 | 1;
  onCancel(): void;
  onSave(input: { name: string; dateKey: string; time: string | null }): void;
}) {
  const [name, setName] = useState("");
  const [date, setDate] = useState(dateKey);
  const [hasTime, setHasTime] = useState(initialMinutes !== null);
  const [time, setTime] = useState(() => timeFromMinutes(initialMinutes));
  const validDate = isValidLocalDate(date);
  const canSave =
    Boolean(name.trim()) && validDate && (!hasTime || Boolean(time));
  const dialogRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  useDialogFocus(true, dialogRef, titleRef, dateKey, ".app-shell");

  return createPortal(
    <div
      className="oc-quick-create-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onCancel();
      }}
    >
      <section
        ref={dialogRef}
        className="oc-quick-create"
        data-modal-popovers
        role="dialog"
        aria-modal="true"
        aria-labelledby="oc-quick-create-title"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            onCancel();
          }
        }}
      >
        <header>
          <div>
            <span className="oc-quick-create__mark" aria-hidden="true">
              ✓
            </span>
            <div>
              <h2 id="oc-quick-create-title">New to-do</h2>
            </div>
          </div>
          <button type="button" onClick={onCancel} aria-label="Close">
            ×
          </button>
        </header>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const trimmed = name.trim();
            if (!canSave) return;
            onSave({
              name: trimmed,
              dateKey: date,
              time: hasTime ? time : null,
            });
          }}
        >
          <input
            ref={titleRef}
            className="oc-quick-create__title"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="What needs doing?"
            aria-label="Todo title"
            required
          />
          <div className="oc-quick-create__fields">
            <label>
              <CalendarDays size={15} aria-hidden="true" />
              <span>Date</span>
              <OrganatoDatePicker
                timezone={timezone}
                firstDayOfWeek={firstDayOfWeek}
                ariaLabel="Date"
                clearable={false}
                value={date}
                onChange={setDate}
              />
            </label>
            <fieldset className="oc-quick-time">
              <legend>Time</legend>
              <div>
                <label>
                  <input
                    type="radio"
                    name="calendar-time-mode"
                    checked={!hasTime}
                    onChange={() => setHasTime(false)}
                  />
                  No set time
                </label>
                <label>
                  <input
                    type="radio"
                    name="calendar-time-mode"
                    checked={hasTime}
                    onChange={() => setHasTime(true)}
                  />
                  At a time
                </label>
              </div>
              {hasTime ? (
                <OrganatoTimeField
                  timeFormat={timeFormat}
                  allowAllDay={false}
                  value={time}
                  onChange={setTime}
                />
              ) : null}
            </fieldset>
          </div>
          {!validDate ? (
            <p className="oc-quick-date-error" role="status">
              Choose a date to save this to-do.
            </p>
          ) : null}
          <footer>
            <button type="button" onClick={onCancel}>
              Cancel
            </button>
            <button
              type="submit"
              className="oc-quick-create__submit"
              disabled={!canSave}
            >
              Create to-do
            </button>
          </footer>
        </form>
      </section>
    </div>,
    document.body,
  );
}

export function CalendarRescheduleDialog({
  title,
  currentDeadline,
  nextDeadline,
  onCancel,
  onConfirm,
}: {
  title: string;
  currentDeadline: string;
  nextDeadline: string;
  onCancel(): void;
  onConfirm(): void;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useDialogFocus(true, dialogRef, cancelRef, title, ".app-shell");

  return createPortal(
    <div
      className="oc-quick-create-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onCancel();
      }}
    >
      <section
        ref={dialogRef}
        className="oc-quick-create oc-reschedule"
        role="dialog"
        aria-modal="true"
        aria-labelledby="oc-reschedule-title"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            onCancel();
          }
        }}
      >
        <header>
          <h2 id="oc-reschedule-title">Change planner deadline</h2>
        </header>
        <p>{title}</p>
        <dl>
          <dt>Current deadline</dt>
          <dd>{currentDeadline}</dd>
          <dt>New deadline</dt>
          <dd>{nextDeadline}</dd>
        </dl>
        <p>Organato keeps this deadline when Canvas syncs.</p>
        <footer>
          <button ref={cancelRef} type="button" onClick={onCancel}>
            Cancel
          </button>
          <button
            className="oc-quick-create__submit"
            type="button"
            onClick={onConfirm}
          >
            Change deadline
          </button>
        </footer>
      </section>
    </div>,
    document.body,
  );
}
