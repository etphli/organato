import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OrganatoProvider } from "../state/OrganatoProvider";
import HomePage from "../pages/HomePage";
import { seedItems, seedSettings, seedSubjects } from "../data/seed";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
});

describe("Home", () => {
  it("does not ask users to classify Canvas work", () => {
    localStorage.clear();
    render(
      <MemoryRouter>
        <OrganatoProvider>
          <HomePage />
        </OrganatoProvider>
      </MemoryRouter>,
    );
    expect(screen.queryByText(/items to classify/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Assignment" })).toBeNull();
  });

  it("shows only unfinished future work in upcoming panels", () => {
    const template = seedItems.find(
      (item) => item.kind === "work" && item.classification === "assignment",
    )!;
    const future = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const past = new Date(Date.now() - 2 * 86_400_000).toISOString();
    localStorage.setItem(
      "organato-demo-state-v1",
      JSON.stringify({
        items: [
          {
            ...template,
            id: "future-active",
            displayName: "Future active assignment",
            dueAt: future,
            workingStatus: "not_started",
            completedAt: null,
          },
          {
            ...template,
            id: "future-completed",
            displayName: "Future completed assignment",
            dueAt: future,
            workingStatus: "completed",
            completedAt: new Date().toISOString(),
          },
          {
            ...template,
            id: "past-completed",
            displayName: "Past completed assignment",
            dueAt: past,
            workingStatus: "completed",
            completedAt: past,
          },
        ],
        subjects: seedSubjects,
        settings: seedSettings,
        views: [],
      }),
    );

    render(
      <MemoryRouter>
        <OrganatoProvider>
          <HomePage />
        </OrganatoProvider>
      </MemoryRouter>,
    );

    expect(
      screen.getAllByText("Future active assignment").length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText("Future completed assignment")).toBeNull();
    expect(screen.queryByText("Past completed assignment")).toBeNull();
  });

  it("shows each overdue assignment once and explains upcoming deadline risks", () => {
    vi.setSystemTime(new Date("2026-07-27T00:00:00Z"));
    const template = seedItems.find(
      (item) => item.kind === "work" && item.classification === "assignment",
    )!;
    const future = new Date(Date.now() + 5 * 86_400_000).toISOString();
    const past = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const tomorrow = new Date(Date.now() + 20 * 3_600_000).toISOString();
    const old = new Date(Date.now() - 4 * 86_400_000).toISOString();
    localStorage.clear();
    localStorage.setItem(
      "organato-demo-state-v1",
      JSON.stringify({
        items: [
          {
            ...template,
            id: "overdue-risk",
            displayName: "Overdue essay",
            dueAt: past,
            workingStatus: "not_started",
            completedAt: null,
          },
          {
            ...template,
            id: "future-fine",
            displayName: "Future essay",
            dueAt: future,
            workingStatus: "not_started",
            completedAt: null,
          },
          {
            ...template,
            id: "stalled-risk",
            displayName: "Stalled essay",
            dueAt: tomorrow,
            workingStatus: "not_started",
            completedAt: null,
            createdAt: old,
          },
        ],
        subjects: seedSubjects,
        settings: seedSettings,
        views: [],
      }),
    );

    render(
      <MemoryRouter>
        <OrganatoProvider>
          <HomePage />
        </OrganatoProvider>
      </MemoryRouter>,
    );

    const attention = screen.getByRole("region", { name: "Overdue" });
    expect(within(attention).getAllByText("Overdue essay")).toHaveLength(1);
    const next = screen.getByRole("region", { name: "Next due" });
    expect(within(next).getByText("Stalled essay")).toBeInTheDocument();
    expect(within(next).getByText("Due soon, not started")).toBeInTheDocument();
  });
});
