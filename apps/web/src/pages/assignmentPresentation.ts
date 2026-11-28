import type { describeDeadline } from "../lib/deadlineDisplay";

export const priorityOptions = [
  { value: "", label: "—" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "urgent", label: "Urgent" },
];
export const statusOptions = [
  { value: "not_started", label: "Not started" },
  { value: "in_progress", label: "In progress" },
  { value: "submitted", label: "Submitted" },
  { value: "completed", label: "Completed" },
];
export function deadlineEmphasis(
  deadline: NonNullable<ReturnType<typeof describeDeadline>>,
) {
  if (deadline.overdue) return "danger-text";
  if (deadline.isToday) return "work-due-today";
  return undefined;
}
