import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type PaginationState,
  type RowSelectionState,
  type SortingState,
} from "@tanstack/react-table";
import {
  Archive,
  Columns3,
  Eye,
  EyeOff,
  ExternalLink,
  Filter,
  GitCompareArrows,
  Link2,
  MoreHorizontal,
  Pin,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  itemDeadline,
  localDateKey,
  visibleStatus,
  type OrganatoItem,
  type SavedView,
  type WorkspaceSettings,
} from "@organato/domain/core";
import { deadlineStatusLabel, deadlineTime } from "../lib/deadlineDisplay";
import { usePlannerClock } from "../lib/usePlannerClock";
import { PageHeader } from "../components/PageHeader";
import {
  OrganatoActionMenu,
  OrganatoSelect,
} from "../components/OrganatoControls";
import { SubjectDot } from "../components/SubjectDot";
import { useOrganatoActions, useOrganatoData } from "../state/OrganatoProvider";
import { CreateWorkControl, type NewWorkItem } from "./CreateWorkForm";
import { DeleteWorkDialog } from "./DeleteWorkDialog";

const columnHelper = createColumnHelper<OrganatoItem>();
const defaultPageSize = 50;
const priorityOptions = [
  { value: "", label: "—" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "urgent", label: "Urgent" },
];
const statusOptions = [
  { value: "not_started", label: "Not started" },
  { value: "in_progress", label: "In progress" },
  { value: "submitted", label: "Submitted" },
  { value: "completed", label: "Completed" },
];
const assignmentsShowCompletedKey = "organato-assignments-show-completed-v1";
function loadShowCompletedPreference(): boolean {
  try {
    return (
      (localStorage.getItem(assignmentsShowCompletedKey) ??
        localStorage.getItem("organato-checkpoints-show-completed-v1")) ===
      "true"
    );
  } catch {
    return false;
  }
}

function saveShowCompletedPreference(value: boolean): void {
  try {
    localStorage.setItem(assignmentsShowCompletedKey, String(value));
  } catch {
    // The table still works when browser storage is unavailable.
  }
}

const sortFieldOptions = [
  { value: "due", label: "Due date" },
  { value: "priority", label: "Priority" },
  { value: "name", label: "Name" },
  { value: "status", label: "Status" },
  { value: "subject", label: "Subject" },
];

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
  const deadline = assignmentDeadline(item, now, settings);
  const priority = item.priority
    ? priorityOptions.find(({ value }) => value === item.priority)?.label
    : null;
  const statusText = statusOptions.find(
    ({ value }) => value === item.workingStatus,
  )?.label;
  return (
    <td className="work-compact">
      <div>
        {visibleColumns.has("due") ? (
          <span>
            {deadline ? (
              <time dateTime={deadline.iso}>
                {deadline.shortDate}
                {deadline.time ? ` at ${deadline.time}` : ""}
              </time>
            ) : (
              "No due date"
            )}
          </span>
        ) : null}
        {visibleColumns.has("days") && deadline?.relative ? (
          <span className={deadline.overdue ? "danger-text" : undefined}>
            {deadline.relative}
          </span>
        ) : null}
      </div>
      <div>
        {visibleColumns.has("subject") && subject ? (
          <span>{subject}</span>
        ) : null}
        {visibleColumns.has("priority") && priority ? (
          <span>{priority} priority</span>
        ) : null}
        {visibleColumns.has("status") &&
        statusText &&
        item.workingStatus !== "not_started" ? (
          <span>{statusText}</span>
        ) : null}
      </div>
    </td>
  );
}

function assignmentDeadline(
  item: OrganatoItem,
  now: Date,
  settings: Pick<WorkspaceSettings, "timezone" | "timeFormat">,
) {
  const due = itemDeadline(item, settings.timezone);
  if (!due) return null;
  const { timezone } = settings;
  const overdue = visibleStatus(item, now, timezone) === "overdue";
  const relative =
    item.workingStatus === "completed" || item.workingStatus === "submitted"
      ? null
      : deadlineStatusLabel(item, now, settings);
  const calendarDate = (includeYear: boolean) =>
    due.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      timeZone: timezone,
      ...(includeYear ? { year: "numeric" } : {}),
    });
  return {
    iso: due.toISOString(),
    date: calendarDate(true),
    shortDate: calendarDate(
      localDateKey(due, timezone).slice(0, 4) !==
        localDateKey(now, timezone).slice(0, 4),
    ),
    time: item.dueHasExplicitTime ? deadlineTime(due, settings) : null,
    relative,
    overdue,
  };
}

function matchesSavedAssignment(
  item: OrganatoItem,
  filters: SavedView["filters"] | undefined,
  status: ReturnType<typeof visibleStatus>,
  now: Date,
  timezone: string,
) {
  if (!filters) return true;
  if (filters.statuses?.length && !filters.statuses.includes(status))
    return false;
  if (filters.kinds?.length && !filters.kinds.includes(item.kind)) return false;
  if (
    filters.classifications?.length &&
    !filters.classifications.includes(item.classification)
  )
    return false;
  if (filters.sources?.length && !filters.sources.includes(item.sourceType))
    return false;
  if (
    filters.subjectIds?.length &&
    (!item.subjectId || !filters.subjectIds.includes(item.subjectId))
  )
    return false;
  const deadline = itemDeadline(item, timezone);
  switch (filters.due) {
    case "overdue":
      return status === "overdue";
    case "unscheduled":
      return deadline === null;
    case "today":
      return (
        deadline !== null &&
        localDateKey(deadline, timezone) === localDateKey(now, timezone)
      );
    case "this_week":
      return (
        (Boolean(filters.statuses?.length) ||
          (status !== "submitted" && status !== "completed")) &&
        deadline !== null &&
        deadline.getTime() >= now.getTime() &&
        deadline.getTime() <= now.getTime() + 7 * 86_400_000
      );
    default:
      return true;
  }
}

export default function WorkPage() {
  const page = "assignments";
  const { items, subjects, subjectsById, views, settings, ready } =
    useOrganatoData();
  const { dispatch } = useOrganatoActions();
  const [sorting, setSorting] = useState<SortingState>([
    { id: "due", desc: false },
  ]);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [selecting, setSelecting] = useState(false);
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: defaultPageSize,
  });
  const [query, setQuery] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [showColumns, setShowColumns] = useState(false);
  const [showSort, setShowSort] = useState(false);
  const [showCompleted, setShowCompleted] = useState(() =>
    loadShowCompletedPreference(),
  );
  const [priorityFilter, setPriorityFilter] = useState("");
  const [viewName, setViewName] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeView, setActiveView] = useState(
    () => searchParams.get("view") ?? "active",
  );
  const [deleteCandidate, setDeleteCandidate] = useState<OrganatoItem | null>(
    null,
  );
  const viewOptionsRef = useRef<HTMLDetailsElement>(null);
  const listControlsRef = useRef<HTMLDivElement>(null);
  const itemNoun = "assignment";
  const now = usePlannerClock();
  // Filtering to a smaller set must not strand the table on an empty page.
  useEffect(() => {
    setPagination((current) => ({ ...current, pageIndex: 0 }));
    setRowSelection({});
  }, [query, priorityFilter, activeView]);
  const closeViewOptions = () => {
    const details = viewOptionsRef.current;
    if (!details?.open) return;
    details.open = false;
    details.querySelector("summary")?.focus();
  };
  const pageViews = useMemo(
    () =>
      views.filter(
        (view) => view.page === "assignments" || view.page === "checkpoints",
      ),
    [views],
  );
  const createWork = useCallback(
    (item: NewWorkItem) => {
      dispatch({ type: "addWork", ...item });
    },
    [dispatch],
  );
  const closeDeleteDialog = useCallback(() => setDeleteCandidate(null), []);
  const deleteWork = useCallback(
    (candidate: OrganatoItem, confirmation: string) => {
      dispatch({ type: "deleteItem", id: candidate.id, confirmation });
      setDeleteCandidate(null);
    },
    [dispatch],
  );
  const viewOptions = useMemo(
    () => [
      { value: "active", label: "Active assignments", triggerLabel: "Active" },
      {
        value: "all",
        label: "All assignments",
        triggerLabel: "All",
      },
      ...views
        .filter(
          (view) => view.page === "assignments" || view.page === "checkpoints",
        )
        .map((view) => ({ value: view.id, label: view.name })),
    ],
    [views],
  );
  const activeSavedView = pageViews.find(({ id }) => id === activeView);
  const data = useMemo(
    () =>
      items.filter((item) => {
        if (item.kind !== "work" || item.archivedAt) return false;
        if (priorityFilter && item.priority !== priorityFilter) return false;
        const status = visibleStatus(item, now, settings.timezone);
        if (activeView !== "all" && !activeSavedView) {
          if (status === "completed" && !showCompleted) return false;
          if (status === "submitted" && !settings.showSubmittedActive)
            return false;
        }
        return matchesSavedAssignment(
          item,
          activeSavedView?.filters,
          status,
          now,
          settings.timezone,
        );
      }),
    [
      activeView,
      activeSavedView,
      items,
      now,
      priorityFilter,
      settings.showSubmittedActive,
      settings.timezone,
      showCompleted,
    ],
  );
  const columns = useMemo(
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
              type="button"
              aria-haspopup="dialog"
              onClick={() => dispatch({ type: "select", id: row.original.id })}
            >
              {row.original.displayName}
            </button>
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
            const deadline = assignmentDeadline(row.original, now, {
              timezone: settings.timezone,
              timeFormat: settings.timeFormat,
            });
            if (!deadline)
              return <span className="muted-text">No due date</span>;
            return (
              <span className="date-cell">
                <time dateTime={deadline.iso}>
                  {deadline.date} · {deadline.time ?? "All day"}
                </time>
                {table.getColumn("days")?.getIsVisible() &&
                deadline.relative ? (
                  <small
                    className={deadline.overdue ? "danger-text" : undefined}
                  >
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
          const deadline = assignmentDeadline(row.original, now, {
            timezone: settings.timezone,
            timeFormat: settings.timeFormat,
          });
          return (
            <span className={deadline?.overdue ? "danger-text" : undefined}>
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
      columnHelper.accessor("priority", {
        size: 95,
        header: "Priority",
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
              options={statusOptions}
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
        cell: ({ row }) => (
          <OrganatoActionMenu
            ariaLabel={`Actions for ${row.original.displayName}`}
            items={[
              {
                label: "Open details",
                onSelect: () =>
                  dispatch({ type: "select", id: row.original.id }),
              },
              {
                label: `Archive ${itemNoun}`,
                icon: <Archive size={14} aria-hidden="true" />,
                onSelect: () =>
                  dispatch({ type: "archive", id: row.original.id }),
              },
              {
                label: `Delete ${itemNoun}`,
                icon: <Trash2 size={14} aria-hidden="true" />,
                danger: true,
                onSelect: () => setDeleteCandidate(row.original),
              },
            ]}
          />
        ),
      }),
    ],
    [
      dispatch,
      now,
      settings.inlineEditing,
      settings.showSourceIcons,
      itemNoun,
      settings.timezone,
      settings.timeFormat,
      subjectsById,
      setDeleteCandidate,
    ],
  );
  const tableState = useMemo(
    () => ({ sorting, globalFilter: query, rowSelection, pagination }),
    [sorting, query, rowSelection, pagination],
  );
  const table = useReactTable({
    data,
    columns,
    state: tableState,
    onSortingChange: setSorting,
    onGlobalFilterChange: setQuery,
    onRowSelectionChange: setRowSelection,
    onPaginationChange: setPagination,
    enableRowSelection: true,
    getRowId: (item) => item.id,
    columnResizeMode: "onChange",
    autoResetPageIndex: false,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });
  const filteredRowCount = table.getFilteredRowModel().rows.length;
  useEffect(() => {
    setPagination((current) => {
      const lastPage = Math.max(
        0,
        Math.ceil(filteredRowCount / current.pageSize) - 1,
      );
      return current.pageIndex <= lastPage
        ? current
        : { ...current, pageIndex: lastPage };
    });
  }, [filteredRowCount]);
  const visibleColumns = new Set(
    table.getVisibleLeafColumns().map((column) => column.id),
  );
  const showSeparateDueStatus = !visibleColumns.has("due");
  const firstVisibleRow = filteredRowCount
    ? pagination.pageIndex * pagination.pageSize + 1
    : 0;
  const lastVisibleRow = Math.min(
    filteredRowCount,
    (pagination.pageIndex + 1) * pagination.pageSize,
  );
  const applySavedView = (id: string) => {
    if (id === "active" || id === "all") {
      setActiveView(id);
      setSearchParams(
        (current) => {
          if (id === "active") current.delete("view");
          else current.set("view", id);
          return current;
        },
        { replace: true },
      );
      setQuery("");
      setPriorityFilter("");
      setSorting([{ id: "due", desc: false }]);
      return;
    }
    const selected = pageViews.find((view) => view.id === id);
    if (!selected) return;
    setActiveView(id);
    setSearchParams(
      (current) => {
        current.set("view", id);
        return current;
      },
      { replace: true },
    );
    setQuery(selected?.filters.query ?? "");
    setPriorityFilter(selected?.filters.priorities?.[0] ?? "");
    if (selected?.sort.length) {
      setSorting(
        selected.sort.map((rule) => ({
          id: rule.field,
          desc: rule.direction === "desc",
        })),
      );
    }
    if (selected?.columns.length) {
      table.getAllLeafColumns().forEach((column) => {
        if (column.getCanHide() && !["select", "actions"].includes(column.id)) {
          column.toggleVisibility(selected.columns.includes(column.id));
        }
      });
    }
  };
  // Apply a shared ?view= link on load once saved views arrive.
  const appliedSharedView = useRef(false);
  useEffect(() => {
    if (appliedSharedView.current) return;
    const shared = pageViews.find((view) => view.id === activeView);
    if (!shared) {
      if (ready && activeView !== "active" && activeView !== "all") {
        setActiveView("active");
        setSearchParams(
          (current) => {
            current.delete("view");
            return current;
          },
          { replace: true },
        );
      }
      return;
    }
    appliedSharedView.current = true;
    applySavedView(shared.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageViews, ready]);
  const toggleCompleted = () => {
    const next = !showCompleted;
    setShowCompleted(next);
    setRowSelection({});
    saveShowCompletedPreference(next);
  };
  const assignments = items.filter(
    (item) => item.kind === "work" && !item.archivedAt,
  );
  const activeCount = assignments.filter(
    ({ workingStatus }) =>
      workingStatus !== "completed" &&
      (workingStatus !== "submitted" || settings.showSubmittedActive),
  ).length;
  const completedCount = assignments.filter(
    ({ workingStatus }) => workingStatus === "completed",
  ).length;
  const hasAssignments = assignments.length > 0;
  const resultNoun =
    query || priorityFilter
      ? filteredRowCount === 1
        ? "match"
        : "matches"
      : filteredRowCount === 1
        ? "item"
        : "items";
  const hasFilters = Boolean(
    query || priorityFilter || activeView !== "active",
  );
  const activeFilterCount =
    Number(Boolean(query)) + Number(Boolean(priorityFilter));
  const openListPanel = (panel: "sort" | "columns") => {
    setShowSort(panel === "sort" && !showSort);
    setShowColumns(panel === "columns" && !showColumns);
    closeViewOptions();
  };
  return (
    <div className="page work-page">
      <PageHeader
        title="Assignments"
        meta={
          activeView === "all"
            ? `${assignments.length} ${assignments.length === 1 ? "assignment" : "assignments"}`
            : activeSavedView
              ? ""
              : showCompleted && completedCount
                ? `${activeCount} active · ${completedCount} completed`
                : `${activeCount} active`
        }
        actions={
          <CreateWorkControl
            subjects={subjects}
            timezone={settings.timezone}
            settings={settings}
            onCreate={createWork}
          />
        }
      />
      <div
        ref={listControlsRef}
        className="work-view-controls"
        role="group"
        aria-label="Assignment list controls"
      >
        <OrganatoSelect
          ariaLabel="Assignment view"
          className="view-picker"
          options={viewOptions}
          value={activeView}
          onChange={applySavedView}
        />
        <button
          className="text-button work-filter-button"
          aria-expanded={showFilters}
          onClick={() => setShowFilters((value) => !value)}
        >
          <Filter size={16} aria-hidden="true" />
          Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
        </button>
        <button
          type="button"
          className="text-button work-sort-button"
          aria-expanded={showSort}
          onClick={() => openListPanel("sort")}
        >
          Sort
        </button>
        <button
          type="button"
          className="text-button work-select-mode"
          hidden={!selecting}
          aria-pressed={selecting}
          onClick={() => {
            if (selecting) setRowSelection({});
            setSelecting(!selecting);
          }}
        >
          Done
        </button>
        <details
          ref={viewOptionsRef}
          className="work-view-options"
          onKeyDown={(event) => {
            if (event.key !== "Escape" || !event.currentTarget.open) return;
            event.stopPropagation();
            closeViewOptions();
          }}
        >
          <summary aria-label="Assignment options">
            <MoreHorizontal size={18} aria-hidden="true" />
            <span className="work-options-label">Options</span>
          </summary>
          <div className="work-options-panel">
            {!selecting ? (
              <button
                type="button"
                className="work-start-selecting"
                onClick={() => {
                  setSelecting(true);
                  closeViewOptions();
                }}
              >
                Select assignments
              </button>
            ) : null}
            <button type="button" onClick={() => openListPanel("columns")}>
              <Columns3 size={16} aria-hidden="true" /> Columns
            </button>
            {activeView === "active" ? (
              <button
                type="button"
                aria-pressed={showCompleted}
                onClick={toggleCompleted}
              >
                {showCompleted ? (
                  <EyeOff size={16} aria-hidden="true" />
                ) : (
                  <Eye size={16} aria-hidden="true" />
                )}
                {showCompleted ? "Hide completed" : "Show completed"}
              </button>
            ) : null}
            {activeSavedView ? (
              <>
                <button
                  type="button"
                  aria-pressed={activeSavedView.isDefault}
                  onClick={() =>
                    dispatch({
                      type: "saveView",
                      view: {
                        ...activeSavedView,
                        isDefault: !activeSavedView.isDefault,
                      },
                    })
                  }
                >
                  <Pin size={16} aria-hidden="true" />
                  {activeSavedView.isDefault ? "Unpin view" : "Pin view"}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(window.location.href);
                      dispatch({ type: "toast", message: "View link copied" });
                    } catch {
                      dispatch({
                        type: "toast",
                        message: "Copy the link from the address bar.",
                      });
                    }
                  }}
                >
                  <Link2 size={16} aria-hidden="true" /> Copy view link
                </button>
              </>
            ) : null}
          </div>
        </details>
      </div>
      {table.getFilteredSelectedRowModel().rows.length ? (
        <div className="bulk-bar" role="toolbar" aria-label="Bulk actions">
          <strong>
            {table.getFilteredSelectedRowModel().rows.length} of{" "}
            {filteredRowCount} selected
          </strong>
          <button
            onClick={() => {
              const selected = table.getFilteredSelectedRowModel().rows;
              const proceed =
                !settings.confirmBulkArchive ||
                window.confirm(
                  selected.length === 1
                    ? `Archive “${selected[0]?.original.displayName}”? You can restore it from Settings → Data & archive.`
                    : `Archive ${selected.length} selected assignments? You can restore them from Settings → Data & archive.`,
                );
              if (!proceed) return;
              selected.forEach((row) =>
                dispatch({ type: "archive", id: row.original.id }),
              );
              setRowSelection({});
            }}
          >
            Archive
          </button>
          <button onClick={() => setRowSelection({})}>Clear</button>
        </div>
      ) : null}
      {showSort ? (
        <div
          className="filter-bar sort-bar"
          role="group"
          aria-label="Sort options"
        >
          <OrganatoSelect
            ariaLabel="Sort field"
            options={sortFieldOptions}
            value={sorting[0]?.id ?? "due"}
            onChange={(value) =>
              setSorting([{ id: value, desc: sorting[0]?.desc ?? false }])
            }
          />
          <button
            type="button"
            aria-label={`Sort direction: ${sorting[0]?.desc ? "descending" : "ascending"} — activate to toggle`}
            aria-pressed={Boolean(sorting[0]?.desc)}
            onClick={() =>
              setSorting([
                { id: sorting[0]?.id ?? "due", desc: !sorting[0]?.desc },
              ])
            }
          >
            {sorting[0]?.desc ? "Descending ↓" : "Ascending ↑"}
          </button>
          <button
            type="button"
            onClick={() => setSorting([{ id: "due", desc: false }])}
          >
            Reset
          </button>
        </div>
      ) : null}
      {showFilters ? (
        <div className="filter-bar">
          <input
            aria-label="Filter this view"
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter this view…"
          />
          <OrganatoSelect
            ariaLabel="Filter by priority"
            options={[
              { value: "", label: "Any priority" },
              { value: "low", label: "Low" },
              { value: "medium", label: "Medium" },
              { value: "high", label: "High" },
              { value: "urgent", label: "Urgent" },
            ]}
            value={priorityFilter}
            onChange={setPriorityFilter}
          />
          {filteredRowCount && activeFilterCount ? (
            <button
              onClick={() => {
                setQuery("");
                setPriorityFilter("");
              }}
            >
              Clear
            </button>
          ) : null}
          <input
            aria-label="Saved view name"
            value={viewName}
            onChange={(event) => setViewName(event.target.value)}
            placeholder="View name"
          />
          <button
            disabled={!viewName.trim()}
            onClick={() => {
              const sortable = new Set([
                "due",
                "priority",
                "name",
                "status",
                "subject",
                "created",
              ]);
              const filters = { ...activeSavedView?.filters };
              if (query) filters.query = query;
              else delete filters.query;
              if (priorityFilter)
                filters.priorities = [
                  priorityFilter as NonNullable<OrganatoItem["priority"]>,
                ];
              else delete filters.priorities;
              const view: SavedView = {
                id: crypto.randomUUID(),
                page,
                name: viewName.trim(),
                filters,
                sort: sorting.flatMap((entry) =>
                  sortable.has(entry.id)
                    ? [
                        {
                          field: entry.id as SavedView["sort"][number]["field"],
                          direction: entry.desc ? "desc" : "asc",
                        },
                      ]
                    : [],
                ),
                columns: table
                  .getVisibleLeafColumns()
                  .filter(
                    (column) => !["select", "actions"].includes(column.id),
                  )
                  .map((column) => column.id),
                columnWidths: table.getState().columnSizing,
                isDefault: false,
              };
              dispatch({ type: "saveView", view });
              setActiveView(view.id);
              setSearchParams(
                (current) => {
                  current.set("view", view.id);
                  return current;
                },
                { replace: true },
              );
              setViewName("");
            }}
          >
            Save view
          </button>
        </div>
      ) : null}
      {showColumns ? (
        <div className="column-menu" role="group" aria-label="Visible columns">
          {table
            .getAllLeafColumns()
            .filter(
              (column) =>
                column.getCanHide() &&
                !["select", "actions"].includes(column.id),
            )
            .map((column) => (
              <label key={column.id}>
                <input
                  type="checkbox"
                  checked={column.getIsVisible()}
                  onChange={column.getToggleVisibilityHandler()}
                />
                {column.id === "days" ? "Due status" : column.id}
              </label>
            ))}
        </div>
      ) : null}
      {filteredRowCount > Math.min(defaultPageSize, pagination.pageSize) ? (
        <nav className="list-pagination" aria-label={`${itemNoun} pages`}>
          <span>
            {firstVisibleRow}–{lastVisibleRow} of {filteredRowCount}
          </span>
          <label>
            Rows
            <select
              aria-label="Rows per page"
              value={pagination.pageSize}
              onChange={(event) => {
                table.setPageSize(Number(event.target.value));
                listControlsRef.current?.scrollIntoView?.({ block: "start" });
              }}
            >
              <option value="25">25</option>
              <option value="50">50</option>
              <option value="100">100</option>
            </select>
          </label>
          <button
            type="button"
            disabled={!table.getCanPreviousPage()}
            onClick={() => {
              table.previousPage();
              listControlsRef.current?.scrollIntoView?.({ block: "start" });
            }}
          >
            Previous
          </button>
          <button
            type="button"
            disabled={!table.getCanNextPage()}
            onClick={() => {
              table.nextPage();
              listControlsRef.current?.scrollIntoView?.({ block: "start" });
            }}
          >
            Next
          </button>
        </nav>
      ) : activeFilterCount || (filteredRowCount && activeSavedView) ? (
        <p className="item-count" role="status">
          {filteredRowCount} {resultNoun}
        </p>
      ) : null}
      <div className="database-table-wrap" hidden={filteredRowCount === 0}>
        <table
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
                tabIndex={0}
                aria-label={`Open details for ${row.original.displayName}`}
                onKeyDown={(event) => {
                  // Let embedded controls handle their own keys.
                  const target = event.target as HTMLElement;
                  if (
                    target !== event.currentTarget &&
                    !["TR"].includes(target.tagName)
                  ) {
                    return;
                  }
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    dispatch({ type: "select", id: row.original.id });
                  }
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    (
                      event.currentTarget
                        .nextElementSibling as HTMLElement | null
                    )?.focus();
                  }
                  if (event.key === "ArrowUp") {
                    event.preventDefault();
                    (
                      event.currentTarget
                        .previousElementSibling as HTMLElement | null
                    )?.focus();
                  }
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
                  dispatch({ type: "select", id: row.original.id });
                }}
              >
                {row
                  .getVisibleCells()
                  .filter(
                    (cell) =>
                      showSeparateDueStatus || cell.column.id !== "days",
                  )
                  .map((cell) => (
                    <td key={cell.id} className={`column-${cell.column.id}`}>
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext(),
                      )}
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
      {filteredRowCount === 0 ? (
        <div className="work-empty">
          <p aria-live="polite">
            {!hasAssignments
              ? "No assignments yet."
              : hasFilters
                ? "No assignments match this view."
                : "No active assignments."}
          </p>
          {!hasAssignments ? (
            <Link
              to={`?${new URLSearchParams([...searchParams, ["new", "1"]])}`}
              className="text-button"
            >
              Add an assignment
            </Link>
          ) : hasFilters ? (
            <button
              type="button"
              className="text-button"
              onClick={() => {
                if (activeFilterCount) {
                  setQuery("");
                  setPriorityFilter("");
                } else applySavedView("active");
              }}
            >
              {activeFilterCount
                ? "Clear filters"
                : "Return to active assignments"}
            </button>
          ) : !showCompleted ? (
            <button
              type="button"
              className="text-button"
              onClick={toggleCompleted}
            >
              Show completed assignments
            </button>
          ) : null}
        </div>
      ) : null}
      {deleteCandidate ? (
        <DeleteWorkDialog
          key={deleteCandidate.id}
          candidate={deleteCandidate}
          itemNoun={itemNoun}
          onCancel={closeDeleteDialog}
          onDelete={(confirmation) => deleteWork(deleteCandidate, confirmation)}
        />
      ) : null}
    </div>
  );
}
