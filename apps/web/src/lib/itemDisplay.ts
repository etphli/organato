import type { OrganatoItem } from "@organato/domain/core";

export function itemKindLabel(
  item: Pick<OrganatoItem, "kind" | "classification">,
) {
  if (item.kind === "todo") return "To-do";
  return item.classification === "checkpoint" ? "Checkpoint" : "Assignment";
}
