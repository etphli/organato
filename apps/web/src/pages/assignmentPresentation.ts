import type { describeDeadline } from "../lib/deadlineDisplay";

export const priorityOptions = [
  { value: "", label: "—" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "urgent", label: "Urgent" },
];
export function deadlineEmphasis(
  deadline: NonNullable<ReturnType<typeof describeDeadline>>,
) {
  if (deadline.overdue) return "danger-text";
  if (deadline.isToday) return "work-due-today";
  return undefined;
}
