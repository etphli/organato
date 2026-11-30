import { describe, it, expect } from "vitest";
import {
  matchNotification,
  type NotificationTarget,
  type NotificationCandidate,
} from "../src/canvas-notification-matching";
const target: NotificationTarget = {
  id: "manual-geography",
  name: "Year 9 Geography yearly exam",
  courseId: "8",
  subjectName: "09 Geography - 2026",
  dueAt: "2026-11-11T00:20:00Z",
  dueDateLocal: null,
  assignmentId: null,
};
const candidate: NotificationCandidate = {
  courseId: "8",
  source: { kind: "file", id: "101" },
  name: "NOTIFICATION 2026 Year 9 Geography AT 4 Yearly Exam.docx",
  contextTitle: "",
  dueAt: null,
};
describe("automatic notification matching", () => {
  it("attaches a current course notification to a manual exam without needing a Canvas assignment ID", () =>
    expect(matchNotification(target, [candidate])).toEqual(candidate));
  it("finds an undated Canvas assignment notice for the matching manual yearly exam", () => {
    const file = {
      ...candidate,
      name: "Notification.docx",
      contextTitle:
        "2026 Year 9 Geography Assessment Task 4 Yearly Exam Notification",
    };
    expect(matchNotification(target, [file])).toEqual(file);
  });
  it("matches checkpoint numbers when the Canvas assignment description is empty", () => {
    const science = {
      ...target,
      name: "09 SCI Checkpoint 4: Topic Test",
      subjectName: "09 Science - 2026",
      assignmentId: "500",
    };
    const file = {
      ...candidate,
      name: "26_4 Year 9 Science Checkpoint 4 Notification.docx.pdf",
    };
    expect(matchNotification(science, [file])).toEqual(file);
    expect(
      matchNotification(science, [
        { ...file, name: "26_2 Year 9 Science Checkpoint 2 Notification.docx" },
      ]),
    ).toBeNull();
  });
  it("recognizes a final-examination notification page for a manual yearly exam", () => {
    const computing = {
      ...target,
      name: "Year 9 Computing Technology yearly exam",
      subjectName: "Stage 5 Computing Technology",
    };
    const page: NotificationCandidate = {
      ...candidate,
      source: {
        kind: "page",
        id: "600",
        slug: "year-9-final-exam-notification",
      },
      name: "Year 9 Assessment Task 3 - Final Examination Notification",
    };
    expect(matchNotification(computing, [page])).toEqual(page);
  });
  it("does not confuse past papers, marking criteria or an unrelated task with a notification", () => {
    for (const name of [
      "2026 Year 9 Geography AT 4 Exam.pdf",
      "2026 Year 9 Geography Yearly Exam Marking Criteria Notification.docx",
      "2025 Year 9 Geography Yearly Exam Notification.docx",
      "2026 Year 10 Geography Yearly Exam Notification.docx",
    ])
      expect(matchNotification(target, [{ ...candidate, name }])).toBeNull();
    expect(
      matchNotification(
        { ...target, name: "Morris: Romanticism Sample Responses" },
        [candidate],
      ),
    ).toBeNull();
    expect(
      matchNotification(target, [{ ...candidate, courseId: "999" }]),
    ).toBeNull();
  });
  it("requires a unique document rather than guessing between possible notices", () => {
    expect(
      matchNotification(target, [
        candidate,
        { ...candidate, source: { kind: "file", id: "102" } },
      ]),
    ).toBeNull();
    expect(
      matchNotification(target, [
        candidate,
        { ...candidate, contextTitle: "Assessment Tasks" },
      ]),
    ).toEqual(candidate);
  });
  it("uses a dated assignment reference when the file index lists the same file without a date", () => {
    const conflicting = { ...candidate, dueAt: "2026-12-11T00:20:00Z" };
    const compatible = { ...candidate, dueAt: target.dueAt };
    expect(matchNotification(target, [candidate, conflicting])).toBeNull();
    expect(matchNotification(target, [candidate, compatible])).toEqual(
      compatible,
    );
    expect(
      matchNotification({ ...target, dueAt: null }, [candidate, compatible]),
    ).toEqual(compatible);
  });
  it("does not attach a notice from another due date or assessment number", () => {
    expect(
      matchNotification(target, [
        { ...candidate, dueAt: "2026-12-11T00:20:00Z" },
      ]),
    ).toBeNull();
    const task = { ...target, name: "Year 9 Geography Assessment Task 4" };
    expect(
      matchNotification(task, [
        {
          ...candidate,
          name: "2026 Year 9 Geography Assessment Task 1 Notification.docx",
        },
      ]),
    ).toBeNull();
    expect(matchNotification(task, [candidate])).toEqual(candidate);
  });
});

it("does not let yearly-exam wording hide a conflicting assessment number", () => {
  const task = {
    ...target,
    name: "Year 9 Geography Assessment Task 4 Yearly Exam",
  };
  expect(
    matchNotification(task, [
      {
        ...candidate,
        name: "2026 Year 9 Geography Assessment Task 3 Yearly Exam Notification.docx",
      },
    ]),
  ).toBeNull();
  expect(
    matchNotification(target, [
      {
        ...candidate,
        name: "2026 Year 9 Geography Assessment Task 1 Notification.docx",
        contextTitle:
          "2026 Geography Assessment Task 4 Yearly Exam Notification",
      },
    ]),
  ).toBeNull();
});
