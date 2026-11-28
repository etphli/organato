import { useEffect, useState } from "react";
import {
  defaultCalendarFilters,
  todayKey,
  type CalendarFilters,
  type CalendarPreferences,
  type CalendarTypeFilter,
  type CalendarView,
} from "./model";

const storageKey = "organato-calendar-preferences-v2";
const views = new Set<CalendarView>(["month", "week", "agenda"]);
const dateKeyPattern = /^\d{4}-\d{2}-\d{2}$/;

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

function readItemType(candidate: {
  type?: unknown;
  types?: unknown;
  showTodos?: unknown;
}): CalendarTypeFilter {
  if (
    candidate.type === "all" ||
    candidate.type === "assignment" ||
    candidate.type === "todo"
  ) {
    return candidate.type;
  }
  if (candidate.showTodos === false) return "assignment";
  const types = stringArray(candidate.types);
  const assignments = types.some((type) =>
    ["assignment", "checkpoint", "both", "unclassified"].includes(type),
  );
  const todos = types.includes("todo");
  if (assignments === todos) return "all";
  return assignments ? "assignment" : "todo";
}

function readFilters(value: unknown): CalendarFilters {
  if (!value || typeof value !== "object") return defaultCalendarFilters;
  const candidate = value as Partial<
    Record<keyof CalendarFilters | "types" | "showTodos", unknown>
  >;
  return {
    type: readItemType(candidate),
    subjectIds: stringArray(candidate.subjectIds),
    priorities: stringArray(candidate.priorities).filter(
      (entry): entry is CalendarFilters["priorities"][number] =>
        ["low", "medium", "high", "urgent"].includes(entry),
    ),
    statuses: stringArray(candidate.statuses).filter(
      (entry): entry is CalendarFilters["statuses"][number] =>
        ["active", "overdue", "submitted", "completed"].includes(entry),
    ),
  };
}

function defaultPreferences(
  defaultView: CalendarView,
  timezone: string,
): CalendarPreferences {
  const dateKey = todayKey(timezone);
  return {
    view: defaultView,
    anchorKey: dateKey,
    selectedDateKey: dateKey,
    filters: defaultCalendarFilters,
  };
}

function readPreferences(
  defaultView: CalendarView,
  timezone: string,
): CalendarPreferences {
  const fallback = defaultPreferences(defaultView, timezone);
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return fallback;
    const saved = JSON.parse(raw) as Partial<
      CalendarPreferences & { defaultView: CalendarView }
    >;
    return {
      view:
        saved.defaultView && saved.defaultView !== defaultView
          ? defaultView
          : saved.view && views.has(saved.view)
            ? saved.view
            : fallback.view,
      anchorKey:
        saved.anchorKey && dateKeyPattern.test(saved.anchorKey)
          ? saved.anchorKey
          : fallback.anchorKey,
      selectedDateKey:
        saved.selectedDateKey && dateKeyPattern.test(saved.selectedDateKey)
          ? saved.selectedDateKey
          : fallback.selectedDateKey,
      filters: readFilters(saved.filters),
    };
  } catch {
    return fallback;
  }
}

export function useCalendarPreferences(
  defaultView: CalendarView,
  timezone: string,
  initialDateKey: string | null = null,
) {
  const [preferences, setPreferences] = useState<CalendarPreferences>(() => {
    const saved = readPreferences(defaultView, timezone);
    return initialDateKey
      ? {
          ...saved,
          anchorKey: initialDateKey,
          selectedDateKey: initialDateKey,
        }
      : saved;
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ ...preferences, defaultView }),
      );
    } catch {
      // Calendar state is still usable when device storage is unavailable.
    }
  }, [defaultView, preferences]);

  return [preferences, setPreferences] as const;
}
