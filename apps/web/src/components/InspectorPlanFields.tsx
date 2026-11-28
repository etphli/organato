import type { OrganatoItem, Subject } from "@organato/domain/core";
import { useOrganatoActions } from "../state/OrganatoProvider";
import { OrganatoSelect } from "./OrganatoControls";

export function InspectorPlanFields({
  item,
  subjects,
}: {
  item: OrganatoItem;
  subjects: Subject[];
}) {
  const { dispatch } = useOrganatoActions();
  return (
    <dl className="inspector-plan-fields">
      <div className="inspector-subject-field">
        <dt>Subject</dt>
        <dd>
          <OrganatoSelect
            ariaLabel="Subject"
            options={[
              { value: "", label: "No subject" },
              ...subjects.map((subject) => ({
                value: subject.id,
                label: subject.displayName,
              })),
            ]}
            value={item.subjectId ?? ""}
            onChange={(value) =>
              dispatch({
                type: "patchItem",
                id: item.id,
                patch: { subjectId: value || null },
              })
            }
          />
        </dd>
      </div>
      <div>
        <dt>Priority</dt>
        <dd>
          <OrganatoSelect
            ariaLabel="Priority"
            options={[
              { value: "", label: "No priority" },
              { value: "low", label: "Low" },
              { value: "medium", label: "Medium" },
              { value: "high", label: "High" },
              { value: "urgent", label: "Urgent" },
            ]}
            value={item.priority ?? ""}
            onChange={(value) =>
              dispatch({
                type: "patchItem",
                id: item.id,
                patch: {
                  priority: (value || null) as typeof item.priority,
                },
              })
            }
          />
        </dd>
      </div>
      {item.kind === "todo" ? (
        <div className="inspector-repeat-field">
          <dt>Repeat</dt>
          <dd>
            <OrganatoSelect
              ariaLabel="Repeat"
              options={[
                { value: "", label: "Never" },
                { value: "daily", label: "Daily" },
                { value: "weekdays", label: "Weekdays" },
                { value: "weekly", label: "Weekly" },
                { value: "biweekly", label: "Every two weeks" },
                { value: "monthly", label: "Monthly" },
              ]}
              value={item.recurrenceRule?.frequency ?? ""}
              onChange={(value) => {
                const frequency = value as NonNullable<
                  typeof item.recurrenceRule
                >["frequency"];
                const seriesId = item.recurrenceSeriesId ?? crypto.randomUUID();
                dispatch({
                  type: "patchItem",
                  id: item.id,
                  patch: value
                    ? {
                        recurrenceRule: {
                          frequency,
                          interval: 1,
                          seriesId,
                        },
                        recurrenceSeriesId: seriesId,
                      }
                    : {
                        recurrenceRule: null,
                        recurrenceSeriesId: null,
                      },
                });
              }}
            />
          </dd>
        </div>
      ) : null}
    </dl>
  );
}
