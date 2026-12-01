import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { seedItems, seedSettings, seedSubjects } from "../data/seed";
import CalendarPage from "../pages/CalendarPage";
import {
  buildCalendarEntries,
  defaultCalendarFilters,
  localDateTimeToIso,
  monthDates,
  rescheduleEntry,
} from "../pages/calendar/model";
import { OrganatoProvider } from "../state/OrganatoProvider";

function renderCalendar(initialEntry = "/calendar") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <OrganatoProvider>
        <CalendarPage />
      </OrganatoProvider>
    </MemoryRouter>,
  );
}

describe("Calendar", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-26T02:00:00.000Z"));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("creates a date-only todo only after confirmation", () => {
    renderCalendar();
    fireEvent.click(
      screen.getByRole("button", { name: /Sunday 26 July 2026/ }),
    );
    fireEvent.click(
      within(
        screen.getByRole("region", { name: "Selected calendar day" }),
      ).getByRole("button", { name: "Add to-do" }),
    );
    expect(
      screen.getByRole("dialog", { name: "New to-do" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Draft outline/ })).toBeNull();

    fireEvent.change(screen.getByRole("textbox", { name: "Todo title" }), {
      target: { value: "Draft outline" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create to-do" }));

    expect(screen.queryByRole("dialog", { name: "New to-do" })).toBeNull();
    expect(
      screen.getAllByRole("button", {
        name: /Draft outline, No set time, no subject, To-do, pending/,
      }),
    ).not.toHaveLength(0);
  }, 30_000);

  it("renders a real week surface and gives agenda navigation a range", () => {
    renderCalendar();
    fireEvent.click(screen.getByRole("button", { name: "Week" }));
    expect(screen.getByLabelText("Week calendar")).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: /Add timed to-do on/ }),
    ).toHaveLength(7);

    fireEvent.click(screen.getByRole("button", { name: "Agenda" }));
    fireEvent.click(screen.getByRole("button", { name: "Next period" }));
    expect(screen.getByText("August 2026")).toBeInTheDocument();
    expect(screen.getByLabelText("August 2026 agenda")).toBeInTheDocument();
  });

  it("opens a time band from the corresponding day in the compact week", () => {
    renderCalendar("/calendar?date=2026-07-25");
    fireEvent.click(screen.getByRole("button", { name: "Week" }));

    const week = within(
      screen.getByRole("table", { name: "Items by day and time" }),
    );
    const friday = week.getByRole("button", { name: "Friday 24 July" });
    fireEvent.click(friday);
    expect(friday).toHaveAttribute("aria-pressed", "true");

    const evening = week.getByRole("button", {
      name: /Saturday 25 July, evening, 2 items/,
    });
    fireEvent.click(evening);
    expect(evening).toHaveAttribute("aria-current", "true");
    const day = within(
      screen.getByRole("region", { name: "Selected calendar day" }),
    );
    expect(
      day.getByRole("heading", { name: "Saturday 25 July" }),
    ).toBeInTheDocument();
    expect(
      day.getByRole("button", { name: "Back to week" }),
    ).toBeInTheDocument();
  });

  it("persists the selected view and anchor on the device", () => {
    const first = renderCalendar();
    fireEvent.click(screen.getByRole("button", { name: "Agenda" }));
    fireEvent.click(screen.getByRole("button", { name: "Next period" }));
    first.unmount();

    renderCalendar();
    expect(screen.getByRole("button", { name: "Agenda" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByLabelText("August 2026 agenda")).toBeInTheDocument();
  });

  it("opens the date requested by a Home calendar link", () => {
    renderCalendar("/calendar?date=2026-08-24");

    expect(screen.getByText("August 2026")).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: /Monday 24 August 2026/,
      }),
    ).toHaveAttribute("tabindex", "0");
  });
});

describe("calendar model", () => {
  it("keeps date-only items visible and timezone-correct", () => {
    const dateOnly = {
      ...seedItems[0]!,
      id: "date-only",
      displayName: "Date-only work",
      classification: "assignment" as const,
      dueAt: null,
      dueDateLocal: "2026-07-30",
      dueHasExplicitTime: false,
      workingStatus: "not_started" as const,
      completedAt: null,
    };
    const timed = {
      ...seedItems[1]!,
      id: "timed",
      dueAt: "2026-07-25T14:37:00.000Z",
      dueDateLocal: null,
      dueHasExplicitTime: true,
    };
    const subjects = new Map(
      seedSubjects.map((subject) => [subject.id, subject]),
    );
    const entries = buildCalendarEntries(
      [dateOnly, timed],
      subjects,
      seedSettings,
      defaultCalendarFilters,
      new Date("2026-07-26T02:00:00.000Z"),
    );

    expect(entries[0]).toMatchObject({
      dateKey: "2026-07-26",
      startMinutes: 37,
      isAllDay: false,
    });
    expect(entries[1]).toMatchObject({
      dateKey: "2026-07-30",
      isAllDay: true,
      timeLabel: "No set time",
    });
    expect(
      rescheduleEntry(entries[1]!, "2026-08-02", "Australia/Sydney"),
    ).toMatchObject({
      dueAt: null,
      dueDateLocal: "2026-08-02",
      dueHasExplicitTime: false,
    });
    expect(
      rescheduleEntry(entries[0]!, "2026-08-02", "Australia/Sydney"),
    ).toMatchObject({
      dueAt: "2026-08-01T14:37:00.000Z",
      dueDateLocal: null,
      dueHasExplicitTime: true,
    });
    expect(
      rescheduleEntry(entries[0]!, "2026-08-02", "Australia/Sydney", null),
    ).toMatchObject({
      dueAt: null,
      dueDateLocal: "2026-08-02",
      dueHasExplicitTime: false,
    });
    expect(localDateTimeToIso("2026-07-26", "09:00", "Australia/Sydney")).toBe(
      "2026-07-25T23:00:00.000Z",
    );
    const july = monthDates("2026-07-26", 1);
    expect(july).toHaveLength(35);
    expect(july[0]?.getDate()).toBe(29);
    expect(july.at(-1)?.getDate()).toBe(2);
  });
});
