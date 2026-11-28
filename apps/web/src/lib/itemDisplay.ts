import {
  workingStatuses,
  type OrganatoItem,
  type VisibleStatus,
} from "@organato/domain/core";

export function itemKindLabel(
  item: Pick<OrganatoItem, "kind" | "classification">,
) {
  if (item.kind === "todo") return "To-do";
  if (item.classification === "both") return "Assignment and checkpoint";
  return item.classification === "checkpoint" ? "Checkpoint" : "Assignment";
}

export function createItemTextMatcher(query: string) {
  const terms = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return (name: string, subject = "") => {
    const text = `${name} ${subject}`.toLocaleLowerCase();
    return terms.every((term) => text.includes(term));
  };
}

const statusLabels: Record<VisibleStatus, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  submitted: "Submitted",
  completed: "Completed",
  overdue: "Overdue",
  archived: "Archived",
};

export function itemStatusLabel(status: VisibleStatus) {
  return statusLabels[status];
}

export const workingStatusOptions = workingStatuses.map((value) => ({
  value,
  label: itemStatusLabel(value),
}));
