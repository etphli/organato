import { createColumnHelper } from "@tanstack/react-table";
import { Archive, ExternalLink, GitCompareArrows, Trash2 } from "lucide-react";
import { useMemo } from "react";
import {
  itemDeadline,
  visibleStatus,
  type OrganatoItem,
} from "@organato/domain/core";
import { itemKindLabel, workingStatusOptions } from "../lib/itemDisplay";
import { describeDeadline } from "../lib/deadlineDisplay";
import {
  OrganatoActionMenu,
  OrganatoSelect,
} from "../components/OrganatoControls";
import { SubjectDot } from "../components/SubjectDot";
import {
  useOrganatoActions,
  useOrganatoWorkspace,
} from "../state/OrganatoProvider";
import { deadlineEmphasis, priorityOptions } from "./assignmentPresentation";

const columnHelper = createColumnHelper<OrganatoItem>();

export function useAssignmentColumns(
  now: Date,
  onDelete: (item: OrganatoItem) => void,
) {
  const { dispatch } = useOrganatoActions();
  const { settings, subjectsById } = useOrganatoWorkspace();
  return useMemo(
    () => [
      columnHelper.display({
        id: "select",
        size: 34,
        header: ({ table }) => (
          <input
            aria-label="Select all visible items"
            aria-checked={
              table.getIsSomePageRowsSelected()
                ? "mixed"
                : table.getIsAllPageRowsSelected()
                  ? "true"
                  : "false"
            }
            type="checkbox"
            checked={table.getIsAllPageRowsSelected()}
            ref={(element) => {
              if (element)
                element.indeterminate = table.getIsSomePageRowsSelected();
            }}
            onChange={table.getToggleAllPageRowsSelectedHandler()}
            onClick={(event) => event.stopPropagation()}
          />
        ),
        cell: ({ row }) => (
          <input
            aria-label={`Select ${row.original.displayName}`}
            type="checkbox"
            checked={row.getIsSelected()}
            onChange={row.getToggleSelectedHandler()}
            onClick={(event) => event.stopPropagation()}
          />
        ),
      }),
      columnHelper.accessor("displayName", {
        id: "name",
        size: 280,
        enableHiding: false,
        header: "Name",
        cell: ({ row }) => (
          <span className="work-name">
            <SubjectDot subjectId={row.original.subjectId} />
            <button
              className="work-title"
              data-dialog-return-target
              id={`assignment-title-${row.original.id}`}
              type="button"
              aria-haspopup="dialog"
              onClick={() => dispatch({ type: "select", id: row.original.id })}
            >
              {row.original.displayName}
            </button>
            {row.original.classification === "checkpoint" ||
            row.original.classification === "both" ? (
              <small className="work-kind">{itemKindLabel(row.original)}</small>
            ) : null}
            {settings.showSourceIcons &&
            row.original.sourceType === "canvas" ? (
              row.original.canvasHtmlUrl ? (
                <a
                  className="work-source-link"
                  href={row.original.canvasHtmlUrl}
                  target="_blank"
                  rel="noreferrer"
                  title="Open Canvas assignment"
                  aria-label={`Open Canvas assignment for ${row.original.displayName}`}
                  onClick={(event) => event.stopPropagation()}
                >
                  <ExternalLink size={12} />
                </a>
              ) : (
                <small title="Canvas source" aria-label="Canvas source">
                  <ExternalLink size={12} />
                </small>
              )
            ) : null}
            {settings.showSourceIcons && row.original.overrides.length ? (
              <small title="Manual override" aria-label="Manual override">
                <GitCompareArrows size={12} />
              </small>
            ) : null}
          </span>
        ),
      }),
      columnHelper.accessor(
        (item) => itemDeadline(item, settings.timezone)?.toISOString(),
        {
          id: "due",
          size: 150,
          header: "Due",
          sortingFn: "datetime",
          sortUndefined: "last",
          cell: ({ row, table }) => {
            const deadline = describeDeadline(row.original, now, {
              timezone: settings.timezone,
              timeFormat: settings.timeFormat,
            });
            if (!deadline)
              return <span className="muted-text">No due date</span>;
            return (
              <span className="date-cell">
                <time dateTime={deadline.iso} title={deadline.date}>
                  {deadline.shortDate}
                  {deadline.time ? ` · ${deadline.time}` : ""}
                </time>
                {table.getColumn("days")?.getIsVisible() &&
                deadline.relative ? (
                  <small className={deadlineEmphasis(deadline)}>
                    {deadline.relative}
                  </small>
                ) : null}
              </span>
            );
          },
        },
      ),
      columnHelper.display({
        id: "days",
        size: 125,
        header: "Due status",
        cell: ({ row }) => {
          const deadline = describeDeadline(row.original, now, {
            timezone: settings.timezone,
            timeFormat: settings.timeFormat,
          });
          return (
            <span className={deadline ? deadlineEmphasis(deadline) : undefined}>
              {deadline?.relative ?? "—"}
            </span>
          );
        },
      }),
      columnHelper.accessor("subjectId", {
        id: "subject",
        size: 115,
        header: "Subject",
        cell: ({ getValue }) =>
          subjectsById.get(getValue() ?? "")?.displayName ?? "—",
      }),
      columnHelper.accessor((item) => item.priority ?? undefined, {
        id: "priority",
        size: 95,
        header: "Priority",
        sortUndefined: "last",
        sortDescFirst: true,
        sortingFn: (first, second) =>
          priorityOptions.findIndex(
            ({ value }) => value === first.original.priority,
          ) -
          priorityOptions.findIndex(
            ({ value }) => value === second.original.priority,
          ),
        cell: ({ row, getValue }) => (
          <OrganatoSelect
            ariaLabel={`Priority for ${row.original.displayName}`}
            className={`inline-select priority-${getValue() ?? "blank"}`}
            disabled={!settings.inlineEditing}
            options={priorityOptions}
            value={getValue() ?? ""}
            onChange={(value) =>
              dispatch({
                type: "patchItem",
                id: row.original.id,
                patch: {
                  priority: (value || null) as OrganatoItem["priority"],
                },
              })
            }
          />
        ),
      }),
      columnHelper.accessor("workingStatus", {
        id: "status",
        size: 130,
        header: "Status",
        cell: ({ row }) => {
          const status = visibleStatus(row.original, now, settings.timezone);
          return (
            <OrganatoSelect
              ariaLabel={`Status for ${row.original.displayName}`}
              className={`inline-select status-${status}`}
              disabled={!settings.inlineEditing}
              options={workingStatusOptions}
              value={row.original.workingStatus}
              onChange={(value) =>
                dispatch({
                  type: "patchItem",
                  id: row.original.id,
                  patch: {
                    workingStatus: value as OrganatoItem["workingStatus"],
                  },
                })
              }
            />
          );
        },
      }),
      columnHelper.display({
        id: "actions",
        size: 32,
        cell: ({ row }) => {
          const canvasUrl =
            settings.showSourceIcons && row.original.sourceType === "canvas"
              ? row.original.canvasHtmlUrl
              : null;
          const workingStatus = row.original.workingStatus;
          const nextStatus =
            workingStatus === "not_started"
              ? "in_progress"
              : workingStatus === "completed"
                ? "not_started"
                : "completed";
          const statusAction =
            nextStatus === "in_progress"
              ? "Mark in progress"
              : nextStatus === "completed"
                ? "Mark complete"
                : "Reopen assignment";
          return (
            <OrganatoActionMenu
              ariaLabel={`Actions for ${row.original.displayName}`}
              items={[
                {
                  label: "Open details",
                  onSelect: () =>
                    dispatch({ type: "select", id: row.original.id }),
                },
                ...(settings.inlineEditing
                  ? [
                      {
                        label: statusAction,
                        onSelect: () =>
                          dispatch({
                            type: "patchItem",
                            id: row.original.id,
                            patch: { workingStatus: nextStatus },
                          }),
                      },
                    ]
                  : []),
                ...(canvasUrl
                  ? [
                      {
                        label: "Open in Canvas",
                        icon: <ExternalLink size={14} aria-hidden="true" />,
                        onSelect: () => {
                          window.open(
                            canvasUrl,
                            "_blank",
                            "noopener,noreferrer",
                          );
                        },
                      },
                    ]
                  : []),
                {
                  label: "Archive assignment",
                  icon: <Archive size={14} aria-hidden="true" />,
                  onSelect: () =>
                    dispatch({ type: "archive", id: row.original.id }),
                },
                {
                  label: "Delete assignment",
                  icon: <Trash2 size={14} aria-hidden="true" />,
                  danger: true,
                  onSelect: () => onDelete(row.original),
                },
              ]}
            />
          );
        },
      }),
    ],
    [
      dispatch,
      now,
      settings.inlineEditing,
      settings.showSourceIcons,
      settings.timezone,
      settings.timeFormat,
      subjectsById,
      onDelete,
    ],
  );
}
