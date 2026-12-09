import type {
  IntegrationHealth,
  OrganatoItem,
  SavedView,
  Subject,
  WorkspaceSettings,
} from "@organato/domain";

const createdAt = "2026-07-20T08:12:00.000Z";
const item = (
  id: string,
  displayName: string,
  dueAt: string | null,
  subjectId: string | null,
  classification: OrganatoItem["classification"],
  overrides: Partial<OrganatoItem> = {},
): OrganatoItem => ({
  id,
  version: 1,
  kind: classification === "unclassified" ? "work" : "work",
  classification,
  sourceType: "canvas",
  canvasAssignmentId: `canvas-${id}`,
  canvasCourseId: subjectId,
  canvasHtmlUrl: `https://canvas.example.edu/assignments/${id}`,
  sourceName: displayName,
  sourceDueAt: dueAt,
  sourceUpdatedAt: createdAt,
  sourcePayloadHash: `hash-${id}`,
  displayName,
  dueAt,
  dueDateLocal: null,
  dueHasExplicitTime: true,
  subjectId,
  priority: null,
  workingStatus: "not_started",
  completedAt: null,
  submittedAt: null,
  notesMarkdown: "",
  recurrenceRule: null,
  recurrenceSeriesId: null,
  calendarEnabled: true,
  remindersEnabled: true,
  calendarSyncState: "synced",
  calendarNote: "",
  pinned: false,
  sortRank: 0,
  estimatedMinutes: null,
  archivedAt: null,
  archiveReason: null,
  sourceMissingSince: null,
  missingSyncCount: 0,
  createdAt,
  updatedAt: createdAt,
  overrides: [],
  attachments: [],
  history: [
    {
      id: `history-${id}`,
      actorType: "canvas",
      actorIdentity: "Canvas",
      action: "created",
      summary: "Imported from Canvas",
      createdAt,
    },
  ],
  subtasks: [],
  links: { blockedBy: [], blocking: [] },
  ...overrides,
});

export const seedSubjects: Subject[] = [
  {
    id: "english",
    canvasCourseId: "english",
    sourceName: "English 10",
    displayName: "English",
    shortName: "ENG",
    colour: "#c084fc",
    active: true,
  },
  {
    id: "maths",
    canvasCourseId: "maths",
    sourceName: "Mathematics",
    displayName: "Maths",
    shortName: "MAT",
    colour: "#3b9df8",
    active: true,
  },
  {
    id: "biology",
    canvasCourseId: "biology",
    sourceName: "Biology",
    displayName: "Biology",
    shortName: "BIO",
    colour: "#7bd66a",
    active: true,
  },
  {
    id: "drama",
    canvasCourseId: "drama",
    sourceName: "Drama",
    displayName: "Drama",
    shortName: "DRA",
    colour: "#f59e0b",
    active: true,
  },
  {
    id: "history",
    canvasCourseId: "history",
    sourceName: "Modern History",
    displayName: "History",
    shortName: "HIS",
    colour: "#a78bfa",
    active: true,
  },
  {
    id: "japanese",
    canvasCourseId: "japanese",
    sourceName: "Japanese",
    displayName: "Japanese",
    shortName: "JPN",
    colour: "#55d6d6",
    active: true,
  },
  {
    id: "design",
    canvasCourseId: "design",
    sourceName: "Design",
    displayName: "Design",
    shortName: "DES",
    colour: "#eab308",
    active: true,
  },
];

export const seedItems: OrganatoItem[] = [
  item(
    "essay",
    "Comparative essay draft",
    "2026-07-27T06:00:00.000Z",
    "english",
    "unclassified",
    {
      priority: "high",
      notesMarkdown:
        "Write a comparative essay (1200–1500 words) on how Shakespeare and Ibsen present power and corruption.",
      attachments: [
        {
          id: "draft",
          label: "Draft document",
          url: "https://docs.example.com/draft",
          linkType: "working_document",
          createdAt,
        },
      ],
      overrides: [
        {
          fieldName: "due",
          value: "2026-07-27T06:00:00.000Z",
          sourceValueAtOverride: "2026-07-27T06:00:00.000Z",
          origin: "organato",
          updatedAt: createdAt,
        },
      ],
      sourceDueAt: "2026-07-28T06:00:00.000Z",
      workingStatus: "in_progress",
    },
  ),
  item(
    "quadratic",
    "Quadratic modelling task",
    "2026-07-28T06:00:00.000Z",
    "maths",
    "unclassified",
  ),
  item(
    "cell",
    "Cell division practical",
    "2026-07-29T13:59:00.000Z",
    "biology",
    "unclassified",
  ),
  item(
    "scene",
    "Scene rehearsal",
    "2026-07-30T05:30:00.000Z",
    "drama",
    "assignment",
    { workingStatus: "submitted" },
  ),
  item(
    "history",
    "Modern history source analysis",
    "2026-07-31T13:59:00.000Z",
    "history",
    "assignment",
  ),
  item(
    "japanese",
    "Japanese oral recording",
    "2026-08-03T06:00:00.000Z",
    "japanese",
    "assignment",
  ),
  item(
    "folio",
    "Design folio submission",
    "2026-08-05T13:59:00.000Z",
    "design",
    "assignment",
    { workingStatus: "completed", completedAt: "2026-07-25T01:20:00.000Z" },
  ),
  item(
    "poetry",
    "Poetry analysis checkpoint",
    "2026-08-09T13:59:00.000Z",
    "english",
    "checkpoint",
  ),
  item(
    "algebra",
    "Algebra checkpoint",
    "2026-07-24T23:00:00.000Z",
    "maths",
    "checkpoint",
    { priority: "urgent" },
  ),
  item("group-lab", "Group lab report", null, "biology", "assignment"),
  item(
    "performance",
    "Performance checkpoint",
    "2026-08-03T06:00:00.000Z",
    "drama",
    "checkpoint",
  ),
  item(
    "mitosis",
    "Mitosis diagrams checkpoint",
    "2026-08-02T13:59:00.000Z",
    "biology",
    "checkpoint",
    { classification: "both" },
  ),
  item(
    "source-notes",
    "Finish source notes",
    "2026-07-25T10:00:00.000Z",
    "english",
    "assignment",
    {
      kind: "todo",
      classification: "unclassified",
      sourceType: "manual",
      canvasAssignmentId: null,
      canvasCourseId: null,
      canvasHtmlUrl: null,
    },
  ),
  item(
    "revise-equations",
    "Revise equations",
    "2026-07-25T11:00:00.000Z",
    "maths",
    "assignment",
    {
      kind: "todo",
      classification: "unclassified",
      sourceType: "manual",
      canvasAssignmentId: null,
      canvasCourseId: null,
      canvasHtmlUrl: null,
    },
  ),
  item("email-drama", "Email drama group", null, "drama", "assignment", {
    kind: "todo",
    classification: "unclassified",
    sourceType: "manual",
    canvasAssignmentId: null,
    canvasCourseId: null,
    canvasHtmlUrl: null,
    pinned: true,
  }),
  item(
    "archived-reading",
    "Term one reading log",
    "2026-03-11T13:59:00.000Z",
    "english",
    "assignment",
    { archivedAt: "2026-04-01T00:00:00.000Z", archiveReason: "Completed term" },
  ),
];

export const seedSettings: WorkspaceSettings = {
  timezone: "Australia/Sydney",
  dateFormat: "D MMM YYYY",
  timeFormat: "12h",
  firstDayOfWeek: 1,
  theme: "obsidian",
  density: "compact",
  sidebar: "expanded",
  fontScale: 1,
  reduceMotion: false,
  highContrast: false,
  underlineExternalLinks: false,
  calendarDefaultView: "month",
  upcomingAssignmentCount: 6,
  upcomingCheckpointCount: 6,
  completedVisibility: "end_of_day",
  dailyDigestEnabled: true,
  digestHour: 6,
  eveningPreviewEnabled: false,
  eveningHour: 20,
  weeklyReviewEnabled: true,
  guardianEmail: "",
  guardianWeeklyEnabled: false,
  smsGatewayAddress: "",
  examEscalationEnabled: false,
  subjectDefaults: {},
  checklistTemplates: {
    assignment: ["Understand the task", "Draft", "Proofread", "Submit"],
    checkpoint: ["Review notes", "Practice", "Confirm"],
    todo: ["Do it"],
  },
  reminderWindowDays: 7,
  immediateImportAlert: true,
  naturalTodoParsing: true,
  autoExpandClassification: true,
  showMiniCalendar: true,
  showQuickTodo: true,
  includeBothInPanels: true,
  showWorkloadStrip: true,
  stickyNameColumn: true,
  inlineEditing: true,
  showSourceIcons: true,
  showSubmittedActive: false,
  confirmBulkArchive: true,
  todoCalendarDefault: true,
  todoRemindersDefault: true,
  recurrenceOnCompletion: true,
  showAttachmentIndicator: true,
  searchNotes: true,
  fuzzySearch: true,
  recentSearches: true,
  showKeyboardHints: true,
  multiKeyNavigation: true,
  alwaysShowIconText: false,
  screenReaderAnnouncements: true,
  dragCalendarReschedule: true,
  onboardingCompleted: false,
};

export const seedViews: SavedView[] = [
  {
    id: "due-soon",
    page: "assignments",
    name: "Due soon",
    filters: { due: "this_week" },
    sort: [{ field: "due", direction: "asc" }],
    columns: ["name", "due", "days", "subject", "priority", "status"],
    columnWidths: {},
    isDefault: true,
  },
  {
    id: "overdue",
    page: "assignments",
    name: "Overdue",
    filters: { statuses: ["overdue"] },
    sort: [{ field: "due", direction: "asc" }],
    columns: ["name", "due", "days", "subject", "priority", "status"],
    columnWidths: {},
    isDefault: false,
  },
];

export const seedIntegrations: IntegrationHealth[] = [
  {
    provider: "canvas",
    state: "healthy",
    label: "Canvas / Reshet",
    lastAttemptAt: "2026-07-25T00:41:00.000Z",
    lastSuccessAt: "2026-07-25T00:41:00.000Z",
    lastError: null,
  },
  {
    provider: "google_calendar",
    state: "healthy",
    label: "Google Calendar",
    lastAttemptAt: "2026-07-25T00:42:00.000Z",
    lastSuccessAt: "2026-07-25T00:42:00.000Z",
    lastError: null,
  },
  {
    provider: "gmail",
    state: "healthy",
    label: "Email reminders",
    lastAttemptAt: "2026-07-25T20:00:00.000Z",
    lastSuccessAt: "2026-07-25T20:00:00.000Z",
    lastError: null,
  },
];

/** The Sydney day the seed workload was written around. */
const seedAnchorDay = Date.UTC(2026, 6, 25);
const isoTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const dayMs = 86_400_000;

/** Minutes the workspace timezone is ahead of UTC at `instant`. */
function zoneOffsetMinutes(instant: number, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    })
      .formatToParts(instant)
      .map((part) => [part.type, Number(part.value)]),
  );
  const wallClock = Date.UTC(
    parts.year!,
    parts.month! - 1,
    parts.day!,
    parts.hour!,
    parts.minute!,
  );
  return Math.round(
    (wallClock - Math.floor(instant / 60_000) * 60_000) / 60_000,
  );
}

function shiftValue(value: unknown, days: number, timeZone: string): unknown {
  if (typeof value === "string" && isoTimestamp.test(value)) {
    const original = Date.parse(value);
    const moved = original + days * dayMs;
    // Keep the same wall-clock time across daylight-saving changes.
    const drift =
      (zoneOffsetMinutes(original, timeZone) -
        zoneOffsetMinutes(moved, timeZone)) *
      60_000;
    return new Date(moved + drift).toISOString();
  }
  if (Array.isArray(value))
    return value.map((entry) => shiftValue(entry, days, timeZone));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [
        key,
        shiftValue(entry, days, timeZone),
      ]),
    );
  }
  return value;
}

/**
 * Moves every seed timestamp forward by whole days so the demo workload sits
 * around `now` instead of the week it was authored in. Wall-clock times in
 * the workspace timezone are kept.
 */
export function seedRelativeTo<T>(
  value: T,
  now: Date = new Date(),
  timeZone: string = seedSettings.timezone,
): T {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((today - seedAnchorDay) / dayMs);
  return days === 0 ? value : (shiftValue(value, days, timeZone) as T);
}
