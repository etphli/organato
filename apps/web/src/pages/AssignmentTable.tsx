import { useLayoutEffect, useRef } from "react";
import { flexRender, type Table } from "@tanstack/react-table";
import type { OrganatoItem, WorkspaceSettings } from "@organato/domain/core";
import { describeDeadline } from "../lib/deadlineDisplay";
import { itemKindLabel, itemStatusLabel } from "../lib/itemDisplay";
import {
  useOrganatoActions,
  useOrganatoWorkspace,
} from "../state/OrganatoProvider";
import { deadlineEmphasis, priorityOptions } from "./assignmentPresentation";

function CompactAssignmentDetails({
  item,
  subject,
  now,
  settings,
  visibleColumns,
}: {
  item: OrganatoItem;
  subject: string | undefined;
  now: Date;
  settings: WorkspaceSettings;
  visibleColumns: Set<string>;
}) {
  const deadline = describeDeadline(item, now, settings);
  const priority = item.priority
    ? priorityOptions.find(({ value }) => value === item.priority)?.label
    : null;
  const statusText = itemStatusLabel(item.workingStatus);
  return (
    <td className="work-compact">
      <div className="work-compact-deadline">
        {visibleColumns.has("due") ? (
          <span>
            {deadline ? (
              <time dateTime={deadline.iso}>
                {deadline.shortDate}
                {deadline.time ? ` · ${deadline.time}` : ""}
              </time>
            ) : (
              "No due date"
            )}
          </span>
        ) : null}
        {visibleColumns.has("days") && deadline?.relative ? (
          <span className={deadlineEmphasis(deadline)}>
            {deadline.relative}
          </span>
        ) : null}
      </div>
      <div className="work-compact-context">
        {item.classification === "checkpoint" ||
        item.classification === "both" ? (
          <span>{itemKindLabel(item)}</span>
        ) : null}
        {visibleColumns.has("subject") && subject ? (
          <span>{subject}</span>
        ) : null}
        {visibleColumns.has("priority") && priority ? (
          <span>{priority} priority</span>
        ) : null}
        {visibleColumns.has("status") &&
        item.workingStatus !== "not_started" ? (
          <span>{statusText}</span>
        ) : null}
      </div>
    </td>
  );
}

export function AssignmentTable({
  table,
  selecting,
  hidden,
  now,
}: {
  table: Table<OrganatoItem>;
  selecting: boolean;
  hidden: boolean;
  now: Date;
}) {
  const { dispatch } = useOrganatoActions();
  const { settings, subjectsById } = useOrganatoWorkspace();
  const visibleColumns = new Set(
    table.getVisibleLeafColumns().map(({ id }) => id),
  );
  const showSeparateDueStatus = !visibleColumns.has("due");
  const wrapRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const rowFocus = useRef<{
    row: HTMLTableRowElement;
    adjacentRows: (Element | null)[];
    focusedStatus: boolean;
  } | null>(null);
  useLayoutEffect(() => {
    const previous = rowFocus.current;
    if (!previous || previous.row.isConnected) return;
    rowFocus.current = null;
    if (document.activeElement !== document.body) return;
    const row = previous.adjacentRows.find((entry) => entry?.isConnected);
    const status = previous.focusedStatus
      ? row?.querySelector<HTMLButtonElement>(".column-status button")
      : null;
    const target = status?.getClientRects().length
      ? status
      : (row?.querySelector<HTMLButtonElement>(".work-title") ??
        wrapRef.current
          ?.closest("[data-dialog-list]")
          ?.querySelector<HTMLInputElement>("[data-dialog-list-fallback]"));
    target?.focus();
  });
  const { columnSizing, columnVisibility } = table.getState();
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const element = tableRef.current;
    if (!wrap || !element || hidden) return;
    const measure = () =>
      wrap.toggleAttribute(
        "data-sticky-columns",
        wrap.scrollWidth <= wrap.clientWidth + 1,
      );
    measure();
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(measure);
    observer?.observe(wrap);
    observer?.observe(element);
    return () => observer?.disconnect();
  }, [columnSizing, columnVisibility, hidden]);
  return (
    <div
      className="database-table-wrap"
      ref={wrapRef}
      hidden={hidden}
      onFocusCapture={(event) => {
        const row = event.target.closest<HTMLTableRowElement>("tbody tr");
        if (!row || !event.currentTarget.contains(row)) return;
        rowFocus.current = {
          row,
          adjacentRows: [row.nextElementSibling, row.previousElementSibling],
          focusedStatus: Boolean(event.target.closest(".column-status")),
        };
      }}
    >
      <table
        ref={tableRef}
        className={`database-table${settings.stickyNameColumn ? " sticky-name" : ""}${selecting ? " is-selecting" : ""}`}
      >
        <thead>
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id}>
              {group.headers
                .filter(
                  (header) =>
                    showSeparateDueStatus || header.column.id !== "days",
                )
                .map((header) => (
                  <th
                    key={header.id}
                    style={{ width: header.getSize() }}
                    aria-sort={
                      header.column.getIsSorted() === "asc"
                        ? "ascending"
                        : header.column.getIsSorted() === "desc"
                          ? "descending"
                          : "none"
                    }
                    className={`column-${header.id}`}
                  >
                    {header.column.getCanSort() ? (
                      <button
                        type="button"
                        className="column-sort-button"
                        onClick={header.column.getToggleSortingHandler()}
                        aria-label={`Sort by ${header.column.id}`}
                      >
                        {flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )}
                        {header.column.getIsSorted() ? (
                          <span aria-hidden="true">
                            {header.column.getIsSorted() === "asc"
                              ? " ↑"
                              : " ↓"}
                          </span>
                        ) : null}
                      </button>
                    ) : (
                      flexRender(
                        header.column.columnDef.header,
                        header.getContext(),
                      )
                    )}
                    <span
                      className={`column-resizer${header.column.getIsResizing() ? " active" : ""}`}
                      role="separator"
                      aria-orientation="vertical"
                      aria-label={`Resize ${header.column.id} column`}
                      aria-valuenow={Math.round(header.getSize())}
                      tabIndex={0}
                      onMouseDown={header.getResizeHandler()}
                      onTouchStart={header.getResizeHandler()}
                      onClick={(event) => event.stopPropagation()}
                      onKeyDown={(event) => {
                        if (
                          event.key === "ArrowLeft" ||
                          event.key === "ArrowRight"
                        ) {
                          event.preventDefault();
                          const delta = event.key === "ArrowLeft" ? -12 : 12;
                          const next = Math.max(60, header.getSize() + delta);
                          table.setColumnSizing((old) => ({
                            ...old,
                            [header.column.id]: next,
                          }));
                        }
                        if (event.key === "Home") {
                          event.preventDefault();
                          table.setColumnSizing((old) => {
                            const next = { ...old };
                            delete next[header.column.id];
                            return next;
                          });
                        }
                      }}
                    />
                  </th>
                ))}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr
              key={row.id}
              aria-label={`Open details for ${row.original.displayName}`}
              onKeyDown={(event) => {
                if (
                  !(event.target instanceof HTMLButtonElement) ||
                  !event.target.classList.contains("work-title")
                )
                  return;
                const sibling =
                  event.key === "ArrowDown"
                    ? event.currentTarget.nextElementSibling
                    : event.key === "ArrowUp"
                      ? event.currentTarget.previousElementSibling
                      : null;
                if (!sibling) return;
                event.preventDefault();
                sibling
                  .querySelector<HTMLButtonElement>(".work-title")
                  ?.focus();
              }}
              onClick={(event) => {
                // Clicks on inline selects/menus must not open the inspector.
                if (
                  (event.target as HTMLElement).closest(
                    "button, select, input, a",
                  )
                ) {
                  return;
                }
                event.currentTarget
                  .querySelector<HTMLButtonElement>(".work-title")
                  ?.focus({ preventScroll: true });
                dispatch({ type: "select", id: row.original.id });
              }}
            >
              {row
                .getVisibleCells()
                .filter(
                  (cell) => showSeparateDueStatus || cell.column.id !== "days",
                )
                .map((cell) => (
                  <td key={cell.id} className={`column-${cell.column.id}`}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              <CompactAssignmentDetails
                item={row.original}
                subject={
                  subjectsById.get(row.original.subjectId ?? "")?.displayName
                }
                now={now}
                settings={settings}
                visibleColumns={visibleColumns}
              />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
