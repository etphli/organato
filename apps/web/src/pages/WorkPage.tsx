import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type PaginationState,
  type RowSelectionState,
  type SortingState,
  type VisibilityState,
  type ColumnSizingState,
} from "@tanstack/react-table";
import {
  Columns3,
  Eye,
  EyeOff,
  Filter,
  Link2,
  MoreHorizontal,
  Pin,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  type OrganatoItem,
  type SavedView,
  type WorkspaceSettings,
} from "@organato/domain/core";
import { describeDeadline } from "../lib/deadlineDisplay";
import { usePlannerClock } from "../lib/usePlannerClock";
import { PageHeader } from "../components/PageHeader";
import { OrganatoSelect } from "../components/OrganatoControls";
import { useOrganatoActions, useOrganatoData } from "../state/OrganatoProvider";
import { CreateWorkControl, type NewWorkItem } from "./CreateWorkForm";
import { DeleteWorkDialog } from "./DeleteWorkDialog";
import {
  assignmentScopeFilters,
  assignmentViewOptions,
  buildAssignmentView,
} from "./assignmentViews";

import {
  deadlineEmphasis,
  priorityOptions,
  statusOptions,
} from "./assignmentPresentation";
import { useAssignmentColumns } from "./useAssignmentColumns";

import "./assignments.css";

const defaultPageSize = 50;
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
  const deadline = describeDeadline(item, now, settings);
  const priority = item.priority
    ? priorityOptions.find(({ value }) => value === item.priority)?.label
    : null;
  const statusText = statusOptions.find(
    ({ value }) => value === item.workingStatus,
  )?.label;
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
        {item.classification === "checkpoint" ? <span>Checkpoint</span> : null}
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
  const [listPanel, setListPanel] = useState<
    "filter" | "columns" | "sort" | "save" | null
  >(null);
  const showFilters = listPanel === "filter";
  const showColumns = listPanel === "columns";
  const showSort = listPanel === "sort";
  const showSaveView = listPanel === "save";
  const [showCompleted, setShowCompleted] = useState(() =>
    loadShowCompletedPreference(),
  );
  const [priorityFilter, setPriorityFilter] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("");
  const [viewName, setViewName] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  const activeView = searchParams.get("view") ?? "active";
  const [createdAssignmentId, setCreatedAssignmentId] = useState<string | null>(
    null,
  );
  const [deleteCandidate, setDeleteCandidate] = useState<OrganatoItem | null>(
    null,
  );
  const viewOptionsRef = useRef<HTMLDetailsElement>(null);
  const listControlsRef = useRef<HTMLDivElement>(null);
  const builtInLayout = useRef<{
    visible: VisibilityState;
    sizes: ColumnSizingState;
  }>({ visible: {}, sizes: {} });
  const lastAppliedView = useRef<string | null>(null);
  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      const options = viewOptionsRef.current;
      if (
        options?.open &&
        event.target instanceof Node &&
        !options.contains(event.target)
      ) {
        options.open = false;
      }
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);
  const itemNoun = "assignment";
  const now = usePlannerClock();
  // Filtering to a smaller set must not strand the table on an empty page.
  useEffect(() => {
    setPagination((current) => ({ ...current, pageIndex: 0 }));
    setRowSelection({});
  }, [query, priorityFilter, subjectFilter, activeView]);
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
  const pinnedViews = pageViews.filter((view) => view.isDefault);
  const createWork = useCallback(
    (item: NewWorkItem) => {
      dispatch({ type: "addWork", ...item, onCreated: setCreatedAssignmentId });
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
      ...assignmentViewOptions,
      ...pageViews
        .toSorted((a, b) => Number(b.isDefault) - Number(a.isDefault))
        .map((view) => ({ value: view.id, label: view.name })),
    ],
    [pageViews],
  );
  const activeSavedView = pageViews.find(({ id }) => id === activeView);
  const assignments = useMemo(
    () => items.filter((item) => item.kind === "work" && !item.archivedAt),
    [items],
  );
  const scope = useMemo(
    () =>
      activeSavedView?.filters ??
      assignmentScopeFilters(
        activeView,
        showCompleted,
        settings.showSubmittedActive,
      ),
    [activeSavedView, activeView, showCompleted, settings.showSubmittedActive],
  );
  const {
    result: data,
    activeCount,
    completedCount,
    todayCount,
    overdueCount,
  } = useMemo(
    () =>
      buildAssignmentView(
        assignments,
        subjectFilter ? { ...scope, subjectIds: [subjectFilter] } : scope,
        priorityFilter,
        now,
        settings,
      ),
    [assignments, scope, priorityFilter, subjectFilter, now, settings],
  );
  const columns = useAssignmentColumns(now, setDeleteCandidate);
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
  const visibleRows = table.getRowModel().rows;
  const recentAssignment = items.find(
    (item) => item.id === createdAssignmentId && !item.archivedAt,
  );
  const createdInView = visibleRows.some(
    (row) => row.id === createdAssignmentId,
  );
  useEffect(() => {
    if (!createdAssignmentId || !createdInView) return;
    const element = document.getElementById(
      `assignment-title-${createdAssignmentId}`,
    );
    if (!element) return;
    element.focus({ preventScroll: true });
    element.closest("tr")?.scrollIntoView?.({ block: "center" });
    setCreatedAssignmentId(null);
  }, [createdAssignmentId, createdInView]);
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
    if (activeView === id) return;
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (id === "active") next.delete("view");
      else next.set("view", id);
      return next;
    });
  };

  useEffect(() => {
    if (lastAppliedView.current === activeView || !ready) return;
    const builtIn = assignmentViewOptions.some(
      (option) => option.value === activeView,
    );
    if (!builtIn && !activeSavedView) {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.delete("view");
          return next;
        },
        { replace: true },
      );
      return;
    }
    if (
      assignmentViewOptions.some(
        (option) => option.value === lastAppliedView.current,
      )
    ) {
      const { columnSizing, columnVisibility } = table.getState();
      builtInLayout.current = {
        sizes: columnSizing,
        visible: columnVisibility,
      };
    }
    lastAppliedView.current = activeView;
    const { sizes, visible } = builtInLayout.current;
    setQuery(activeSavedView?.filters.query ?? "");
    setPriorityFilter(activeSavedView?.filters.priorities?.[0] ?? "");
    setSubjectFilter("");
    const savedSort = activeSavedView?.sort;
    setSorting(
      savedSort?.length
        ? savedSort.map(({ field, direction }) => ({
            id: field,
            desc: direction === "desc",
          }))
        : [{ id: "due", desc: false }],
    );
    table.setColumnVisibility(
      activeSavedView?.columns.length
        ? Object.fromEntries(
            table
              .getAllLeafColumns()
              .filter(
                (column) =>
                  column.getCanHide() &&
                  !["select", "actions"].includes(column.id),
              )
              .map((column) => [
                column.id,
                activeSavedView.columns.includes(column.id),
              ]),
          )
        : visible,
    );
    table.setColumnSizing(activeSavedView?.columnWidths ?? sizes);
  }, [activeSavedView, activeView, ready, setSearchParams, table]);
  const toggleCompleted = () => {
    const next = !showCompleted;
    setShowCompleted(next);
    setRowSelection({});
    saveShowCompletedPreference(next);
  };
  const hasAssignments = assignments.length > 0;
  const resultNoun =
    query || priorityFilter || subjectFilter
      ? filteredRowCount === 1
        ? "match"
        : "matches"
      : filteredRowCount === 1
        ? "item"
        : "items";
  const hasFilters = Boolean(
    query || priorityFilter || subjectFilter || activeView !== "active",
  );
  const activeFilterCount =
    Number(Boolean(query)) +
    Number(Boolean(priorityFilter)) +
    Number(Boolean(subjectFilter));
  const openListPanel = (panel: "sort" | "columns" | "filter" | "save") => {
    setListPanel((current) => (current === panel ? null : panel));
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
              : activeView === "due-today"
                ? `${todayCount} due today`
                : activeView === "past-due"
                  ? `${overdueCount} overdue`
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
            onItemCreated={setCreatedAssignmentId}
          />
        }
      />
      {hasAssignments ? (
        <div className="work-table-toolbar">
          <div
            className="work-deadline-views"
            role="group"
            aria-label="Assignment deadline views"
          >
            <button
              type="button"
              aria-pressed={activeView === "due-today"}
              onClick={() =>
                applySavedView(
                  activeView === "due-today" ? "active" : "due-today",
                )
              }
            >
              <span>Due today</span>
              <strong>{todayCount}</strong>
            </button>
            <button
              type="button"
              aria-pressed={activeView === "past-due"}
              onClick={() =>
                applySavedView(
                  activeView === "past-due" ? "active" : "past-due",
                )
              }
            >
              <span>Overdue</span>
              <strong className={overdueCount ? "danger-text" : undefined}>
                {overdueCount}
              </strong>
            </button>
            {pinnedViews.map((view) => (
              <button
                type="button"
                key={view.id}
                className="work-pinned-view"
                aria-pressed={activeView === view.id}
                onClick={() =>
                  applySavedView(activeView === view.id ? "active" : view.id)
                }
              >
                <Pin size={14} aria-hidden="true" /> <span>{view.name}</span>
              </button>
            ))}
          </div>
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
              onClick={() => openListPanel("filter")}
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
                <button type="button" onClick={() => openListPanel("save")}>
                  Save current view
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
                      {activeSavedView.isDefault
                        ? "Unpin saved view"
                        : "Pin saved view"}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(
                            window.location.href,
                          );
                          dispatch({
                            type: "toast",
                            message: "View link copied",
                          });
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
        </div>
      ) : null}
      {activeFilterCount > 0 && !showFilters ? (
        <p className="work-filter-summary">
          <strong>
            {filteredRowCount} {filteredRowCount === 1 ? "match" : "matches"}
          </strong>
          {query ? <span>“{query}”</span> : null}
          {subjectFilter ? (
            <span>
              {subjectsById.get(subjectFilter)?.displayName ?? "Subject"}
            </span>
          ) : null}
          {priorityFilter ? (
            <span>
              {
                priorityOptions.find(
                  (option) => option.value === priorityFilter,
                )?.label
              }{" "}
              priority
            </span>
          ) : null}
        </p>
      ) : null}
      {recentAssignment && !createdInView ? (
        <div className="work-created" role="status">
          Added “{recentAssignment.displayName}”.
          <button
            type="button"
            className="text-button"
            onClick={() => {
              if (createdAssignmentId)
                dispatch({ type: "select", id: createdAssignmentId });
            }}
          >
            Open assignment
          </button>
        </div>
      ) : null}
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
            ariaLabel="Filter by subject"
            options={[
              {
                value: "",
                label: scope?.subjectIds?.length
                  ? "Subjects in this view"
                  : "Any subject",
              },
              ...subjects
                .filter(
                  ({ id }) =>
                    !scope?.subjectIds?.length || scope.subjectIds.includes(id),
                )
                .map(({ id, displayName }) => ({
                  value: id,
                  label: displayName,
                })),
            ]}
            value={subjectFilter}
            onChange={setSubjectFilter}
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
                setSubjectFilter("");
              }}
            >
              Clear
            </button>
          ) : null}
        </div>
      ) : null}
      {showSaveView ? (
        <div
          className="filter-bar"
          role="group"
          aria-label="Save assignment view"
        >
          <input
            aria-label="Saved view name"
            autoFocus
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
              const filters = { ...scope };
              if (subjectFilter) filters.subjectIds = [subjectFilter];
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
              setSearchParams(
                (current) => {
                  current.set("view", view.id);
                  return current;
                },
                { replace: true },
              );
              setViewName("");
              setListPanel(null);
              viewOptionsRef.current?.querySelector("summary")?.focus();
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
      ) : (activeFilterCount && showFilters) ||
        (filteredRowCount && activeSavedView && !activeFilterCount) ? (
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
                  setSubjectFilter("");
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
