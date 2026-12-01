import { Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { itemDeadline, localDateKey } from "@organato/domain/core";
import { PageHeader } from "../components/PageHeader";
import { deadlineDateTime } from "../lib/deadlineDisplay";
import { usePlannerClock } from "../lib/usePlannerClock";
import { useOrganatoActions, useOrganatoData } from "../state/OrganatoProvider";
import { AgendaView } from "./calendar/AgendaView";
import {
  CalendarLegend,
  CalendarToolbar,
  GoogleCalendarStatus,
} from "./calendar/CalendarControls";
import { MonthView } from "./calendar/MonthView";
import {
  CalendarQuickCreate,
  CalendarRescheduleDialog,
} from "./calendar/QuickCreate";
import { WeekView } from "./calendar/WeekView";
import {
  buildCalendarEntries,
  defaultCalendarFilters,
  entriesByDate,
  filtersActiveCount,
  localDateTimeToIso,
  monthDates,
  moveAnchor,
  rangeTitle,
  rescheduleEntry,
  todayKey,
  weekDates,
  type CalendarEntry,
  type CalendarView,
} from "./calendar/model";
import { useCalendarPreferences } from "./calendar/useCalendarPreferences";
import "./calendar/calendar.css";
import "./calendar/month.css";
import "./calendar/week.css";
import "./calendar/agenda.css";

interface QuickCreateState {
  dateKey: string;
  minutes: number | null;
}

const dateKeyPattern = /^\d{4}-\d{2}-\d{2}$/;

function requestedCalendarDate(searchParams: URLSearchParams): string | null {
  const value = searchParams.get("date");
  if (!value || !dateKeyPattern.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    return null;
  }
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
    ? value
    : null;
}

export default function CalendarPage() {
  const { items, subjects, subjectsById, settings, integrations } =
    useOrganatoData();
  const { dispatch } = useOrganatoActions();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedDateKey = requestedCalendarDate(searchParams);
  const [preferences, setPreferences] = useCalendarPreferences(
    settings.calendarDefaultView,
    settings.timezone,
    requestedDateKey,
  );
  const [todayJump, setTodayJump] = useState(0);
  const [searchReset, resetDaySearch] = useState(0);
  const [quickCreate, setQuickCreate] = useState<QuickCreateState | null>(null);
  const [recentTodoId, setRecentTodoId] = useState<string | null>(null);
  const surface = useRef<HTMLElement>(null);
  const revealedTodo = useRef<string | null>(null);
  const [pendingMove, setPendingMove] = useState<{
    entry: CalendarEntry;
    patch: ReturnType<typeof rescheduleEntry>;
  } | null>(null);
  const now = usePlannerClock();
  const todayDateKey = todayKey(settings.timezone, now);
  const entries = useMemo(
    () =>
      buildCalendarEntries(
        items,
        subjectsById,
        settings,
        preferences.filters,
        now,
      ),
    [items, now, preferences.filters, settings, subjectsById],
  );
  const recentTodo = items.find(
    (item) => item.id === recentTodoId && !item.archivedAt,
  );
  const recentTodoDeadline = recentTodo
    ? itemDeadline(recentTodo, settings.timezone)
    : null;
  const newTodoHidden =
    recentTodoDeadline &&
    localDateKey(recentTodoDeadline, settings.timezone) ===
      preferences.selectedDateKey &&
    !entries.some((entry) => entry.item.id === recentTodoId);
  const groupedEntries = useMemo(() => entriesByDate(entries), [entries]);
  const visibleSubjects = useMemo(() => {
    const entrySubjectIds = new Set(
      entries
        .map((entry) => entry.item.subjectId)
        .filter((id): id is string => Boolean(id)),
    );
    const present = subjects.filter(
      (subject) => subject.active && entrySubjectIds.has(subject.id),
    );
    return present.length
      ? present
      : subjects.filter((subject) => subject.active).slice(0, 6);
  }, [entries, subjects]);
  const calendarIntegration = integrations.find(
    (integration) => integration.provider === "google_calendar",
  );
  const monthViewDates = useMemo(
    () => monthDates(preferences.anchorKey, settings.firstDayOfWeek),
    [preferences.anchorKey, settings.firstDayOfWeek],
  );
  const weekViewDates = useMemo(
    () => weekDates(preferences.anchorKey, settings.firstDayOfWeek),
    [preferences.anchorKey, settings.firstDayOfWeek],
  );
  const filterCount = filtersActiveCount(preferences.filters);

  useEffect(() => {
    if (
      quickCreate ||
      !recentTodoId ||
      newTodoHidden ||
      recentTodoId === revealedTodo.current
    )
      return;
    const rows = surface.current?.querySelectorAll<HTMLButtonElement>(
      ".oc-event--agenda[data-calendar-entry]",
    );
    const row =
      rows &&
      Array.from(rows).find(
        (event) => event.dataset.calendarEntry === recentTodoId,
      );
    if (!row) return;
    revealedTodo.current = recentTodoId;
    row.focus({ preventScroll: true });
    row.scrollIntoView?.({ block: "center" });
  }, [quickCreate, recentTodoId, newTodoHidden, preferences.selectedDateKey]);

  useEffect(() => {
    if (!requestedDateKey) return;
    setPreferences((current) =>
      current.anchorKey === requestedDateKey &&
      current.selectedDateKey === requestedDateKey
        ? current
        : {
            ...current,
            anchorKey: requestedDateKey,
            selectedDateKey: requestedDateKey,
          },
    );
  }, [requestedDateKey, setPreferences]);

  const changeView = useCallback(
    (view: CalendarView) => {
      setPreferences((current) => ({
        ...current,
        view,
        anchorKey: current.selectedDateKey,
      }));
    },
    [setPreferences],
  );
  const selectDate = useCallback(
    (selectedDateKey: string) => {
      setPreferences((current) => ({
        ...current,
        anchorKey: selectedDateKey,
        selectedDateKey,
      }));
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.set("date", selectedDateKey);
          return next;
        },
        { replace: true },
      );
    },
    [setPreferences, setSearchParams],
  );
  const openCreate = useCallback((dateKey: string, minutes: number | null) => {
    setQuickCreate({ dateKey, minutes });
  }, []);
  const openEntry = useCallback(
    (entry: CalendarEntry) => {
      dispatch({ type: "select", id: entry.item.id });
    },
    [dispatch],
  );
  const moveEntry = useCallback(
    (entry: CalendarEntry, dateKey: string, minutes = entry.startMinutes) => {
      const patch = rescheduleEntry(entry, dateKey, settings.timezone, minutes);
      if (entry.item.sourceType === "canvas") {
        setPendingMove({ entry, patch });
      } else {
        dispatch({ type: "patchItem", id: entry.item.id, patch });
      }
    },
    [dispatch, settings.timezone],
  );
  const clearFilters = useCallback(() => {
    setPreferences((current) => ({
      ...current,
      filters: defaultCalendarFilters,
    }));
  }, [setPreferences]);
  const movePeriod = (amount: number) => {
    const dateKey = moveAnchor(preferences.anchorKey, preferences.view, amount);
    selectDate(dateKey);
  };
  const returnToToday = () => {
    selectDate(todayDateKey);
    setTodayJump((request) => request + 1);
    resetDaySearch((version) => version + 1);
  };

  return (
    <div className="page calendar-page oc-calendar-page">
      <PageHeader
        title="Calendar"
        actions={
          <button
            type="button"
            className="new-button"
            aria-label="Create a to-do for selected date"
            onClick={() => openCreate(preferences.selectedDateKey, null)}
          >
            <Plus size={16} aria-hidden="true" />
            <span className="oc-calendar-create-label">Add to-do</span>
          </button>
        }
      />
      <CalendarToolbar
        preferences={preferences}
        setPreferences={setPreferences}
        subjects={subjects.filter((subject) => subject.active)}
        periodLabel={rangeTitle(
          preferences.anchorKey,
          preferences.view,
          settings.firstDayOfWeek,
        )}
        onViewChange={changeView}
        onPrevious={() => movePeriod(-1)}
        onToday={returnToToday}
        onNext={() => movePeriod(1)}
      />
      {filterCount > 0 && newTodoHidden ? (
        <p className="oc-filter-message" role="status">
          Your new to-do is hidden by the current filters.
          <button className="text-button" type="button" onClick={clearFilters}>
            Show all calendar items
          </button>
        </p>
      ) : null}
      <section
        className="oc-calendar-surface"
        ref={surface}
        aria-label="Calendar surface"
      >
        {preferences.view === "month" ? (
          <MonthView
            anchorKey={preferences.anchorKey}
            dates={monthViewDates}
            entries={groupedEntries}
            selectedDateKey={preferences.selectedDateKey}
            todayDateKey={todayDateKey}
            weekStartsOn={settings.firstDayOfWeek}
            dragEnabled={settings.dragCalendarReschedule}
            filtersActive={filterCount > 0}
            searchReset={searchReset}
            onSelectDate={selectDate}
            onCreate={(dateKey) => openCreate(dateKey, null)}
            onOpenEntry={openEntry}
            onMoveEntry={(entry, dateKey) =>
              moveEntry(entry, dateKey, entry.startMinutes)
            }
            onClearFilters={clearFilters}
          />
        ) : null}
        {preferences.view === "week" ? (
          <WeekView
            dates={weekViewDates}
            entries={groupedEntries}
            selectedDateKey={preferences.selectedDateKey}
            todayDateKey={todayDateKey}
            timezone={settings.timezone}
            now={now}
            timeFormat={settings.timeFormat}
            dragEnabled={settings.dragCalendarReschedule}
            filtersActive={filterCount > 0}
            todayJump={todayJump}
            searchReset={searchReset}
            onSelectDate={selectDate}
            onCreate={openCreate}
            onOpenEntry={openEntry}
            onMoveEntry={moveEntry}
            onClearFilters={clearFilters}
          />
        ) : null}
        {preferences.view === "agenda" ? (
          <AgendaView
            anchorKey={preferences.anchorKey}
            entries={entries}
            selectedDateKey={preferences.selectedDateKey}
            todayDateKey={todayDateKey}
            todayJump={todayJump}
            searchReset={searchReset}
            filtersActive={filterCount > 0}
            onSelectDate={selectDate}
            onReturnToToday={returnToToday}
            onCreate={(dateKey) => openCreate(dateKey, null)}
            onOpenEntry={openEntry}
            onClearFilters={clearFilters}
          />
        ) : null}
      </section>
      {preferences.view === "month" ? (
        <CalendarLegend subjects={visibleSubjects} />
      ) : null}
      <GoogleCalendarStatus integration={calendarIntegration} />
      {pendingMove ? (
        <CalendarRescheduleDialog
          title={pendingMove.entry.item.displayName}
          currentDeadline={deadlineDateTime(
            itemDeadline(pendingMove.entry.item, settings.timezone),
            settings,
            pendingMove.entry.item.dueHasExplicitTime,
          )}
          nextDeadline={deadlineDateTime(
            itemDeadline(
              { ...pendingMove.entry.item, ...pendingMove.patch },
              settings.timezone,
            ),
            settings,
            pendingMove.patch.dueHasExplicitTime,
          )}
          onCancel={() => setPendingMove(null)}
          onConfirm={() => {
            dispatch({
              type: "patchItem",
              id: pendingMove.entry.item.id,
              patch: pendingMove.patch,
            });
            setPendingMove(null);
          }}
        />
      ) : null}
      {quickCreate ? (
        <CalendarQuickCreate
          dateKey={quickCreate.dateKey}
          initialMinutes={quickCreate.minutes}
          timezone={settings.timezone}
          timeFormat={settings.timeFormat}
          firstDayOfWeek={settings.firstDayOfWeek}
          onCancel={() => setQuickCreate(null)}
          onSave={({ name, dateKey, time }) => {
            const dueAt = time
              ? localDateTimeToIso(dateKey, time, settings.timezone)
              : null;
            const onCreated = (id: string) => {
              setRecentTodoId(id);
              resetDaySearch((version) => version + 1);
            };
            dispatch(
              time
                ? {
                    type: "addTodo",
                    onCreated,
                    name,
                    dueAt,
                    dueDateLocal: null,
                    dueHasExplicitTime: true,
                  }
                : {
                    type: "addTodo",
                    onCreated,
                    name,
                    dueAt: null,
                    dueDateLocal: dateKey,
                    dueHasExplicitTime: false,
                  },
            );
            setQuickCreate(null);
            selectDate(dateKey);
          }}
        />
      ) : null}
    </div>
  );
}
