import { describe, expect, it } from "vitest";
import { seedRelativeTo } from "../data/seed";

const sydneyTime = (iso: string) =>
  new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Sydney",
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(iso));

describe("demo seed dates", () => {
  it("leaves the seed untouched on its own day", () => {
    const value = { dueAt: "2026-07-27T06:00:00.000Z" };
    expect(seedRelativeTo(value, new Date(2026, 6, 25))).toBe(value);
  });

  it("moves timestamps by whole days and keeps the Sydney wall-clock time across daylight saving", () => {
    const shifted = seedRelativeTo(
      {
        dueAt: "2026-07-29T13:59:00.000Z",
        note: "2026-07-29",
        dueDateLocal: null,
      },
      new Date(2026, 11, 9),
    );
    // 11:59 pm on 29 July (AEST) becomes 11:59 pm on 13 December (AEDT).
    expect(sydneyTime(shifted.dueAt)).toBe(
      sydneyTime("2026-12-13T12:59:00.000Z"),
    );
    expect(shifted.dueAt).toBe("2026-12-13T12:59:00.000Z");
    expect(shifted.note).toBe("2026-07-29");
    expect(shifted.dueDateLocal).toBeNull();
  });
});
