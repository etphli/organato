import {
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type RowSelectionState,
  type VisibilityState,
  type ColumnSizingState,
} from "@tanstack/react-table";
import {
  ArrowDownUp,
  Columns3,
  Eye,
  EyeOff,
  Filter,
  Link2,
  MoreHorizontal,
  Pin,
  Search,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useSearchParams } from "react-router-dom";
import { type OrganatoItem, type SavedView } from "@organato/domain/core";
import { usePlannerClock } from "../lib/usePlannerClock";
import { PageHeader } from "../components/PageHeader";
import { OrganatoSelect } from "../components/OrganatoControls";
import { useOrganatoActions, useOrganatoData } from "../state/OrganatoProvider";
import { CreateWorkControl, type NewWorkItem } from "./CreateWorkForm";
import { DeleteWorkDialog } from "./DeleteWorkDialog";
import {
  assignmentScopeFilters,
  assignmentViewOptions,
  assignmentsInDeadlineOrder,
  buildAssignmentView,
} from "./assignmentViews";

import { priorityOptions } from "./assignmentPresentation";
import { AssignmentTable } from "./AssignmentTable";
import { useAssignmentColumns } from "./useAssignmentColumns";
import {
  defaultAssignmentPageSize,
  defaultAssignmentSorting,
  useAssignmentListState,
} from "./useAssignmentListState";

import "./assignments.css";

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
  { value: "planner", label: "Next deadlines" },
  { value: "due", label: "Due date" },
  { value: "priority", label: "Priority" },
  { value: "name", label: "Name" },
  { value: "status", label: "Status" },
  { value: "subject", label: "Subject" },
];

export default function WorkPage() {
  const page = "assignments";
  const { items, subjects, subjectsById, views, settings, ready } =
    useOrganatoData();
  const { dispatch } = useOrganatoActions();
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [selecting, setSelecting] = useState(false);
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
  const toolsRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const tools = toolsRef.current;
    const page = tools?.parentElement;
    if (!tools || !page) return;
    const measure = () =>
      page.style.setProperty("--work-tools-height", `${tools.offsetHeight}px`);
    measure();
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(measure);
    observer?.observe(tools);
    return () => {
      observer?.disconnect();
      page.style.removeProperty("--work-tools-height");
    };
  }, []);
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
  const savedViewOptions = useMemo(
    () => [
      { value: "all", label: "All assignments", triggerLabel: "All" },
      ...pageViews
        .toSorted((a, b) => Number(b.isDefault) - Number(a.isDefault))
        .map((view) => ({
          value: view.id,
          label: view.isDefault ? `${view.name} · pinned` : view.name,
          triggerLabel: view.name,
        })),
    ],
    [pageViews],
  );
  const activeSavedView = pageViews.find(({ id }) => id === activeView);
  const {
    query,
    priority: priorityFilter,
    subject: subjectFilter,
    hasOverrides,
    sorting,
    pagination,
    setSorting,
    setPagination,
    setFilter,
    clearFilters,
  } = useAssignmentListState(activeSavedView);
  useEffect(() => {
    setRowSelection({});
  }, [query, priorityFilter, subjectFilter, activeView]);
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
  const plannerOrder = sorting.length === 0;
  const orderedData = useMemo(
    () =>
      plannerOrder
        ? assignmentsInDeadlineOrder(data, now, settings.timezone)
        : data,
    [data, now, plannerOrder, settings.timezone],
  );
  const sortLabel = sortFieldOptions.find(
    ({ value }) => value === (sorting[0]?.id ?? "planner"),
  )?.label;
  const prioritySort = sorting[0]?.id === "priority";
  const directionLabel = prioritySort
    ? sorting[0]?.desc
      ? "Highest first"
      : "Lowest first"
    : sorting[0]?.desc
      ? "Descending ↓"
      : "Ascending ↑";
  const columns = useAssignmentColumns(now, setDeleteCandidate);
  const tableState = useMemo(
    () => ({ sorting, globalFilter: query, rowSelection, pagination }),
    [sorting, query, rowSelection, pagination],
  );
  const table = useReactTable({
    data: orderedData,
    columns,
    state: tableState,
    onSortingChange: setSorting,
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
    if (!ready) return;
    const last = Math.max(
      0,
      Math.ceil(filteredRowCount / pagination.pageSize) - 1,
    );
    if (pagination.pageIndex > last)
      setPagination({ ...pagination, pageIndex: last });
  }, [filteredRowCount, pagination, ready, setPagination]);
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
    Number(Boolean(priorityFilter)) + Number(Boolean(subjectFilter));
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
      <div className="work-tools" ref={toolsRef}>
        {hasAssignments ? (
          <div className="work-table-toolbar">
            <div
              className="work-deadline-views"
              role="group"
              aria-label="Assignment deadline views"
            >
              {assignmentViewOptions
                .filter(({ value }) => value !== "all")
                .map(({ value, label, triggerLabel }) => (
                  <button
                    key={value}
                    type="button"
                    aria-label={label}
                    aria-description={
                      value === "due-today"
                        ? `${todayCount} remaining`
                        : value === "past-due"
                          ? `${overdueCount} items`
                          : undefined
                    }
                    aria-pressed={activeView === value}
                    onClick={() => applySavedView(value)}
                  >
                    {triggerLabel ?? label}
                    {value === "due-today" ? (
                      <strong>{todayCount}</strong>
                    ) : null}
                    {value === "past-due" ? (
                      <strong
                        className={overdueCount ? "danger-text" : undefined}
                      >
                        {overdueCount}
                      </strong>
                    ) : null}
                  </button>
                ))}
              <OrganatoSelect
                ariaLabel="More assignment views"
                className="work-saved-view-picker"
                options={savedViewOptions}
                placeholder="Views"
                value={
                  activeSavedView?.id ?? (activeView === "all" ? "all" : "")
                }
                onChange={applySavedView}
              />
            </div>
            <div
              ref={listControlsRef}
              className="work-view-controls"
              role="group"
              aria-label="Assignment list controls"
            >
              <div className="work-search">
                <Search size={16} aria-hidden="true" />
                <input
                  type="search"
                  aria-label="Search assignments"
                  value={query}
                  onChange={(event) => setFilter("query", event.target.value)}
                  placeholder="Find by name"
                />
                {query ? (
                  <button
                    type="button"
                    onClick={() => setFilter("query", "")}
                    aria-label="Clear assignment search"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
              <button
                className="text-button work-filter-button"
                aria-expanded={showFilters}
                aria-label={
                  activeFilterCount ? `Filter (${activeFilterCount})` : "Filter"
                }
                onClick={() => openListPanel("filter")}
              >
                <Filter size={16} aria-hidden="true" />
                <span className="work-filter-label">Filter</span>
                {activeFilterCount > 0 ? (
                  <span className="work-filter-count">{activeFilterCount}</span>
                ) : null}
              </button>
              <button
                type="button"
                className="text-button work-sort-button"
                aria-expanded={showSort}
                aria-label="Sort"
                aria-description={sortLabel}
                onClick={() => openListPanel("sort")}
              >
                <ArrowDownUp size={16} aria-hidden="true" />
                <span className="work-sort-trigger-label">Sort</span>
                <span className="work-sort-label" aria-hidden="true">
                  {" "}
                  · {sortLabel}
                </span>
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
                  if (event.key !== "Escape" || !event.currentTarget.open)
                    return;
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
                  <button
                    type="button"
                    onClick={() => openListPanel("columns")}
                  >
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
        {(query || activeFilterCount > 0) && !showFilters ? (
          <p className="work-filter-summary">
            <strong>
              {filteredRowCount} {filteredRowCount === 1 ? "match" : "matches"}
            </strong>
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
              value={sorting[0]?.id ?? "planner"}
              onChange={(value) =>
                setSorting(
                  value === "planner"
                    ? defaultAssignmentSorting
                    : [{ id: value, desc: value === "priority" }],
                )
              }
            />
            <button
              type="button"
              aria-label={`Sort direction: ${sorting[0]?.desc ? "descending" : "ascending"} — activate to toggle`}
              aria-pressed={Boolean(sorting[0]?.desc)}
              disabled={plannerOrder}
              onClick={() =>
                setSorting([
                  { id: sorting[0]?.id ?? "due", desc: !sorting[0]?.desc },
                ])
              }
            >
              {directionLabel}
            </button>
            <button
              type="button"
              onClick={() => setSorting(defaultAssignmentSorting)}
            >
              Reset
            </button>
          </div>
        ) : null}
        {showFilters ? (
          <div className="filter-bar">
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
                      !scope?.subjectIds?.length ||
                      scope.subjectIds.includes(id),
                  )
                  .map(({ id, displayName }) => ({
                    value: id,
                    label: displayName,
                  })),
              ]}
              value={subjectFilter}
              onChange={(value) => setFilter("subject", value)}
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
              onChange={(value) => setFilter("priority", value)}
            />
            {filteredRowCount && hasOverrides ? (
              <button type="button" onClick={clearFilters}>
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
                            field:
                              entry.id as SavedView["sort"][number]["field"],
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
          <div
            className="column-menu"
            role="group"
            aria-label="Visible columns"
          >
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
      </div>
      {filteredRowCount >
      Math.min(defaultAssignmentPageSize, pagination.pageSize) ? (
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
      <AssignmentTable
        table={table}
        selecting={selecting}
        hidden={filteredRowCount === 0}
        now={now}
      />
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
                if (hasOverrides) clearFilters();
                else applySavedView("active");
              }}
            >
              {hasOverrides ? "Clear filters" : "Return to active assignments"}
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
