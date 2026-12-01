import { describe, expect, it } from "vitest";
import { demoTask, aiTaskSchema, nextCandidates } from "../src/ai";
import {
  compareItems,
  createItemComparator,
  assertSecretFreeBackup,
  dateOnlyCutoffUtc,
  daysBetweenLocalDates,
  digestDeliveryKey,
  groupDigestItems,
  itemDeadline,
  mergeDeadlineFields,
  nextRecurrence,
  nextRecurrenceDeadline,
  validateBackupItem,
  visibleStatus,
  type OrganatoItem,
} from "../src";

const item = (overrides: Partial<OrganatoItem> = {}): OrganatoItem => ({
  id: "item-1",
  version: 1,
  kind: "work",
  classification: "assignment",
  sourceType: "manual",
  canvasAssignmentId: null,
  canvasCourseId: null,
  canvasHtmlUrl: null,
  sourceName: null,
  sourceDueAt: null,
  sourceUpdatedAt: null,
  sourcePayloadHash: null,
  displayName: "Essay",
  dueAt: "2026-07-27T06:00:00.000Z",
  dueDateLocal: null,
  dueHasExplicitTime: true,
  subjectId: "english",
  priority: null,
  workingStatus: "not_started",
  completedAt: null,
  submittedAt: null,
  notesMarkdown: "",
  recurrenceRule: null,
  recurrenceSeriesId: null,
  calendarEnabled: true,
  remindersEnabled: true,
  calendarSyncState: "pending",
  calendarNote: "",
  pinned: false,
  sortRank: 0,
  estimatedMinutes: null,
  archivedAt: null,
  archiveReason: null,
  sourceMissingSince: null,
  missingSyncCount: 0,
  createdAt: "2026-07-20T00:00:00.000Z",
  updatedAt: "2026-07-20T00:00:00.000Z",
  overrides: [],
  attachments: [],
  history: [],
  subtasks: [],
  links: { blockedBy: [], blocking: [] },
  ...overrides,
});

describe("domain invariants", () => {
  it("derives overdue without overwriting working status", () => {
    const work = item({ dueAt: "2026-07-20T00:00:00.000Z" });
    expect(visibleStatus(work, new Date("2026-07-25T00:00:00.000Z"))).toBe(
      "overdue",
    );
    expect(work.workingStatus).toBe("not_started");
  });

  it("uses Sydney calendar dates across offsets", () => {
    const from = new Date("2026-10-03T16:00:00.000Z");
    const to = new Date("2026-10-04T16:00:00.000Z");
    expect(daysBetweenLocalDates(from, to)).toBe(1);
  });

  it("treats a date-only deadline as Sydney 11:59 PM", () => {
    expect(dateOnlyCutoffUtc("2026-07-25").toISOString()).toBe(
      "2026-07-25T13:59:00.000Z",
    );
  });

  it("treats a UTC date-only deadline as 23:59Z, not Sydney-shifted", () => {
    expect(dateOnlyCutoffUtc("2026-01-15", "UTC").toISOString()).toBe(
      "2026-01-15T23:59:00.000Z",
    );
  });

  it("keeps cached timezone formatters correct across daylight-saving dates", () => {
    for (let repeat = 0; repeat < 3; repeat += 1) {
      expect(
        dateOnlyCutoffUtc("2026-07-25", "Australia/Sydney").toISOString(),
      ).toBe("2026-07-25T13:59:00.000Z");
      expect(
        dateOnlyCutoffUtc("2026-01-15", "Australia/Sydney").toISOString(),
      ).toBe("2026-01-15T12:59:00.000Z");
      expect(dateOnlyCutoffUtc("2026-01-15", "UTC").toISOString()).toBe(
        "2026-01-15T23:59:00.000Z",
      );
      expect(
        dateOnlyCutoffUtc("2026-01-15", "Asia/Kolkata").toISOString(),
      ).toBe("2026-01-15T18:29:00.000Z");
    }
  });

  it("resolves date-only deadlines in the workspace timezone", () => {
    const work = item({
      dueAt: null,
      dueDateLocal: "2026-01-15",
      dueHasExplicitTime: false,
    });
    expect(itemDeadline(work, "UTC")?.toISOString()).toBe(
      "2026-01-15T23:59:00.000Z",
    );
    expect(itemDeadline(work, "Australia/Sydney")?.toISOString()).toBe(
      "2026-01-15T12:59:00.000Z",
    );
  });

  it("accepts dependency links exported as link reference objects", () => {
    const candidate = item({
      links: {
        blockedBy: [{ itemId: "item-2", linkId: "link-1" }],
        // Legacy string-only exports remain valid alongside references.
        blocking: [{ itemId: "item-3", linkId: "link-2" }],
      },
    });
    const withLegacyStrings = {
      ...candidate,
      links: { blockedBy: candidate.links.blockedBy, blocking: ["item-3"] },
    };
    const result = validateBackupItem(candidate);
    const legacy = validateBackupItem(withLegacyStrings);
    expect(result.success).toBe(true);
    expect(legacy.success).toBe(true);
    if (result.success && legacy.success) {
      expect(result.data.links).toEqual({
        blockedBy: ["item-2"],
        blocking: ["item-3"],
      });
      expect(legacy.data.links).toEqual({
        blockedBy: ["item-2"],
        blocking: ["item-3"],
      });
    }
  });

  it("generates only the next recurring occurrence", () => {
    const next = nextRecurrence(new Date("2026-07-24T06:00:00.000Z"), {
      frequency: "weekdays",
      interval: 1,
      seriesId: "series-1",
    });
    expect(next.toISOString()).toBe("2026-07-27T06:00:00.000Z");
  });

  it("keeps date-only recurrences date-only across month boundaries", () => {
    expect(
      nextRecurrenceDeadline(
        {
          dueAt: null,
          dueDateLocal: "2026-07-31",
          dueHasExplicitTime: false,
        },
        { frequency: "monthly", interval: 1, seriesId: "series-1" },
      ),
    ).toEqual({
      dueAt: null,
      dueDateLocal: "2026-08-31",
      dueHasExplicitTime: false,
    });
    expect(
      nextRecurrenceDeadline(
        {
          dueAt: null,
          dueDateLocal: "2026-01-31",
          dueHasExplicitTime: false,
        },
        { frequency: "monthly", interval: 1, seriesId: "series-1" },
      ),
    ).toEqual({
      dueAt: null,
      dueDateLocal: "2026-02-28",
      dueHasExplicitTime: false,
    });
  });

  it("normalizes deadline patches into one coherent representation", () => {
    expect(
      mergeDeadlineFields(
        {
          dueAt: "2026-07-27T06:00:00.000Z",
          dueDateLocal: null,
          dueHasExplicitTime: true,
        },
        { dueDateLocal: "2026-07-30" },
      ),
    ).toEqual({
      dueAt: null,
      dueDateLocal: "2026-07-30",
      dueHasExplicitTime: false,
    });
    expect(
      mergeDeadlineFields(
        {
          dueAt: null,
          dueDateLocal: "2026-07-30",
          dueHasExplicitTime: false,
        },
        { dueAt: "2026-07-30T06:00:00.000Z" },
      ),
    ).toEqual({
      dueAt: "2026-07-30T06:00:00.000Z",
      dueDateLocal: null,
      dueHasExplicitTime: true,
    });
  });

  it("rejects contradictory or impossible deadline shapes", () => {
    expect(() =>
      mergeDeadlineFields(
        {
          dueAt: null,
          dueDateLocal: null,
          dueHasExplicitTime: false,
        },
        {
          dueAt: "2026-07-30T06:00:00.000Z",
          dueHasExplicitTime: false,
        },
      ),
    ).toThrow(/explicit time/i);
    expect(() =>
      mergeDeadlineFields(
        {
          dueAt: null,
          dueDateLocal: null,
          dueHasExplicitTime: false,
        },
        { dueDateLocal: "2026-02-30" },
      ),
    ).toThrow(/invalid/i);
  });

  it("deduplicates daily delivery keys by sorted normalized recipients", () => {
    expect(
      digestDeliveryKey("2026-07-25", ["B@example.com", "a@example.com"]),
    ).toBe("daily:2026-07-25:a@example.com,b@example.com");
  });

  it("groups incomplete due work and excludes completed work", () => {
    const now = new Date("2026-07-25T00:00:00.000Z");
    const groups = groupDigestItems(
      [item(), item({ id: "done", workingStatus: "completed" })],
      now,
    );
    expect(
      groups.flatMap((group) => group.items).map((entry) => entry.id),
    ).toEqual(["item-1"]);
  });

  it("detects credential-like fields in backup output", () => {
    expect(assertSecretFreeBackup('{"items":[]}')).toBe(true);
    expect(assertSecretFreeBackup('{"refresh_token":"nope"}')).toBe(false);
  });

  it("preserves keyed history snapshots and optional legacy override values in backups", () => {
    const before = { dueAt: null, notes: ["draft"] };
    const result = validateBackupItem({
      ...item(),
      history: [
        {
          id: "history-1",
          actorType: "system",
          actorIdentity: "system",
          action: "updated",
          summary: "Updated deadline",
          createdAt: "2026-07-25T00:00:00.000Z",
          before,
        },
      ],
      overrides: [
        {
          fieldName: "due",
          value: null,
          origin: "organato",
          updatedAt: "2026-07-25T00:00:00.000Z",
        },
      ],
    });
    expect(result).toMatchObject({
      success: true,
      data: { history: [{ before }], overrides: [{ value: null }] },
    });
  });

  it("rejects dangerous Canvas links and invalid date shapes in backups", () => {
    // Any https host is accepted (the server recomputes Canvas identity per
    // installation on restore), but non-https and credentialed URLs are not.
    expect(
      validateBackupItem(
        item({
          sourceType: "canvas",
          canvasAssignmentId: "42",
          canvasCourseId: "7",
          canvasHtmlUrl:
            "https://other-school.instructure.com/courses/7/assignments/42",
        }),
      ).success,
    ).toBe(true);
    expect(
      validateBackupItem(
        item({
          sourceType: "canvas",
          canvasAssignmentId: "42",
          canvasCourseId: "7",
          canvasHtmlUrl: "javascript:alert(1)",
        }),
      ).success,
    ).toBe(false);
    expect(
      validateBackupItem(
        item({
          sourceType: "canvas",
          canvasAssignmentId: "42",
          canvasCourseId: "7",
          canvasHtmlUrl: "https://user:pass@attacker.example/courses/7",
        }),
      ).success,
    ).toBe(false);
    expect(
      validateBackupItem(
        item({
          dueAt: null,
          dueDateLocal: "2026-02-30",
          dueHasExplicitTime: false,
        }),
      ).success,
    ).toBe(false);
  });
});

it("cached sorting matches deadline, overdue, priority, and name ordering across timezones", () => {
  const items = Array.from({ length: 150 }, (_, index) =>
    item({
      id: `sort-${index}`,
      displayName: `Work ${index % 11}`,
      dueAt: index % 3 === 0 ? "2026-10-08T04:00:00.000Z" : null,
      dueDateLocal:
        index % 3 === 1
          ? `2026-10-${String(1 + (index % 28)).padStart(2, "0")}`
          : null,
      dueHasExplicitTime: index % 3 === 0,
      priority: index % 2 ? "high" : "low",
      workingStatus: index % 7 === 0 ? "completed" : "not_started",
      archivedAt: index % 13 === 0 ? "2026-10-01T00:00:00.000Z" : null,
    }),
  );
  for (const timezone of [
    "Australia/Sydney",
    "America/New_York",
    "Pacific/Auckland",
    "UTC",
  ]) {
    for (const now of [
      new Date("2026-10-05T05:00:00.000Z"),
      new Date("2026-10-09T05:00:00.000Z"),
    ]) {
      expect(
        items
          .toSorted(createItemComparator(now, timezone))
          .map((entry) => entry.id),
      ).toEqual(
        items
          .toSorted((a, b) => compareItems(a, b, now, timezone))
          .map((entry) => entry.id),
      );
    }
  }
});

describe("AI planning boundaries", () => {
  it("parses a demo todo using the workspace date and leaves ambiguous times unresolved", () => {
    const now = new Date("2026-10-08T23:30:00Z");
    const subjects = [{ id: "english", displayName: "English" }];
    expect(
      demoTask(
        "Finish my English draft next Thursday at 5pm, high priority",
        subjects,
        "Australia/Sydney",
        now,
      ),
    ).toMatchObject({
      name: "Finish my English draft",
      subjectId: "english",
      date: "2026-10-15",
      time: "17:00",
      priority: "high",
    });
    expect(
      demoTask("Study tomorrow at 5", subjects, "Australia/Sydney", now),
    ).toMatchObject({
      date: "2026-10-10",
      time: null,
      clarification: expect.stringContaining("AM or PM"),
    });
    expect(
      demoTask("Study today", subjects, "Australia/Sydney", now).date,
    ).toBe("2026-10-09");
  });

  it("rejects invalid calendar dates and times without dates", () => {
    const task = {
      itemKind: "todo",
      name: "Study",
      subjectId: null,
      date: null,
      time: null,
      priority: null,
      clarification: null,
    };
    expect(
      aiTaskSchema.safeParse({ ...task, date: "2026-02-30" }).success,
    ).toBe(false);
    expect(aiTaskSchema.safeParse({ ...task, time: "17:00" }).success).toBe(
      false,
    );
  });

  it("recognises a time directly after a date without consuming numbers in the title", () => {
    const now = new Date("2026-12-01T12:00:00Z");
    expect(
      demoTask("Read chapter 4 Friday 3pm", [], "Australia/Sydney", now),
    ).toMatchObject({
      name: "Read chapter 4",
      date: "2026-12-04",
      time: "15:00",
      clarification: null,
    });
    expect(
      demoTask("Read chapter 4 Friday 13pm", [], "Australia/Sydney", now),
    ).toMatchObject({
      name: "Read chapter 4 13pm",
      date: "2026-12-04",
      time: null,
      clarification: expect.any(String),
    });
    expect(
      demoTask("Read chapter 4 Friday 3", [], "Australia/Sydney", now),
    ).toMatchObject({
      name: "Read chapter 4 3",
      date: "2026-12-04",
      time: null,
    });
  });

  it("excludes finished, archived and blocked work while ordering the rest by deadline", () => {
    const blocker = item({ id: "blocker", dueAt: "2026-10-15T00:00:00Z" });
    const blocked = item({
      id: "blocked",
      links: {
        blockedBy: [{ itemId: "blocker", linkId: "link" }],
        blocking: [],
      },
    });
    const earliest = item({ id: "early", dueAt: "2026-10-10T00:00:00Z" });
    const entries = [
      blocked,
      blocker,
      earliest,
      item({ id: "done", workingStatus: "completed" }),
      item({ id: "submitted", workingStatus: "submitted" }),
      item({ id: "archive", archivedAt: "2026-10-01T00:00:00Z" }),
    ];
    expect(
      nextCandidates(entries, "Australia/Sydney").map((entry) => entry.id),
    ).toEqual(["early", "blocker"]);
    blocker.workingStatus = "completed";
    expect(
      nextCandidates(entries, "Australia/Sydney").some(
        (entry) => entry.id === "blocked",
      ),
    ).toBe(true);
  });
});
