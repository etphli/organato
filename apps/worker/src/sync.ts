import {
  digestDeliveryKey,
  groupDigestItems,
  isDigestHour,
  itemDeadline,
  localDateKey,
  type OrganatoItem,
} from "@organato/domain";
import {
  renderDigest,
  renderWeeklyReview,
  type RenderedDigest,
} from "@organato/email";
import {
  CanvasConnectionError,
  CanvasRestProvider,
  GmailSendProvider,
  GoogleApiError,
  projectCalendarEvent,
  type CalendarEventRecord,
  type CanvasAssignment,
  type CanvasSyncResult,
} from "@organato/integrations";
import {
  canvasConnectionErrorCategory,
  parseCanvasConnectionMetadata,
} from "./canvas-connection";
import { canvasNotificationLinks } from "./canvas-notification-files";
import { getItem, getSettings, listItems, listSubjects, patchItem } from "./db";
import {
  GoogleConnectionError,
  loadGoogleConnection,
} from "./google-connection";
import { decryptSecret, sha256 } from "./security";
import type { Env } from "./types";

function jsonBatches(rows: readonly unknown[]): string[] {
  const batches: string[] = [];
  let parts: string[] = [];
  let bytes = 2;
  const encoder = new TextEncoder();
  for (const row of rows) {
    const part = JSON.stringify(row);
    const size = encoder.encode(part).length + 1;
    if (bytes + size > 1_000_000 && parts.length) {
      batches.push(`[${parts.join(",")}]`);
      parts = [];
      bytes = 2;
    }
    parts.push(part);
    bytes += size;
  }
  if (parts.length) batches.push(`[${parts.join(",")}]`);
  return batches;
}

function subjectColour(index: number): string {
  return ["#c084fc", "#3b9df8", "#7bd66a", "#f59e0b", "#a78bfa", "#55d6d6"][
    index % 6
  ]!;
}

export function isCanvasImportCandidate(
  assignment: CanvasAssignment,
  {
    upcomingOnly = false,
    now = new Date(),
  }: { upcomingOnly?: boolean; now?: Date } = {},
): boolean {
  if (!assignment.published) return false;
  if (!assignment.dueAt) return !upcomingOnly;
  const dueAt = Date.parse(assignment.dueAt);
  return Number.isFinite(dueAt) && (!upcomingOnly || dueAt >= now.getTime());
}

export function shouldAdvanceCanvasMissing(
  item: {
    canvasCourseId: string | null;
    sourceDueAt: string | null;
  },
  successfulCourseIds: ReadonlySet<string>,
  now = new Date(),
): boolean {
  if (!item.canvasCourseId || !successfulCourseIds.has(item.canvasCourseId)) {
    return false;
  }
  if (!item.sourceDueAt) return true;
  const sourceDue = Date.parse(item.sourceDueAt);
  return Number.isFinite(sourceDue) && sourceDue >= now.getTime();
}

function canvasPayload(assignment: CanvasAssignment): string {
  return JSON.stringify([
    assignment.name,
    assignment.dueAt,
    assignment.htmlUrl,
    assignment.updatedAt,
    assignment.published,
    assignment.submitted,
  ]);
}

export interface CanvasSyncOutcome {
  runId: string;
  createdIds: string[];
  result: "success" | "partial" | "skipped";
  courses: number;
  fetched: number;
  created: number;
  updated: number;
  archived: number;
  skipped: number;
}

async function acquireCanvasRun(
  env: Env,
  workspaceId: string,
  trigger: "scheduled" | "manual",
  now: Date,
  deliveryId?: string,
): Promise<{
  acquired: boolean;
  runId: string;
  finalKey: string;
}> {
  const runId = crypto.randomUUID();
  const finalKey = deliveryId
    ? `${workspaceId}:connector:${deliveryId}`
    : trigger === "scheduled"
      ? `${workspaceId}:canvas:${now.toISOString().slice(0, 13)}`
      : `${workspaceId}:manual:${runId}`;
  const activeKey = `${workspaceId}:canvas:active`;
  if (trigger === "scheduled" || deliveryId) {
    const existing = await env.DB.prepare(
      "SELECT id, result FROM sync_run WHERE scheduled_key = ?",
    )
      .bind(finalKey)
      .first<{ id: string; result: string }>();
    if (existing && existing.result !== "failed") {
      return { acquired: false, runId: existing?.id ?? runId, finalKey };
    }
    const released = existing
      ? await env.DB.prepare(
          `UPDATE sync_run SET scheduled_key = 'retry:' || id
       WHERE id = ? AND workspace_id = ? AND provider = 'canvas'
         AND scheduled_key = ? AND result = 'failed'`,
        )
          .bind(existing.id, workspaceId, finalKey)
          .run()
      : null;
    if (existing && released && !released.meta.changes) {
      return { acquired: false, runId: existing.id, finalKey };
    }
  }
  const staleBefore = new Date(now.getTime() - 10 * 60_000).toISOString();
  await env.DB.prepare(
    `UPDATE sync_run
     SET scheduled_key = 'abandoned:' || id, finished_at = ?,
         result = 'failed', error_category = 'stale_sync_lock'
     WHERE workspace_id = ? AND provider = 'canvas' AND scheduled_key = ?
       AND started_at < ?`,
  )
    .bind(now.toISOString(), workspaceId, activeKey, staleBefore)
    .run();
  const lock = await env.DB.prepare(
    `INSERT OR IGNORE INTO sync_run
      (id, workspace_id, provider, trigger_type, scheduled_key, started_at, result)
     VALUES (?, ?, 'canvas', ?, ?, ?, 'running')`,
  )
    .bind(runId, workspaceId, trigger, activeKey, now.toISOString())
    .run();
  if (lock.meta.changes) return { acquired: true, runId, finalKey };
  const active = await env.DB.prepare(
    `SELECT id FROM sync_run
     WHERE workspace_id = ? AND provider = 'canvas' AND scheduled_key = ?`,
  )
    .bind(workspaceId, activeKey)
    .first<{ id: string }>();
  return {
    acquired: false,
    runId: active?.id ?? runId,
    finalKey,
  };
}

export async function runCanvasSync(
  env: Env,
  workspaceId: string,
  trigger: "scheduled" | "manual",
  browserSource?: { result: CanvasSyncResult; deliveryId: string },
): Promise<CanvasSyncOutcome> {
  const connection = await env.DB.prepare(
    `SELECT encrypted_credential, metadata_json, account_label
     FROM integration_connection
     WHERE workspace_id = ? AND provider = 'canvas' AND status <> 'disconnected'`,
  )
    .bind(workspaceId)
    .first<{
      encrypted_credential: string | null;
      metadata_json: string;
      account_label: string;
    }>();
  if (!connection) throw new Error("Canvas is not connected.");
  const metadata = parseCanvasConnectionMetadata(
    connection.metadata_json,
    connection.account_label,
  );
  if (!metadata) throw new Error("Canvas connection metadata is invalid.");
  if (metadata.transport === "browser" && !browserSource) {
    throw new Error("Use the Canvas connector to synchronize this account.");
  }
  if (browserSource && metadata.transport !== "browser") {
    throw new Error("The Canvas browser connection has changed.");
  }
  if (!browserSource && !connection.encrypted_credential)
    throw new Error("Canvas credential is missing.");
  const credential = browserSource
    ? ""
    : await decryptSecret(
        connection.encrypted_credential ?? "",
        env.DATA_ENCRYPTION_KEY,
        metadata.credentialAad,
      );
  const started = new Date();
  const lock = await acquireCanvasRun(
    env,
    workspaceId,
    trigger,
    started,
    browserSource?.deliveryId,
  );
  const { runId, finalKey } = lock;
  if (!lock.acquired) {
    return {
      runId,
      createdIds: [],
      result: "skipped",
      courses: 0,
      fetched: 0,
      created: 0,
      updated: 0,
      archived: 0,
      skipped: 0,
    };
  }
  try {
    const provider = new CanvasRestProvider(metadata.baseUrl, credential);
    const result =
      browserSource?.result ??
      (await provider.fetchUpcomingAssignments(AbortSignal.timeout(45_000)));
    const now = new Date().toISOString();
    const createdIds: string[] = [];
    let updated = 0;
    let archived = 0;
    let skipped = result.skippedMalformedItems;
    const seenAssignmentIds = new Set(
      result.assignments
        .filter((assignment) => assignment.published)
        .map((assignment) => assignment.id),
    );
    const baseHash = `${workspaceId}:${await sha256(provider.baseUrl.origin)}`;

    const existingRows = await env.DB.prepare(
      `SELECT id, canvas_assignment_id, canvas_course_id, source_payload_hash,
              archived_at, manual_archive, missing_sync_count, canvas_missing_run_id,
              source_name, source_due_at, source_updated_at, working_status
       FROM item WHERE workspace_id = ? AND canvas_base_url_hash = ?`,
    )
      .bind(workspaceId, baseHash)
      .all<{
        id: string;
        canvas_assignment_id: string;
        canvas_course_id: string | null;
        source_payload_hash: string | null;
        archived_at: string | null;
        manual_archive: number;
        missing_sync_count: number;
        canvas_missing_run_id: string | null;
        source_name: string | null;
        source_due_at: string | null;
        source_updated_at: string | null;
        working_status: string;
      }>();
    const existingById = new Map(
      existingRows.results.map((item) => [item.canvas_assignment_id, item]),
    );
    const tombstoneRows = await env.DB.prepare(
      `SELECT canvas_assignment_id FROM canvas_item_tombstone
       WHERE workspace_id = ? AND canvas_base_url_hash = ?`,
    )
      .bind(workspaceId, baseHash)
      .all<{ canvas_assignment_id: string }>();
    const deletedAssignmentIds = new Set(
      tombstoneRows.results.map((row) => row.canvas_assignment_id),
    );
    const courses = result.courses.map((course, index) => ({
      id: `${workspaceId}:canvas-course-${course.id}`,
      courseId: `${workspaceId}:${course.id}`,
      name: course.name,
      colour: subjectColour(index),
    }));
    const inserts = [];
    const updates = [];
    const resets: string[] = [];
    const histories = [];
    for (const assignment of result.assignments) {
      const existing = existingById.get(assignment.id);
      const payloadHash = await sha256(canvasPayload(assignment));
      const source = {
        name: assignment.name,
        due: assignment.dueAt,
        updated: assignment.updatedAt,
        hash: payloadHash,
        url: assignment.htmlUrl,
      };
      if (!existing) {
        if (deletedAssignmentIds.has(assignment.id)) {
          skipped += 1;
          continue;
        }
        if (
          !isCanvasImportCandidate(assignment, {
            upcomingOnly: env.CANVAS_IMPORT_UPCOMING_ONLY === "true",
          })
        ) {
          skipped += 1;
          continue;
        }
        const id = crypto.randomUUID();
        inserts.push({
          id,
          assignmentId: assignment.id,
          courseId: `${workspaceId}:${assignment.courseId}`,
          submitted: assignment.submitted ? 1 : 0,
          workingStatus: assignment.submitted ? "submitted" : "not_started",
          submittedAt: assignment.submitted ? now : null,
          ...source,
        });
        createdIds.push(id);
        histories.push({
          id: crypto.randomUUID(),
          itemId: id,
          action: "canvas_imported",
          summary: "Imported from Canvas",
          before: null,
          after: JSON.stringify({
            sourceName: assignment.name,
            sourceDueAt: assignment.dueAt,
            canvasCourseId: assignment.courseId,
          }),
        });
      } else {
        if (!assignment.published) {
          skipped += 1;
          continue;
        }
        const restore =
          Boolean(existing.archived_at) && !existing.manual_archive;
        if (existing.source_payload_hash === payloadHash && !restore) {
          if (existing.missing_sync_count) resets.push(existing.id);
          continue;
        }
        updates.push({
          id: existing.id,
          ...source,
          submitted: assignment.submitted ? 1 : 0,
          restore: restore ? 1 : 0,
        });
        histories.push({
          id: crypto.randomUUID(),
          itemId: existing.id,
          action: restore ? "canvas_restored" : "canvas_source_updated",
          summary: restore
            ? "Restored after returning to Canvas"
            : "Canvas source fields changed",
          before: JSON.stringify({
            sourceName: existing.source_name,
            sourceDueAt: existing.source_due_at,
            sourceUpdatedAt: existing.source_updated_at,
          }),
          after: JSON.stringify({
            sourceName: assignment.name,
            sourceDueAt: assignment.dueAt,
            sourceUpdatedAt: assignment.updatedAt,
          }),
        });
        updated += 1;
      }
    }
    const successfulCourseIds = new Set(result.successfulCourseIds);
    const missingRunId = browserSource?.deliveryId ?? runId;
    const omissions = [];
    for (const item of existingRows.results) {
      if (
        item.archived_at ||
        item.canvas_missing_run_id === missingRunId ||
        seenAssignmentIds.has(item.canvas_assignment_id)
      )
        continue;
      // Submitted/completed work disappears from the incomplete feed by
      // design. Never auto-archive it on omission; it is observed via the
      // complete_items feed instead.
      if (
        item.working_status === "submitted" ||
        item.working_status === "completed"
      ) {
        skipped += 1;
        continue;
      }
      if (
        !shouldAdvanceCanvasMissing(
          {
            canvasCourseId: item.canvas_course_id?.startsWith(`${workspaceId}:`)
              ? item.canvas_course_id.slice(workspaceId.length + 1)
              : item.canvas_course_id,
            sourceDueAt: item.source_due_at,
          },
          successfulCourseIds,
          started,
        )
      ) {
        skipped += 1;
        continue;
      }
      const count = item.missing_sync_count + 1;
      omissions.push({ id: item.id, count, confirmed: count >= 2 ? 1 : 0 });
      if (count >= 2) {
        archived += 1;
        histories.push({
          id: crypto.randomUUID(),
          itemId: item.id,
          action: "canvas_removed",
          summary: "Archived after two confirmed Canvas omissions",
          before: null,
          after: null,
        });
      }
    }
    // The batch commits the whole snapshot atomically. Every write checks the same
    // connection generation, so a disconnect or account switch fences stale fetches.
    const guard = `EXISTS (SELECT 1 FROM integration_connection WHERE workspace_id = ?
      AND provider = 'canvas' AND status <> 'disconnected' AND metadata_json = ?
      AND encrypted_credential IS ?)`;
    const fence = [
      workspaceId,
      connection.metadata_json,
      connection.encrypted_credential,
    ];
    const notificationLinks = await canvasNotificationLinks(
      result.assignments,
      workspaceId,
      baseHash,
      metadata.baseUrl,
    );
    const statements = [
      ...jsonBatches(courses).map((json) =>
        env.DB.prepare(
          `INSERT INTO subject
        (id, workspace_id, canvas_course_id, source_name, display_name, colour, active, created_at, updated_at)
        SELECT value ->> '$.id', ?, value ->> '$.courseId', value ->> '$.name', value ->> '$.name', value ->> '$.colour', 1, ?, ?
        FROM json_each(?) WHERE ${guard}
        ON CONFLICT(canvas_course_id) DO UPDATE SET
          display_name = CASE WHEN subject.display_name = subject.source_name THEN excluded.source_name ELSE subject.display_name END,
          source_name = excluded.source_name, active = 1, updated_at = excluded.updated_at`,
        ).bind(workspaceId, now, now, json, ...fence),
      ),
      ...jsonBatches(inserts).map((json) =>
        env.DB.prepare(
          `INSERT INTO item
        (id, workspace_id, kind, classification, source_type, canvas_base_url_hash,
         canvas_assignment_id, canvas_course_id, canvas_html_url, source_name, source_due_at,
         source_updated_at, source_payload_hash, display_name, due_at, due_has_explicit_time,
         subject_id, working_status, submitted_at, calendar_enabled, reminders_enabled, calendar_sync_state, created_at, updated_at)
        SELECT value ->> '$.id', ?, 'work', 'assignment', 'canvas', ?,
          value ->> '$.assignmentId', value ->> '$.courseId', value ->> '$.url', value ->> '$.name', value ->> '$.due',
          value ->> '$.updated', value ->> '$.hash', value ->> '$.name', value ->> '$.due', (value ->> '$.due') IS NOT NULL,
          (SELECT id FROM subject WHERE workspace_id = ? AND canvas_course_id = value ->> '$.courseId'),
          value ->> '$.workingStatus', value ->> '$.submittedAt', 1, 1, 'pending', ?, ? FROM json_each(?) WHERE ${guard}
          AND NOT EXISTS (
            SELECT 1 FROM canvas_item_tombstone
            WHERE workspace_id = ? AND canvas_base_url_hash = ?
              AND canvas_assignment_id = value ->> '$.assignmentId'
          )`,
        ).bind(
          workspaceId,
          baseHash,
          workspaceId,
          now,
          now,
          json,
          ...fence,
          workspaceId,
          baseHash,
        ),
      ),
      ...jsonBatches(updates).map((json) =>
        env.DB.prepare(
          `UPDATE item SET
        source_name = value ->> '$.name', source_due_at = value ->> '$.due', source_updated_at = value ->> '$.updated',
        source_payload_hash = value ->> '$.hash', canvas_html_url = value ->> '$.url',
        missing_sync_count = 0, source_missing_since = NULL,
        display_name = CASE WHEN NOT EXISTS (SELECT 1 FROM field_override WHERE item_id = item.id AND field_name = 'name') THEN value ->> '$.name' ELSE display_name END,
        due_at = CASE WHEN NOT EXISTS (SELECT 1 FROM field_override WHERE item_id = item.id AND field_name = 'due') THEN value ->> '$.due' ELSE due_at END,
        due_date_local = CASE WHEN NOT EXISTS (SELECT 1 FROM field_override WHERE item_id = item.id AND field_name = 'due') THEN NULL ELSE due_date_local END,
        due_has_explicit_time = CASE WHEN NOT EXISTS (SELECT 1 FROM field_override WHERE item_id = item.id AND field_name = 'due') THEN (value ->> '$.due') IS NOT NULL ELSE due_has_explicit_time END,
        working_status = CASE WHEN value ->> '$.submitted' = 1 AND working_status <> 'completed' THEN 'submitted' ELSE working_status END,
        submitted_at = CASE WHEN value ->> '$.submitted' = 1 THEN COALESCE(submitted_at, ?) ELSE submitted_at END,
        archived_at = CASE WHEN value ->> '$.restore' = 1 THEN NULL ELSE archived_at END,
        archive_reason = CASE WHEN value ->> '$.restore' = 1 THEN NULL ELSE archive_reason END,
        reminders_enabled = CASE WHEN value ->> '$.restore' = 1 AND archive_reason = 'Removed from Canvas' THEN 1 ELSE reminders_enabled END,
        calendar_sync_state = CASE WHEN calendar_enabled = 1 THEN 'pending' ELSE calendar_sync_state END,
        version = version + 1, updated_at = ?
        FROM json_each(?) WHERE item.id = value ->> '$.id' AND workspace_id = ? AND ${guard}`,
        ).bind(now, now, json, workspaceId, ...fence),
      ),
      ...jsonBatches(notificationLinks).map((json) =>
        env.DB.prepare(
          `INSERT INTO attachment_link (id, item_id, workspace_id, label, url, link_type, created_at)
          SELECT value ->> '$.id', item.id, ?, value ->> '$.name', value ->> '$.url', 'brief', ?
          FROM json_each(?) JOIN item ON item.canvas_assignment_id = value ->> '$.assignmentId'
          WHERE item.workspace_id = ? AND item.canvas_base_url_hash = ? AND item.archived_at IS NULL AND ${guard}
          ON CONFLICT(id) DO UPDATE SET label = CASE WHEN attachment_link.url LIKE 'kv://%' THEN attachment_link.label ELSE excluded.label END`,
        ).bind(workspaceId, now, json, workspaceId, baseHash, ...fence),
      ),
      ...jsonBatches(resets).map((json) =>
        env.DB.prepare(
          `UPDATE item SET missing_sync_count = 0, source_missing_since = NULL, updated_at = ?
        WHERE workspace_id = ? AND id IN (SELECT value FROM json_each(?)) AND ${guard}`,
        ).bind(now, workspaceId, json, ...fence),
      ),
      ...jsonBatches(omissions).map((json) =>
        env.DB.prepare(
          `UPDATE item SET missing_sync_count = value ->> '$.count', canvas_missing_run_id = ?,
        source_missing_since = COALESCE(source_missing_since, ?),
        archived_at = CASE WHEN value ->> '$.confirmed' = 1 THEN ? ELSE archived_at END,
        archive_reason = CASE WHEN value ->> '$.confirmed' = 1 THEN 'Removed from Canvas' ELSE archive_reason END,
        reminders_enabled = CASE WHEN value ->> '$.confirmed' = 1 THEN 0 ELSE reminders_enabled END,
        calendar_sync_state = CASE WHEN value ->> '$.confirmed' = 1 THEN 'pending' ELSE calendar_sync_state END,
        version = version + 1, updated_at = ? FROM json_each(?)
        WHERE item.id = value ->> '$.id' AND workspace_id = ? AND ${guard}`,
        ).bind(missingRunId, now, now, now, json, workspaceId, ...fence),
      ),
      ...jsonBatches(histories).map((json) =>
        env.DB.prepare(
          `INSERT INTO item_history
        (id, item_id, actor_type, actor_identity, action, summary, before_json, after_json, created_at)
        SELECT value ->> '$.id', value ->> '$.itemId', 'canvas', 'Canvas', value ->> '$.action',
          value ->> '$.summary', value ->> '$.before', value ->> '$.after', ? FROM json_each(?) WHERE ${guard}`,
        ).bind(now, json, ...fence),
      ),
      env.DB.prepare(
        `UPDATE sync_run SET finished_at = ?, fetched_count = ?, created_count = ?,
        updated_count = ?, archived_count = ?, skipped_count = ?, result = ?, scheduled_key = ?
        WHERE id = ? AND workspace_id = ? AND ${guard}`,
      ).bind(
        now,
        result.assignments.length,
        createdIds.length,
        updated,
        archived,
        skipped,
        result.partialFailures.length ? "partial" : "success",
        finalKey,
        runId,
        workspaceId,
        ...fence,
      ),
      env.DB.prepare(
        `UPDATE integration_connection SET status = ?, last_success_at = ?, last_attempt_at = ?,
        last_error_category = NULL, reconnect_needed = 0, updated_at = ?
        WHERE workspace_id = ? AND provider = 'canvas' AND ${guard}`,
      ).bind(
        result.partialFailures.length ? "partial" : "healthy",
        now,
        now,
        now,
        workspaceId,
        ...fence,
      ),
    ];
    const committed = await env.DB.batch(statements);
    if (!committed.at(-1)?.meta.changes)
      throw new Error("Canvas connection changed during sync. Try again.");
    return {
      runId,
      createdIds,
      result: result.partialFailures.length ? "partial" : "success",
      courses: result.courses.length,
      fetched: result.assignments.length,
      created: createdIds.length,
      updated,
      archived,
      skipped,
    };
  } catch (error) {
    const failedAt = new Date().toISOString();
    const authenticationFailure =
      error instanceof CanvasConnectionError &&
      error.code === "session_rejected";
    const transientFailure =
      error instanceof CanvasConnectionError &&
      (error.code === "request_failed" || error.code === "rate_limited");
    const failureCategory = authenticationFailure
      ? "canvas_session_rejected"
      : transientFailure
        ? "canvas_temporarily_unavailable"
        : error instanceof CanvasConnectionError
          ? `canvas_${canvasConnectionErrorCategory(error)}`
          : "canvas_sync_failed";
    await Promise.all([
      env.DB.prepare(
        `UPDATE sync_run SET finished_at = ?, result = 'failed',
         error_category = ?, scheduled_key = ? WHERE id = ? AND workspace_id = ?`,
      )
        .bind(failedAt, failureCategory, finalKey, runId, workspaceId)
        .run(),
      env.DB.prepare(
        `UPDATE integration_connection SET status = ?,
         last_attempt_at = ?, last_error_category = ?, reconnect_needed = ?,
         updated_at = ? WHERE workspace_id = ? AND provider = 'canvas'
           AND status <> 'disconnected' AND metadata_json = ? AND encrypted_credential IS ?`,
      )
        .bind(
          authenticationFailure
            ? "action_needed"
            : transientFailure
              ? "delayed"
              : "action_needed",
          failedAt,
          failureCategory,
          authenticationFailure ? 1 : 0,
          failedAt,
          workspaceId,
          connection.metadata_json,
          connection.encrypted_credential,
        )
        .run(),
    ]).catch(() => undefined);
    throw error;
  }
}

const calendarNoteMarker = "— Your calendar note —";

export function extractCalendarNote(
  description: string | undefined,
): string | undefined {
  if (typeof description !== "string") return undefined;
  const markerIndex = description.indexOf(calendarNoteMarker);
  if (markerIndex < 0) return undefined;
  return description
    .slice(markerIndex + calendarNoteMarker.length)
    .replaceAll("\r", "")
    .trim()
    .slice(0, 20_000);
}

export function calendarPatchFromEvent(
  item: OrganatoItem,
  event: CalendarEventRecord,
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  const summary = event.summary?.trim().slice(0, 500);
  if (summary && summary !== item.displayName) patch.displayName = summary;
  const dateTime = event.start?.dateTime;
  const dateOnly = event.start?.date;
  if (dateTime) {
    const parsed = new Date(dateTime);
    if (Number.isFinite(parsed.getTime())) {
      const dueAt = parsed.toISOString();
      if (
        item.dueAt !== dueAt ||
        item.dueDateLocal !== null ||
        !item.dueHasExplicitTime
      ) {
        patch.dueAt = dueAt;
        patch.dueDateLocal = null;
        patch.dueHasExplicitTime = true;
      }
    }
  } else if (dateOnly && /^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) {
    if (
      item.dueDateLocal !== dateOnly ||
      item.dueAt !== null ||
      item.dueHasExplicitTime
    ) {
      patch.dueAt = null;
      patch.dueDateLocal = dateOnly;
      patch.dueHasExplicitTime = false;
    }
  }
  const calendarNote = extractCalendarNote(event.description);
  if (calendarNote !== undefined && calendarNote !== item.calendarNote) {
    patch.calendarNote = calendarNote;
  }
  return patch;
}

async function updateGoogleHealth(
  env: Env,
  workspaceId: string,
  input: {
    status: "healthy" | "partial" | "delayed" | "action_needed";
    errorCategory: string | null;
    success: boolean;
    reconnectNeeded?: boolean;
    syncToken?: string;
    pushCursorRowId?: number;
  },
) {
  const now = new Date().toISOString();
  // Compose both JSON mutations into a single assignment: SQLite applies only
  // the last assignment when a column appears twice, which previously dropped
  // the syncToken whenever a push cursor was also written.
  await env.DB.prepare(
    `UPDATE integration_connection SET
       status = ?, last_attempt_at = ?,
       last_success_at = CASE WHEN ? = 1 THEN ? ELSE last_success_at END,
       last_error_category = ?, reconnect_needed = ?,
       metadata_json = CASE
         WHEN ? IS NOT NULL AND ? IS NOT NULL
           THEN json_set(json_set(metadata_json, '$.syncToken', ?), '$.pushCursorRowId', ?)
         WHEN ? IS NOT NULL
           THEN json_set(metadata_json, '$.syncToken', ?)
         WHEN ? IS NOT NULL
           THEN json_set(metadata_json, '$.pushCursorRowId', ?)
         ELSE metadata_json END,
       updated_at = ?
     WHERE workspace_id = ? AND provider = 'google'`,
  )
    .bind(
      input.status,
      now,
      input.success ? 1 : 0,
      now,
      input.errorCategory,
      input.reconnectNeeded ? 1 : 0,
      input.syncToken ?? null,
      input.pushCursorRowId ?? null,
      input.syncToken ?? null,
      input.pushCursorRowId ?? null,
      input.syncToken ?? null,
      input.syncToken ?? null,
      input.pushCursorRowId ?? null,
      input.pushCursorRowId ?? null,
      now,
      workspaceId,
    )
    .run();
}

async function acquireCalendarRun(
  env: Env,
  workspaceId: string,
  now = new Date(),
): Promise<string | null> {
  const activeKey = `${workspaceId}:google-calendar:active`;
  const staleBefore = new Date(now.getTime() - 10 * 60_000).toISOString();
  await env.DB.prepare(
    `UPDATE sync_run
     SET scheduled_key = 'abandoned:' || id, finished_at = ?,
         result = 'failed', error_category = 'stale_google_calendar_lock'
     WHERE workspace_id = ? AND provider = 'google_calendar'
       AND scheduled_key = ? AND started_at < ?`,
  )
    .bind(now.toISOString(), workspaceId, activeKey, staleBefore)
    .run();
  const runId = crypto.randomUUID();
  const result = await env.DB.prepare(
    `INSERT OR IGNORE INTO sync_run
      (id, workspace_id, provider, trigger_type, scheduled_key, started_at, result)
     VALUES (?, ?, 'google_calendar', 'reconcile', ?, ?, 'running')`,
  )
    .bind(runId, workspaceId, activeKey, now.toISOString())
    .run();
  return result.meta.changes ? runId : null;
}

async function finishCalendarRun(
  env: Env,
  runId: string,
  result: "success" | "partial" | "failed",
  errorCategory: string | null = null,
) {
  await env.DB.prepare(
    `UPDATE sync_run
     SET scheduled_key = 'completed:' || id, finished_at = ?,
         result = ?, error_category = ?
     WHERE id = ?`,
  )
    .bind(new Date().toISOString(), result, errorCategory, runId)
    .run();
}

export async function runCalendarReconciliation(
  env: Env,
  workspaceId: string,
): Promise<void> {
  const connection = await loadGoogleConnection(env, workspaceId);
  if (!connection?.metadata.calendarId) return;
  const runId = await acquireCalendarRun(env, workspaceId);
  if (!runId) return;
  let calendarId = connection.metadata.calendarId;
  const settings = await getSettings(env.DB, workspaceId);
  const subjects = await listSubjects(env.DB, workspaceId);
  const subjectMap = new Map(subjects.map((subject) => [subject.id, subject]));
  let nextSyncToken: string | undefined;
  let pullFailures = 0;
  let pushFailures = 0;

  try {
    let syncToken = connection.metadata.syncToken;
    let resetExpiredToken = false;
    for (;;) {
      let pageToken: string | undefined;
      let pageCount = 0;
      try {
        do {
          pageCount += 1;
          if (pageCount > 50) throw new GoogleApiError(508, false);
          const page = await connection.calendar.listChanges(
            calendarId,
            syncToken,
            pageToken,
          );
          for (const event of page.events) {
            let failedItemId: string | undefined;
            try {
              const link = await env.DB.prepare(
                `SELECT item_id, google_etag, sync_state, last_pushed_item_version
                 FROM calendar_link WHERE workspace_id = ? AND google_event_id = ?`,
              )
                .bind(workspaceId, event.id)
                .first<{
                  item_id: string;
                  google_etag: string | null;
                  sync_state: string;
                  last_pushed_item_version: number | null;
                }>();
              const itemId =
                link?.item_id ??
                event.extendedProperties?.private?.organatoItemId;
              if (!itemId) continue;
              failedItemId = itemId;
              const item = await getItem(env.DB, workspaceId, itemId);
              if (!item) continue;
              if (event.status === "cancelled") {
                if (!link || item.archivedAt) continue;
                const now = new Date().toISOString();
                await env.DB.batch([
                  env.DB.prepare(
                    `UPDATE item SET calendar_enabled = 0,
                       calendar_sync_state = 'suppressed',
                       version = version + 1, updated_at = ?
                     WHERE id = ? AND workspace_id = ?`,
                  ).bind(now, item.id, workspaceId),
                  env.DB.prepare(
                    `UPDATE calendar_link SET google_event_id = NULL,
                       google_etag = NULL, sync_state = 'suppressed',
                       suppressed_at = ?, last_synced_at = ?
                     WHERE item_id = ? AND workspace_id = ?`,
                  ).bind(now, now, item.id, workspaceId),
                  env.DB.prepare(
                    `INSERT INTO item_history
                      (id, item_id, actor_type, actor_identity, action,
                       summary, created_at)
                     VALUES (?, ?, 'google', ?, 'calendar_suppressed',
                             'Google Calendar event was deleted', ?)`,
                  ).bind(
                    crypto.randomUUID(),
                    item.id,
                    connection.metadata.email,
                    now,
                  ),
                ]);
                continue;
              }
              if (link?.google_etag && event.etag === link.google_etag) {
                continue;
              }
              // Both-changed detection: Google moved (etag differs) and the
              // item moved locally since the last successful push. Adopting
              // the Google patch would silently clobber the local edit, so
              // park the item in conflict for explicit resolution instead.
              if (
                link &&
                link.last_pushed_item_version !== null &&
                item.version !== link.last_pushed_item_version
              ) {
                const conflictAt = new Date().toISOString();
                await env.DB.batch([
                  env.DB.prepare(
                    `UPDATE item SET calendar_sync_state = 'conflict'
                     WHERE id = ? AND workspace_id = ?`,
                  ).bind(item.id, workspaceId),
                  env.DB.prepare(
                    `UPDATE calendar_link SET sync_state = 'conflict',
                       last_synced_at = ?, conflict_event_json = ?,
                       conflict_etag = ?
                       WHERE item_id = ? AND workspace_id = ?`,
                  ).bind(
                    conflictAt,
                    JSON.stringify(event).slice(0, 20_000),
                    event.etag ?? null,
                    item.id,
                    workspaceId,
                  ),
                  env.DB.prepare(
                    `INSERT INTO item_history
                      (id, item_id, actor_type, actor_identity, action,
                       summary, created_at)
                     VALUES (?, ?, 'google', ?, 'calendar_conflict',
                       'Edited in both Organato and Google Calendar — needs review', ?)`,
                  ).bind(
                    crypto.randomUUID(),
                    item.id,
                    connection.metadata.email,
                    conflictAt,
                  ),
                ]);
                pullFailures += 1;
                continue;
              }
              const patch = calendarPatchFromEvent(item, event);
              const updatedItem = Object.keys(patch).length
                ? await patchItem(
                    env.DB,
                    workspaceId,
                    item.id,
                    item.version,
                    patch,
                    connection.metadata.email,
                    "google",
                  )
                : item;
              const now = new Date().toISOString();
              await env.DB.batch([
                env.DB.prepare(
                  `INSERT INTO calendar_link
                    (item_id, workspace_id, google_calendar_id, google_event_id, google_etag,
                     last_google_updated_at, last_pushed_item_version,
                     sync_state, last_synced_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, 'synced', ?)
                   ON CONFLICT(item_id) DO UPDATE SET
                     google_event_id = excluded.google_event_id,
                     google_etag = excluded.google_etag,
                     last_google_updated_at = excluded.last_google_updated_at,
                     last_pushed_item_version = excluded.last_pushed_item_version,
                     sync_state = 'synced', suppressed_at = NULL,
                     last_synced_at = excluded.last_synced_at`,
                ).bind(
                  item.id,
                  workspaceId,
                  calendarId,
                  event.id,
                  event.etag ?? null,
                  event.updated ?? now,
                  updatedItem.version,
                  now,
                ),
                env.DB.prepare(
                  `UPDATE item SET calendar_sync_state = 'synced'
                   WHERE id = ? AND workspace_id = ?`,
                ).bind(item.id, workspaceId),
              ]);
            } catch {
              // Mark the failure on the link/item so it surfaces in the UI
              // and is retried through the push path; the sync token still
              // advances past fully processed pages below.
              pullFailures += 1;
              if (failedItemId) {
                const failedAt = new Date().toISOString();
                const failedId = failedItemId;
                // Separate statements so a missing calendar_link column
                // (pre-migration) never blocks the item-level error marking.
                await env.DB.prepare(
                  `UPDATE calendar_link SET sync_state = 'error',
                     last_error_category = 'calendar_pull_failed',
                     last_synced_at = ? WHERE item_id = ? AND workspace_id = ?`,
                )
                  .bind(failedAt, failedId, workspaceId)
                  .run()
                  .catch(() => undefined);
                await env.DB.prepare(
                  `UPDATE item SET calendar_sync_state = 'error'
                   WHERE id = ? AND workspace_id = ?
                     AND calendar_sync_state NOT IN ('conflict')`,
                )
                  .bind(failedId, workspaceId)
                  .run()
                  .catch(() => undefined);
              }
            }
          }
          pageToken = page.nextPageToken;
          nextSyncToken = page.nextSyncToken ?? nextSyncToken;
        } while (pageToken);
        break;
      } catch (error) {
        if (
          error instanceof GoogleApiError &&
          error.status === 410 &&
          syncToken &&
          !resetExpiredToken
        ) {
          resetExpiredToken = true;
          syncToken = undefined;
          nextSyncToken = undefined;
          await env.DB.prepare(
            `UPDATE integration_connection
             SET metadata_json = json_remove(metadata_json, '$.syncToken'),
                 updated_at = ? WHERE workspace_id = ? AND provider = 'google'`,
          )
            .bind(new Date().toISOString(), workspaceId)
            .run();
          continue;
        }
        // The dedicated Organato calendar was deleted or access was revoked:
        // recreate it, drop the dead id/token, and requeue projections so
        // events are rebuilt instead of failing forever.
        if (
          error instanceof GoogleApiError &&
          (error.status === 404 || (error.status === 410 && !syncToken)) &&
          !resetExpiredToken
        ) {
          resetExpiredToken = true;
          const freshId = await connection.calendar.ensureOrganatoCalendar(
            undefined,
            settings.timezone,
          );
          calendarId = freshId;
          syncToken = undefined;
          nextSyncToken = undefined;
          await env.DB.batch([
            env.DB.prepare(
              `UPDATE integration_connection
               SET metadata_json = json_set(
                 json_remove(metadata_json, '$.syncToken'),
                 '$.calendarId', ?
               ), updated_at = ? WHERE workspace_id = ? AND provider = 'google'`,
            ).bind(freshId, new Date().toISOString(), workspaceId),
            env.DB.prepare(
              `UPDATE item SET calendar_sync_state = 'pending'
               WHERE workspace_id = ? AND calendar_enabled = 1
                 AND archived_at IS NULL`,
            ).bind(workspaceId),
          ]);
          continue;
        }
        throw error;
      }
    }

    // Push pending rows in rowid order behind a persisted cursor so a
    // persistently failing head can never starve the tail: every run sweeps
    // forward from the cursor, wraps to the start, and stores its position.
    // Rows in explicit conflict are left for resolveCalendarConflict.
    const PUSH_PAGE_SIZE = 250;
    const PUSH_MAX_ROWS = 1000;
    const startCursor = connection.metadata.pushCursorRowId ?? 0;
    let pushCursor = startCursor;
    let pushCursorWrapped = false;
    const pendingRows: Array<{ id: string; rowid: number }> = [];
    const seenPendingIds = new Set<string>();
    for (
      let page = 0;
      page < PUSH_MAX_ROWS / PUSH_PAGE_SIZE &&
      pendingRows.length < PUSH_MAX_ROWS;
      page += 1
    ) {
      const batch = await env.DB.prepare(
        `SELECT rowid, id FROM item
         WHERE workspace_id = ?
           AND calendar_sync_state IN ('pending', 'error')
           AND rowid > ?
         ORDER BY rowid LIMIT ?`,
      )
        .bind(workspaceId, pushCursor, PUSH_PAGE_SIZE)
        .all<{ rowid: number; id: string }>();
      if (!batch.results.length) {
        if (!pushCursorWrapped && pushCursor !== 0) {
          pushCursor = 0;
          pushCursorWrapped = true;
          continue;
        }
        break;
      }
      for (const row of batch.results) {
        if (!seenPendingIds.has(row.id)) {
          seenPendingIds.add(row.id);
          pendingRows.push(row);
        }
        pushCursor = Math.max(pushCursor, row.rowid);
      }
      if (batch.results.length < PUSH_PAGE_SIZE) {
        // A short page means the tail is exhausted. Sweep the head exactly
        // once when the run started mid-table; starting at zero must not
        // re-fetch the same short page it just collected.
        if (!pushCursorWrapped && startCursor !== 0) {
          pushCursor = 0;
          pushCursorWrapped = true;
          continue;
        }
        break;
      }
    }
    for (const row of pendingRows) {
      const item = await getItem(env.DB, workspaceId, row.id);
      if (!item) continue;
      const link = await env.DB.prepare(
        `SELECT google_event_id, google_etag, sync_state, last_synced_at
         FROM calendar_link WHERE workspace_id = ? AND item_id = ?`,
      )
        .bind(workspaceId, item.id)
        .first<{
          google_event_id: string | null;
          google_etag: string | null;
          sync_state: string;
          last_synced_at: string | null;
        }>();
      const projection = projectCalendarEvent(
        item,
        item.subjectId ? subjectMap.get(item.subjectId) : undefined,
        env.APP_ORIGIN,
        settings.timezone,
      );
      try {
        if (!projection) {
          if (link?.google_event_id) {
            await connection.calendar.deleteEvent(
              calendarId,
              link.google_event_id,
            );
          }
          const state = item.calendarEnabled ? "synced" : "suppressed";
          await env.DB.batch([
            env.DB.prepare(
              "DELETE FROM calendar_link WHERE workspace_id = ? AND item_id = ?",
            ).bind(workspaceId, item.id),
            env.DB.prepare(
              "UPDATE item SET calendar_sync_state = ? WHERE id = ? AND workspace_id = ?",
            ).bind(state, item.id, workspaceId),
          ]);
          continue;
        }
        let event: CalendarEventRecord;
        try {
          event = await connection.calendar.upsertEvent(
            calendarId,
            projection,
            link?.google_event_id ?? undefined,
            link?.google_etag ?? undefined,
          );
        } catch (error) {
          if (
            link?.google_event_id &&
            error instanceof GoogleApiError &&
            (error.status === 404 || error.status === 410)
          ) {
            event = await connection.calendar.upsertEvent(
              calendarId,
              projection,
            );
          } else {
            throw error;
          }
        }
        const now = new Date().toISOString();
        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO calendar_link
              (item_id, workspace_id, google_calendar_id, google_event_id, google_etag,
               last_google_updated_at, last_pushed_item_version, sync_state,
               last_synced_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'synced', ?)
             ON CONFLICT(item_id) DO UPDATE SET
               google_event_id = excluded.google_event_id,
               google_etag = excluded.google_etag,
               last_google_updated_at = excluded.last_google_updated_at,
               last_pushed_item_version = excluded.last_pushed_item_version,
               sync_state = 'synced', suppressed_at = NULL,
               last_synced_at = excluded.last_synced_at`,
          ).bind(
            item.id,
            workspaceId,
            calendarId,
            event.id,
            event.etag ?? null,
            event.updated ?? now,
            item.version,
            now,
          ),
          env.DB.prepare(
            "UPDATE item SET calendar_sync_state = 'synced' WHERE id = ? AND workspace_id = ?",
          ).bind(item.id, workspaceId),
        ]);
      } catch (error) {
        if (
          error instanceof GoogleApiError &&
          (error.status === 401 || error.status === 403)
        ) {
          throw error;
        }
        pushFailures += 1;
        const conflict =
          error instanceof GoogleApiError && error.status === 412;
        const now = new Date().toISOString();
        let conflictEventJson: string | null = null;
        let conflictEtag: string | null = null;
        if (conflict && link?.google_event_id) {
          try {
            const latest = await connection.calendar.getEvent(
              calendarId,
              link.google_event_id,
            );
            if (latest) {
              conflictEventJson = JSON.stringify(latest).slice(0, 20_000);
              conflictEtag = latest.etag ?? null;
            }
          } catch {
            // Fall back to conflict state without a snapshot; resolution
            // will refetch the live event.
          }
        }
        await env.DB.batch([
          env.DB.prepare(
            `UPDATE item SET calendar_sync_state = ? WHERE id = ? AND workspace_id = ?`,
          ).bind(conflict ? "conflict" : "error", item.id, workspaceId),
          ...(link
            ? [
                env.DB.prepare(
                  `UPDATE calendar_link SET sync_state = ?,
                     last_synced_at = ?,
                     conflict_event_json = COALESCE(?, conflict_event_json),
                     conflict_etag = COALESCE(?, conflict_etag)
                     WHERE item_id = ? AND workspace_id = ?`,
                ).bind(
                  conflict ? "conflict" : "error",
                  now,
                  conflictEventJson,
                  conflictEtag,
                  item.id,
                  workspaceId,
                ),
              ]
            : []),
        ]);
      }
    }

    await updateGoogleHealth(env, workspaceId, {
      status: pullFailures || pushFailures ? "partial" : "healthy",
      errorCategory:
        pullFailures || pushFailures ? "calendar_partial_failure" : null,
      success: pullFailures === 0 && pushFailures === 0,
      // Reaching here means every page completed, so the token is safe to
      // advance even when individual events failed (they are marked error
      // above and retried through the push path).
      ...(nextSyncToken ? { syncToken: nextSyncToken } : {}),
      pushCursorRowId: pushCursor,
    });
    await finishCalendarRun(
      env,
      runId,
      pullFailures || pushFailures ? "partial" : "success",
      pullFailures || pushFailures ? "calendar_partial_failure" : null,
    );
  } catch (error) {
    const authorizationFailure =
      error instanceof GoogleApiError &&
      (error.status === 401 || error.status === 403);
    await updateGoogleHealth(env, workspaceId, {
      status: authorizationFailure ? "action_needed" : "delayed",
      errorCategory: authorizationFailure
        ? "google_authorization_failed"
        : "calendar_temporarily_unavailable",
      success: false,
      reconnectNeeded: authorizationFailure,
    }).catch(() => undefined);
    await finishCalendarRun(
      env,
      runId,
      "failed",
      authorizationFailure
        ? "google_authorization_failed"
        : "calendar_temporarily_unavailable",
    ).catch(() => undefined);
    throw error;
  }
}

export async function resolveCalendarConflict(
  env: Env,
  workspaceId: string,
  itemId: string,
  strategy: "mine" | "theirs",
): Promise<{ resolved: boolean }> {
  const runId = await acquireCalendarRun(env, workspaceId);
  if (!runId)
    throw new Error(
      "Calendar is syncing. Try resolving the conflict again shortly.",
    );
  try {
    const item = await getItem(env.DB, workspaceId, itemId);
    if (!item || item.calendarSyncState !== "conflict")
      return { resolved: false };
    const link = await env.DB.prepare(
      `SELECT google_event_id, google_calendar_id FROM calendar_link
       WHERE workspace_id = ? AND item_id = ?`,
    )
      .bind(workspaceId, itemId)
      .first<{ google_event_id: string | null; google_calendar_id: string }>();
    if (!link?.google_event_id) return { resolved: false };
    const connection = await loadGoogleConnection(env, workspaceId);
    if (!connection?.metadata.calendarId)
      throw new Error(
        "Reconnect Google Calendar before resolving this conflict.",
      );
    const calendarId = link.google_calendar_id;
    const latest = await connection.calendar.getEvent(
      calendarId,
      link.google_event_id,
    );
    const now = new Date().toISOString();
    let saved = latest;
    let updated = item;
    if (strategy === "mine") {
      const [settings, subjects] = await Promise.all([
        getSettings(env.DB, workspaceId),
        listSubjects(env.DB, workspaceId),
      ]);
      const projection = projectCalendarEvent(
        item,
        subjects.find((subject) => subject.id === item.subjectId),
        env.APP_ORIGIN,
        settings.timezone,
      );
      if (projection) {
        saved = await connection.calendar.upsertEvent(
          calendarId,
          projection,
          latest && latest.status !== "cancelled"
            ? link.google_event_id
            : undefined,
          latest?.status !== "cancelled" ? latest?.etag : undefined,
        );
      } else if (latest && latest.status !== "cancelled") {
        await connection.calendar.deleteEvent(calendarId, link.google_event_id);
        saved = null;
      }
    } else {
      const patch =
        latest && latest.status !== "cancelled"
          ? calendarPatchFromEvent(item, latest)
          : { calendarEnabled: false };
      if (Object.keys(patch).length)
        updated = await patchItem(
          env.DB,
          workspaceId,
          item.id,
          item.version,
          patch,
          "owner",
          "google",
        );
    }
    const state = updated.calendarEnabled ? "synced" : "suppressed";
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE calendar_link SET google_event_id = ?, google_etag = ?,
         last_google_updated_at = ?, last_pushed_item_version = ?,
         sync_state = ?, last_synced_at = ?, last_error_category = NULL,
         conflict_event_json = NULL, conflict_etag = NULL
         WHERE item_id = ? AND workspace_id = ?`,
      ).bind(
        saved?.id ?? null,
        saved?.etag ?? null,
        saved?.updated ?? now,
        updated.version,
        state,
        now,
        item.id,
        workspaceId,
      ),
      env.DB.prepare(
        `UPDATE item SET calendar_sync_state = CASE WHEN version = ? THEN ? ELSE 'pending' END
         WHERE id = ? AND workspace_id = ?`,
      ).bind(updated.version, state, item.id, workspaceId),
      env.DB.prepare(
        `INSERT INTO item_history
         (id, item_id, actor_type, actor_identity, action, summary, created_at)
         VALUES (?, ?, 'user', 'owner', 'calendar_conflict_resolved', ?, ?)`,
      ).bind(
        crypto.randomUUID(),
        item.id,
        strategy === "mine"
          ? "Saved the Organato version to Google Calendar"
          : "Applied the current Google Calendar version",
        now,
      ),
    ]);
    const remaining = await env.DB.prepare(
      `SELECT COUNT(*) AS count FROM item WHERE workspace_id = ?
       AND calendar_sync_state IN ('conflict', 'pending', 'error')`,
    )
      .bind(workspaceId)
      .first<{ count: number }>();
    await updateGoogleHealth(env, workspaceId, {
      status: remaining?.count ? "partial" : "healthy",
      errorCategory: remaining?.count ? "calendar_partial_failure" : null,
      success: true,
    });
    return { resolved: true };
  } catch (error) {
    await finishCalendarRun(env, runId, "failed", "conflict_resolution_failed");
    throw error;
  } finally {
    await env.DB.prepare(
      "UPDATE sync_run SET scheduled_key = 'completed:' || id, finished_at = ?, result = CASE WHEN result = 'running' THEN 'success' ELSE result END WHERE id = ?",
    )
      .bind(new Date().toISOString(), runId)
      .run();
  }
}

export type EmailDeliveryType =
  | "daily_digest"
  | "urgent_import"
  | "evening_preview"
  | "weekly_review"
  | "exam_escalation";

export function nextDeliveryAttemptAt(attemptCount: number, now = new Date()) {
  const delayMinutes = Math.min(60, 5 * 2 ** Math.max(0, attemptCount - 1));
  return new Date(now.getTime() + delayMinutes * 60_000);
}

function syncHealthLabel(
  row:
    | {
        last_success_at: string | null;
        last_attempt_at: string | null;
        last_error_category: string | null;
      }
    | undefined,
  timezone: string,
) {
  if (!row?.last_success_at && !row?.last_attempt_at) return "never";
  const success = row.last_success_at ? new Date(row.last_success_at) : null;
  const attempt = row.last_attempt_at ? new Date(row.last_attempt_at) : null;
  const format = (instant: Date) =>
    instant.toLocaleString("en-AU", {
      timeZone: timezone,
      dateStyle: "medium",
      timeStyle: "short",
    });
  // If the latest attempt is newer than the latest success, say so honestly
  // instead of presenting a stale success as current health.
  if (
    attempt &&
    Number.isFinite(attempt.getTime()) &&
    (!success ||
      !Number.isFinite(success.getTime()) ||
      attempt.getTime() > success.getTime())
  ) {
    const category = row.last_error_category
      ? ` (${row.last_error_category})`
      : "";
    return `attempted ${format(attempt)}${category}`;
  }
  if (success && Number.isFinite(success.getTime())) return format(success);
  return "unknown";
}

async function renderWorkspaceDigest(
  env: Env,
  workspaceId: string,
  items: OrganatoItem[],
  now: Date,
  timezone: string,
  truncated = false,
) {
  const [subjects, healthRows, changeRows] = await Promise.all([
    listSubjects(env.DB, workspaceId),
    env.DB.prepare(
      `SELECT provider, last_success_at, last_attempt_at, last_error_category
       FROM integration_connection
       WHERE workspace_id = ? AND provider IN ('canvas', 'google')`,
    )
      .bind(workspaceId)
      .all<{
        provider: string;
        last_success_at: string | null;
        last_attempt_at: string | null;
        last_error_category: string | null;
      }>(),
    env.DB.prepare(
      `SELECT h.item_id, h.action, h.summary, h.created_at, i.display_name
       FROM item_history h JOIN item i ON i.id = h.item_id
       WHERE i.workspace_id = ? AND h.actor_type = 'canvas'
         AND h.action IN ('canvas_source_updated', 'canvas_removed', 'canvas_imported')
         AND h.created_at >= ?
       ORDER BY h.created_at DESC LIMIT 20`,
    )
      .bind(workspaceId, new Date(now.getTime() - 24 * 3_600_000).toISOString())
      .all<{
        item_id: string;
        action: string;
        summary: string;
        created_at: string;
        display_name: string;
      }>(),
  ]);
  const health = new Map(
    healthRows.results.map((row) => [
      row.provider,
      syncHealthLabel(row, timezone),
    ]),
  );
  // Richer Canvas signal: announcements, grades, and module states from the
  // last two days. Direct-cookie connections only; Pi workspaces sync
  // through the connector instead. Never fails the digest.
  let courseSignals = undefined;
  try {
    const canvasRow = await env.DB.prepare(
      `SELECT encrypted_credential, metadata_json, account_label
       FROM integration_connection
       WHERE workspace_id = ? AND provider = 'canvas' AND status <> 'disconnected'`,
    )
      .bind(workspaceId)
      .first<{
        encrypted_credential: string | null;
        metadata_json: string;
        account_label: string;
      }>();
    const metadata = canvasRow
      ? parseCanvasConnectionMetadata(
          canvasRow.metadata_json,
          canvasRow.account_label,
        )
      : null;
    if (
      metadata &&
      metadata.transport !== "browser" &&
      canvasRow?.encrypted_credential
    ) {
      const cookie = await decryptSecret(
        canvasRow.encrypted_credential,
        env.DATA_ENCRYPTION_KEY,
        metadata.credentialAad,
      );
      const provider = new CanvasRestProvider(metadata.baseUrl, cookie);
      courseSignals = await provider.fetchCourseSignals(
        new Date(now.getTime() - 2 * 24 * 3_600_000),
        AbortSignal.timeout(30_000),
      );
    }
  } catch {
    courseSignals = undefined;
  }
  return renderDigest({
    items,
    subjects,
    now,
    appOrigin: env.APP_ORIGIN,
    lastCanvasSync: health.get("canvas") ?? "never",
    lastCalendarSync: health.get("google") ?? "never",
    timezone,
    truncated,
    recentChanges: changeRows.results.map((row) => ({
      itemId: row.item_id,
      itemName: row.display_name,
      action: row.action,
      summary: row.summary,
      at: row.created_at,
    })),
    courseSignals,
  });
}

type GoogleConnection = NonNullable<
  Awaited<ReturnType<typeof loadGoogleConnection>>
>;

/** Shared claim + send + status-update core for every email job. */
async function claimAndSendRenderedEmail(
  env: Env,
  workspaceId: string,
  connection: GoogleConnection,
  recipients: string[],
  rendered: RenderedDigest,
  deliveryKey: string,
  deliveryType: EmailDeliveryType,
  options: {
    now: Date;
    timezone: string;
    forceRetry?: boolean;
  },
): Promise<boolean> {
  const nowIso = options.now.toISOString();
  const scopedDeliveryKey = `${workspaceId}:${deliveryKey}`;
  const inserted = await env.DB.prepare(
    `INSERT OR IGNORE INTO reminder_delivery
      (delivery_key, workspace_id, delivery_type, local_date, item_snapshot_json, status,
       attempt_count, created_at, last_attempt_at)
     VALUES (?, ?, ?, ?, ?, 'pending', 1, ?, ?)`,
  )
    .bind(
      scopedDeliveryKey,
      workspaceId,
      deliveryType,
      localDateKey(options.now, options.timezone),
      JSON.stringify(rendered.itemIds),
      nowIso,
      nowIso,
    )
    .run();
  if (!inserted.meta.changes) {
    const staleBefore = new Date(
      options.now.getTime() - 10 * 60_000,
    ).toISOString();
    const claimed = await env.DB.prepare(
      `UPDATE reminder_delivery
       SET status = 'pending', attempt_count = attempt_count + 1,
           last_attempt_at = ?, next_attempt_at = NULL,
           last_error_category = NULL
       WHERE workspace_id = ? AND delivery_key = ? AND attempt_count < 3
         AND (
           (status = 'failed_transient' AND
             (? = 1 OR next_attempt_at IS NULL OR next_attempt_at <= ?))
           OR (status = 'pending' AND
               COALESCE(last_attempt_at, created_at) <= ?)
         )`,
    )
      .bind(
        nowIso,
        workspaceId,
        scopedDeliveryKey,
        options.forceRetry ? 1 : 0,
        nowIso,
        staleBefore,
      )
      .run();
    if (!claimed.meta.changes) return false;
  }
  const gmail = new GmailSendProvider(
    connection.tokenSource,
    connection.metadata.email,
  );
  try {
    const sent = await gmail.send({
      to: recipients,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      deliveryKey: scopedDeliveryKey,
    });
    await env.DB.prepare(
      `UPDATE reminder_delivery SET status = 'sent', gmail_message_id = ?,
         sent_at = ?, last_attempt_at = ?, next_attempt_at = NULL,
         last_error_category = NULL
       WHERE workspace_id = ? AND delivery_key = ?`,
    )
      .bind(sent.messageId, nowIso, nowIso, workspaceId, scopedDeliveryKey)
      .run();
    return true;
  } catch (error) {
    const authorizationFailure =
      error instanceof GoogleApiError &&
      (error.status === 401 || error.status === 403);
    const delivery = await env.DB.prepare(
      `SELECT attempt_count FROM reminder_delivery WHERE workspace_id = ? AND delivery_key = ?`,
    )
      .bind(workspaceId, scopedDeliveryKey)
      .first<{ attempt_count: number }>();
    const attempts = Number(delivery?.attempt_count ?? 1);
    const retryAt =
      authorizationFailure || attempts >= 3
        ? null
        : nextDeliveryAttemptAt(attempts, options.now).toISOString();
    await Promise.all([
      env.DB.prepare(
        `UPDATE reminder_delivery
         SET status = ?, last_attempt_at = ?, next_attempt_at = ?,
             last_error_category = ?
         WHERE workspace_id = ? AND delivery_key = ?`,
      )
        .bind(
          authorizationFailure || attempts >= 3
            ? "failed_permanent"
            : "failed_transient",
          nowIso,
          retryAt,
          authorizationFailure
            ? "google_authorization_failed"
            : attempts >= 3
              ? "retry_limit_reached"
              : "gmail_temporarily_unavailable",
          workspaceId,
          scopedDeliveryKey,
        )
        .run(),
      env.DB.prepare(
        `UPDATE integration_connection
         SET status = ?, last_attempt_at = ?, last_error_category = ?,
             reconnect_needed = ?, updated_at = ?
         WHERE workspace_id = ? AND provider = 'google'`,
      )
        .bind(
          authorizationFailure ? "action_needed" : "delayed",
          nowIso,
          authorizationFailure
            ? "google_authorization_failed"
            : "gmail_temporarily_unavailable",
          authorizationFailure ? 1 : 0,
          nowIso,
          workspaceId,
        )
        .run(),
    ]);
    throw error;
  }
}

async function sendDigestForItems(
  env: Env,
  workspaceId: string,
  items: OrganatoItem[],
  deliveryKey: string,
  deliveryType: EmailDeliveryType,
  options: {
    now: Date;
    timezone: string;
    forceRetry?: boolean;
    truncated?: boolean;
  },
): Promise<boolean> {
  const connection = await loadGoogleConnection(env, workspaceId);
  if (!connection) return false;
  const rendered = await renderWorkspaceDigest(
    env,
    workspaceId,
    items,
    options.now,
    options.timezone,
    options.truncated,
  );
  const nowIso = options.now.toISOString();
  const localDate = localDateKey(options.now, options.timezone);
  const scopedDeliveryKey = `${workspaceId}:${deliveryKey}`;
  if (!rendered) {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO reminder_delivery
       (delivery_key, workspace_id, delivery_type, local_date, item_snapshot_json, status,
        attempt_count, created_at, last_attempt_at)
       VALUES (?, ?, ?, ?, '[]', 'skipped_no_items', 0, ?, ?)`,
    )
      .bind(
        scopedDeliveryKey,
        workspaceId,
        deliveryType,
        localDate,
        nowIso,
        nowIso,
      )
      .run();
    return false;
  }
  // The daily cap applies per delivery type so a burst of urgent imports can
  // never suppress the morning digest (or vice versa).
  const dailyCount = await env.DB.prepare(
    `SELECT COUNT(*) AS count FROM reminder_delivery
     WHERE workspace_id = ? AND local_date = ? AND delivery_type = ?
       AND status = 'sent'`,
  )
    .bind(workspaceId, localDate, deliveryType)
    .first<{ count: number }>();
  if (Number(dailyCount?.count ?? 0) >= 10) {
    await env.DB.prepare(
      `INSERT INTO reminder_delivery
        (delivery_key, workspace_id, delivery_type, local_date, item_snapshot_json, status,
         attempt_count, created_at, last_attempt_at, last_error_category)
       VALUES (?, ?, ?, ?, ?, 'skipped_daily_limit', 0, ?, ?,
               'daily_delivery_limit')
       ON CONFLICT(delivery_key) DO UPDATE SET
         status = 'skipped_daily_limit',
         last_attempt_at = excluded.last_attempt_at,
         last_error_category = excluded.last_error_category`,
    )
      .bind(
        scopedDeliveryKey,
        workspaceId,
        deliveryType,
        localDate,
        JSON.stringify(rendered.itemIds),
        nowIso,
        nowIso,
      )
      .run();
    return false;
  }
  const recipients = connection.metadata.recipients?.length
    ? connection.metadata.recipients
    : [connection.metadata.email];
  return claimAndSendRenderedEmail(
    env,
    workspaceId,
    connection,
    recipients,
    deliveryType === "urgent_import"
      ? {
          ...rendered,
          subject: `New short-notice Canvas work: ${rendered.subject}`,
        }
      : rendered,
    deliveryKey,
    deliveryType,
    options,
  );
}

export async function sendTestEmail(
  env: Env,
  workspaceId: string,
  now = new Date(),
): Promise<{ messageId: string }> {
  const connection = await loadGoogleConnection(env, workspaceId);
  if (!connection) {
    throw new GoogleConnectionError(
      "not_connected",
      "Google is not connected.",
    );
  }
  const recipients = connection.metadata.recipients?.length
    ? connection.metadata.recipients
    : [connection.metadata.email];
  const [settings, items] = await Promise.all([
    getSettings(env.DB, workspaceId),
    listItems(env.DB, workspaceId, { limit: 1_000 }),
  ]);
  const rendered = await renderWorkspaceDigest(
    env,
    workspaceId,
    items,
    now,
    settings.timezone,
  );
  if (!rendered) {
    throw new DigestPreviewError(
      "There is no unfinished work due in the next seven days to preview.",
    );
  }
  const gmail = new GmailSendProvider(
    connection.tokenSource,
    connection.metadata.email,
  );
  const sent = await gmail.send({
    to: recipients,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    deliveryKey: `preview:${now.toISOString()}:${crypto.randomUUID()}`,
  });
  return sent;
}

export class DigestPreviewError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DigestPreviewError";
  }
}

export interface DigestOutcome {
  status: "sent" | "skipped" | "failed";
  reason: string;
}

export async function runDailyDigest(
  env: Env,
  workspaceId: string,
  now = new Date(),
): Promise<DigestOutcome> {
  const settings = await getSettings(env.DB, workspaceId);
  if (!settings.dailyDigestEnabled) {
    return { status: "skipped", reason: "digest_disabled" };
  }
  if (!isDigestHour(now, settings.timezone, settings.digestHour)) {
    return { status: "skipped", reason: "outside_digest_hour" };
  }
  await runCalendarReconciliation(env, workspaceId);
  const connection = await loadGoogleConnection(env, workspaceId);
  if (!connection) return { status: "skipped", reason: "google_not_connected" };
  const recipients = connection.metadata.recipients?.length
    ? connection.metadata.recipients
    : [connection.metadata.email];
  const key = digestDeliveryKey(
    localDateKey(now, settings.timezone),
    recipients,
  );
  const items = await listItems(env.DB, workspaceId, { limit: 1_000 });
  const sent = await sendDigestForItems(
    env,
    workspaceId,
    items,
    key,
    "daily_digest",
    {
      now,
      timezone: settings.timezone,
      truncated: items.length >= 1_000,
    },
  );
  return sent
    ? { status: "sent", reason: "sent" }
    : { status: "skipped", reason: "not_claimed_or_no_items" };
}

function weekdayShort(now: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "short",
  }).format(now);
}

function recipientListKey(recipients: string[]): string {
  return [...recipients]
    .map((email) => email.toLowerCase())
    .sort()
    .join(",");
}

export async function runEveningPreview(
  env: Env,
  workspaceId: string,
  now = new Date(),
): Promise<DigestOutcome> {
  const settings = await getSettings(env.DB, workspaceId);
  if (!settings.eveningPreviewEnabled) {
    return { status: "skipped", reason: "evening_preview_disabled" };
  }
  if (!isDigestHour(now, settings.timezone, settings.eveningHour)) {
    return { status: "skipped", reason: "outside_evening_hour" };
  }
  const connection = await loadGoogleConnection(env, workspaceId);
  if (!connection) return { status: "skipped", reason: "google_not_connected" };
  const recipients = connection.metadata.recipients?.length
    ? connection.metadata.recipients
    : [connection.metadata.email];
  const items = await listItems(env.DB, workspaceId, { limit: 1_000 });
  const groups = groupDigestItems(items, now, settings.timezone);
  const evening = groups
    .filter((group) => group.key === "tomorrow" || group.key === "overdue")
    .flatMap((group) => group.items);
  // Course signals must not trigger an evening email on their own.
  if (!evening.length) return { status: "skipped", reason: "no_items" };
  const key = `evening:${localDateKey(now, settings.timezone)}:${recipientListKey(recipients)}`;
  const sent = await sendDigestForItems(
    env,
    workspaceId,
    evening,
    key,
    "evening_preview",
    {
      now,
      timezone: settings.timezone,
      truncated: evening.length >= 1_000,
    },
  );
  return sent
    ? { status: "sent", reason: "sent" }
    : { status: "skipped", reason: "not_claimed_or_no_items" };
}

export async function runWeeklyReview(
  env: Env,
  workspaceId: string,
  now = new Date(),
): Promise<DigestOutcome> {
  const settings = await getSettings(env.DB, workspaceId);
  if (!settings.weeklyReviewEnabled) {
    return { status: "skipped", reason: "weekly_review_disabled" };
  }
  if (
    weekdayShort(now, settings.timezone) !== "Sun" ||
    !isDigestHour(now, settings.timezone, 18)
  ) {
    return { status: "skipped", reason: "outside_review_window" };
  }
  const connection = await loadGoogleConnection(env, workspaceId);
  if (!connection) return { status: "skipped", reason: "google_not_connected" };
  const recipients = connection.metadata.recipients?.length
    ? connection.metadata.recipients
    : [connection.metadata.email];
  const items = await listItems(env.DB, workspaceId, { limit: 2_000 });
  const weekAgo = now.getTime() - 7 * 86_400_000;
  const weekAhead = now.getTime() + 7 * 86_400_000;
  const done = items.filter(
    (item) =>
      item.workingStatus === "completed" &&
      item.completedAt &&
      Date.parse(item.completedAt) >= weekAgo,
  );
  const slipped = items.filter((item) => {
    if (item.archivedAt || item.workingStatus === "completed") return false;
    const deadline = itemDeadline(item, settings.timezone);
    return deadline !== null && deadline.getTime() < now.getTime();
  });
  const upcoming = items.filter((item) => {
    if (item.archivedAt || item.workingStatus === "completed") return false;
    const deadline = itemDeadline(item, settings.timezone);
    return (
      deadline !== null &&
      deadline.getTime() >= now.getTime() &&
      deadline.getTime() <= weekAhead
    );
  });
  const rendered = renderWeeklyReview({
    done,
    slipped,
    upcoming,
    subjects: await listSubjects(env.DB, workspaceId),
    now,
    appOrigin: env.APP_ORIGIN,
    timezone: settings.timezone,
  });
  if (!rendered) return { status: "skipped", reason: "nothing_to_review" };
  const key = `weekly:${localDateKey(now, settings.timezone)}:${recipientListKey(recipients)}`;
  const sent = await claimAndSendRenderedEmail(
    env,
    workspaceId,
    connection,
    recipients,
    rendered,
    key,
    "weekly_review",
    { now, timezone: settings.timezone },
  );
  // Guardian copy: same content, separate claim so one failure never blocks
  // the other. Opt-in and read-only by construction (no action links).
  if (
    settings.guardianWeeklyEnabled &&
    /.+@.+\..+/.test(settings.guardianEmail.trim())
  ) {
    const guardian = settings.guardianEmail.trim().toLowerCase();
    await claimAndSendRenderedEmail(
      env,
      workspaceId,
      connection,
      [guardian],
      {
        ...rendered,
        subject: `${rendered.subject} (guardian copy)`,
      },
      `${key}:guardian`,
      "weekly_review",
      { now, timezone: settings.timezone },
    ).catch((error) => {
      console.error(
        JSON.stringify({
          level: "error",
          category: "guardian_review_failed",
          workspaceId,
          message: error instanceof Error ? error.message : String(error),
        }),
      );
    });
  }
  return sent
    ? { status: "sent", reason: "sent" }
    : { status: "skipped", reason: "not_claimed" };
}

export async function sendExamEscalation(
  env: Env,
  workspaceId: string,
  now = new Date(),
): Promise<DigestOutcome> {
  const settings = await getSettings(env.DB, workspaceId);
  if (!settings.examEscalationEnabled) {
    return { status: "skipped", reason: "exam_escalation_disabled" };
  }
  const gateway = settings.smsGatewayAddress.trim().toLowerCase();
  if (!/.+@.+\..+/.test(gateway)) {
    return { status: "skipped", reason: "no_gateway_address" };
  }
  const connection = await loadGoogleConnection(env, workspaceId);
  if (!connection) return { status: "skipped", reason: "google_not_connected" };
  const items = await listItems(env.DB, workspaceId, { limit: 1_000 });
  const groups = groupDigestItems(items, now, settings.timezone);
  const candidates = (
    groups.find((group) => group.key === "today")?.items ?? []
  ).filter((item) => item.priority === "urgent" || item.priority === "high");
  if (!candidates.length)
    return { status: "skipped", reason: "no_exams_today" };
  const names = candidates
    .slice(0, 5)
    .map((item) => item.displayName.slice(0, 60))
    .join("; ");
  const escapeHtml = (value: string): string =>
    value
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  const rendered: RenderedDigest = {
    subject: `EXAM TODAY (${candidates.length}): ${names}`.slice(0, 160),
    html: `<p>${candidates.length} high-priority item(s) due today: ${candidates
      .map((item) => escapeHtml(item.displayName))
      .join("; ")}</p>`,
    text: `Organato exam alert: ${names}`,
    itemIds: candidates.map((item) => item.id),
  };
  const key = `exam:${localDateKey(now, settings.timezone)}`;
  const sent = await claimAndSendRenderedEmail(
    env,
    workspaceId,
    connection,
    [gateway],
    rendered,
    key,
    "exam_escalation",
    { now, timezone: settings.timezone },
  );
  return sent
    ? { status: "sent", reason: "sent" }
    : { status: "skipped", reason: "not_claimed" };
}

export async function sendUrgentImport(
  env: Env,
  workspaceId: string,
  runId: string,
  createdIds: string[],
): Promise<void> {
  if (!createdIds.length) return;
  const settings = await getSettings(env.DB, workspaceId);
  if (!settings.immediateImportAlert) return;
  const items = await listItems(env.DB, workspaceId, {
    ids: createdIds,
    limit: 2000,
  });
  // Signals must not trigger an urgent email on their own.
  if (!items.length) return;
  await sendDigestForItems(
    env,
    workspaceId,
    items,
    `urgent-import:${runId}`,
    "urgent_import",
    {
      now: new Date(),
      timezone: settings.timezone,
      truncated: items.length >= 2000,
    },
  );
}

export async function retryLatestDelivery(
  env: Env,
  workspaceId: string,
): Promise<boolean> {
  const row = await env.DB.prepare(
    `SELECT delivery_key, delivery_type, item_snapshot_json
     FROM reminder_delivery
     WHERE workspace_id = ? AND status = 'failed_transient'
     ORDER BY created_at DESC LIMIT 1`,
  )
    .bind(workspaceId)
    .first<{
      delivery_key: string;
      delivery_type: EmailDeliveryType;
      item_snapshot_json: string;
    }>();
  if (!row) return false;
  if (
    row.delivery_type !== "daily_digest" &&
    row.delivery_type !== "urgent_import" &&
    row.delivery_type !== "evening_preview"
  ) {
    return false;
  }
  const ids = JSON.parse(row.item_snapshot_json) as unknown;
  if (!Array.isArray(ids) || !ids.every((value) => typeof value === "string")) {
    return false;
  }
  const items = (
    await Promise.all(ids.map((id) => getItem(env.DB, workspaceId, id)))
  ).filter((item): item is OrganatoItem => item !== null);
  const settings = await getSettings(env.DB, workspaceId);
  await sendDigestForItems(
    env,
    workspaceId,
    items,
    row.delivery_key.replace(`${workspaceId}:`, ""),
    row.delivery_type,
    {
      now: new Date(),
      timezone: settings.timezone,
      forceRetry: true,
    },
  );
  return true;
}

/**
 * Automatic retry sweeper for deliveries that failed transiently. Previously
 * `next_attempt_at` was written but nothing ever read it, so failed digests
 * waited for a manual retry forever. Runs inside the hourly job.
 */
export async function retryDueDeliveries(
  env: Env,
  workspaceId: string,
  now = new Date(),
): Promise<{ retried: number; sent: number }> {
  const rows = await env.DB.prepare(
    `SELECT delivery_key, delivery_type, item_snapshot_json
     FROM reminder_delivery
     WHERE workspace_id = ? AND status = 'failed_transient'
       AND next_attempt_at IS NOT NULL AND next_attempt_at <= ?
       AND created_at > ?
     ORDER BY next_attempt_at ASC LIMIT 5`,
  )
    .bind(
      workspaceId,
      now.toISOString(),
      new Date(now.getTime() - 48 * 3_600_000).toISOString(),
    )
    .all<{
      delivery_key: string;
      delivery_type: string;
      item_snapshot_json: string;
    }>();
  let sent = 0;
  const settings = await getSettings(env.DB, workspaceId);
  for (const row of rows.results) {
    if (
      row.delivery_type !== "daily_digest" &&
      row.delivery_type !== "urgent_import" &&
      row.delivery_type !== "evening_preview"
    ) {
      continue;
    }
    const ids = JSON.parse(row.item_snapshot_json) as unknown;
    if (
      !Array.isArray(ids) ||
      !ids.every((value) => typeof value === "string")
    ) {
      continue;
    }
    const items = (
      await Promise.all(ids.map((id) => getItem(env.DB, workspaceId, id)))
    ).filter((item): item is OrganatoItem => item !== null);
    const delivered = await sendDigestForItems(
      env,
      workspaceId,
      items,
      row.delivery_key.replace(`${workspaceId}:`, ""),
      row.delivery_type,
      { now, timezone: settings.timezone, forceRetry: true },
    ).catch(() => false);
    if (delivered) sent += 1;
  }
  return { retried: rows.results.length, sent };
}

export async function runRetentionCleanup(
  env: Env,
  now = new Date(),
): Promise<void> {
  const isoBefore = (days: number) =>
    new Date(now.getTime() - days * 86_400_000).toISOString();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sync_run WHERE started_at < ?").bind(
      isoBefore(90),
    ),
    env.DB.prepare("DELETE FROM reminder_delivery WHERE created_at < ?").bind(
      isoBefore(180),
    ),
    env.DB.prepare("DELETE FROM item_history WHERE created_at < ?").bind(
      isoBefore(365),
    ),
    env.DB.prepare("DELETE FROM security_event WHERE created_at < ?").bind(
      isoBefore(365),
    ),
    env.DB.prepare("DELETE FROM oauth_transaction WHERE expires_at < ?").bind(
      now.toISOString(),
    ),
    env.DB.prepare(
      "DELETE FROM completed_oauth_exchange WHERE created_at < ?",
    ).bind(isoBefore(1)),
    env.DB.prepare("DELETE FROM rate_limit WHERE window_start < ?").bind(
      isoBefore(2),
    ),
    env.DB.prepare(
      `DELETE FROM session
       WHERE absolute_expires_at < ?
          OR (revoked_at IS NOT NULL AND revoked_at < ?)`,
    ).bind(now.toISOString(), isoBefore(30)),
  ]);
}
