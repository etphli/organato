import { useLocation, useNavigate } from "react-router-dom";
import {
  functionalUpdate,
  type PaginationState,
  type SortingState,
  type Updater,
} from "@tanstack/react-table";
import type { SavedView } from "@organato/domain/core";

interface AssignmentFilters {
  query: string;
  priority: string;
  subject: string;
}

interface AssignmentListState {
  filters?: Partial<AssignmentFilters>;
  sorting?: SortingState;
  pagination?: PaginationState;
}

type AssignmentHistoryState = {
  assignmentList?: AssignmentListState;
};

export const defaultAssignmentSorting: SortingState = [
  { id: "due", desc: false },
];
export const defaultAssignmentPageSize = 50;
const defaultPagination = { pageIndex: 0, pageSize: defaultAssignmentPageSize };

export function useAssignmentListState(savedView?: SavedView) {
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const list = (state as AssignmentHistoryState | null)?.assignmentList ?? {};
  const overrides = list.filters ?? {};
  const query = overrides.query ?? savedView?.filters.query ?? "";
  const priority =
    overrides.priority ?? savedView?.filters.priorities?.[0] ?? "";
  const subject = overrides.subject ?? "";
  const sorting =
    list.sorting ??
    (savedView?.sort.length
      ? savedView.sort.map(({ field, direction }) => ({
          id: field,
          desc: direction === "desc",
        }))
      : defaultAssignmentSorting);
  const pagination = list.pagination ?? defaultPagination;

  const update = (changes: Partial<AssignmentListState>) => {
    void navigate(
      { pathname, search, hash },
      {
        replace: true,
        preventScrollReset: true,
        state: { ...state, assignmentList: { ...list, ...changes } },
      },
    );
  };

  const updateFilters = (filters: Partial<AssignmentFilters>) =>
    update({ filters, pagination: { ...pagination, pageIndex: 0 } });

  return {
    query,
    priority,
    subject,
    sorting,
    pagination,
    hasOverrides: Object.keys(overrides).length > 0,
    setFilter: (field: keyof AssignmentFilters, value: string) =>
      updateFilters({ ...overrides, [field]: value }),
    clearFilters: () => updateFilters({}),
    setSorting: (next: Updater<SortingState>) =>
      update({
        sorting: functionalUpdate(next, sorting),
        pagination: { ...pagination, pageIndex: 0 },
      }),
    setPagination: (next: Updater<PaginationState>) =>
      update({ pagination: functionalUpdate(next, pagination) }),
  };
}
