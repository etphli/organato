import type { CanvasAssignment } from "@organato/integrations";
import { z } from "zod";
import { sha256 } from "./security";
import type { Env } from "./types";

import {
  notificationSourceSchema,
  type NotificationTarget,
} from "./canvas-notification-matching";

const metadataFields = z.object({
  courseId: z.string().min(1).max(100),
  userId: z.string().min(1).max(100),
  name: z.string().min(1).max(1000),
  updatedAt: z.string().datetime({ offset: true }),
  mime: z.enum([
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "text/plain",
    "image/png",
    "image/jpeg",
  ]),
});
const targetSchema = z.discriminatedUnion("kind", [
  z
    .object({ kind: z.literal("assignment"), id: z.string().min(1).max(100) })
    .strict(),
  z
    .object({ kind: z.literal("item"), id: z.string().min(1).max(200) })
    .strict(),
]);
const structuredMetadata = metadataFields
  .extend({ target: targetSchema, source: notificationSourceSchema })
  .strict();
const legacyMetadata = metadataFields
  .extend({
    assignmentId: z.string().min(1).max(100),
    fileId: z.string().regex(/^\d+$/).max(100),
  })
  .strict()
  .transform(
    ({
      assignmentId,
      fileId,
      ...metadata
    }): z.infer<typeof structuredMetadata> => ({
      ...metadata,
      target: { kind: "assignment", id: assignmentId },
      source: { kind: "file", id: fileId },
    }),
  );
export const notificationMetadataSchema = z
  .union([structuredMetadata, legacyMetadata])
  .superRefine((metadata, context) => {
    if (metadata.source.kind === "page" && metadata.mime !== "text/plain")
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Inline Canvas pages must be saved as plain text.",
      });
  });

async function notificationId(
  workspaceId: string,
  baseHash: string,
  assignmentId: string,
  fileId: string,
) {
  return `canvas-file-${await sha256(JSON.stringify([workspaceId, baseHash, assignmentId, fileId]))}`;
}

export async function canvasNotificationLinks(
  assignments: CanvasAssignment[],
  workspaceId: string,
  baseHash: string,
  origin: string,
) {
  return Promise.all(
    assignments.flatMap((assignment) =>
      (assignment.notificationFiles ?? []).map(async (file) => ({
        id: await notificationId(workspaceId, baseHash, assignment.id, file.id),
        assignmentId: assignment.id,
        name: file.name.slice(0, 200),
        url: new URL(
          `/courses/${encodeURIComponent(assignment.courseId)}/files/${file.id}`,
          origin,
        ).href,
      })),
    ),
  );
}

export async function notificationLinkIdentity(
  workspaceId: string,
  origin: string,
  target: Pick<NotificationTarget, "id" | "assignmentId">,
  source: z.infer<typeof notificationSourceSchema>,
  courseId: string,
) {
  const baseHash = `${workspaceId}:${await sha256(new URL(origin).origin)}`;
  const targetKey = target.assignmentId ?? `manual:${target.id}`;
  const sourceKey = source.kind === "file" ? source.id : `page:${source.id}`;
  const id = await notificationId(workspaceId, baseHash, targetKey, sourceKey);
  const path =
    source.kind === "file"
      ? `/courses/${encodeURIComponent(courseId)}/files/${source.id}`
      : `/courses/${encodeURIComponent(courseId)}/pages/${encodeURIComponent(source.slug)}`;
  return { id, url: new URL(path, origin).href };
}

export async function notificationTargets(
  env: Env,
  workspaceId: string,
): Promise<NotificationTarget[]> {
  const rows = await env.DB.prepare(
    `SELECT i.id, i.display_name AS name,
    COALESCE(i.canvas_course_id,s.canvas_course_id) AS course_id, COALESCE(s.display_name,'') AS subject_name,
    i.due_at, i.due_date_local, i.canvas_assignment_id
    FROM item i LEFT JOIN subject s ON s.id = i.subject_id AND s.workspace_id = i.workspace_id
    WHERE i.workspace_id = ? AND i.kind = 'work' AND i.archived_at IS NULL
      AND i.working_status NOT IN ('completed','submitted')
      AND COALESCE(i.canvas_course_id,s.canvas_course_id) IS NOT NULL ORDER BY i.id LIMIT 200`,
  )
    .bind(workspaceId)
    .all<{
      id: string;
      name: string;
      course_id: string;
      subject_name: string;
      due_at: string | null;
      due_date_local: string | null;
      canvas_assignment_id: string | null;
    }>();
  return rows.results.map((row) => ({
    id: row.id,
    name: row.name,
    courseId: row.course_id.startsWith(`${workspaceId}:`)
      ? row.course_id.slice(workspaceId.length + 1)
      : row.course_id,
    subjectName: row.subject_name,
    dueAt: row.due_at,
    dueDateLocal: row.due_date_local,
    assignmentId: row.canvas_assignment_id,
  }));
}

export async function canvasNotificationTarget(
  env: Env,
  workspaceId: string,
  metadata: z.infer<typeof notificationMetadataSchema>,
) {
  const origin = new URL(env.CANVAS_BASE_URL).origin;
  const baseHash = `${workspaceId}:${await sha256(origin)}`;
  const assignmentTarget = metadata.target.kind === "assignment";
  const row = await env.DB.prepare(
    `SELECT i.id AS item_id, i.canvas_assignment_id, c.metadata_json
    FROM item i LEFT JOIN subject s ON s.id = i.subject_id AND s.workspace_id = i.workspace_id
    JOIN integration_connection c ON c.workspace_id = i.workspace_id AND c.provider = 'canvas'
    WHERE i.workspace_id = ? AND ${assignmentTarget ? "i.canvas_base_url_hash = ? AND i.canvas_assignment_id = ?" : "i.id = ?"}
      AND COALESCE(i.canvas_course_id,s.canvas_course_id) = ? AND i.archived_at IS NULL
      AND c.status <> 'disconnected' AND json_extract(c.metadata_json, '$.transport') = 'browser'
      AND json_extract(c.metadata_json, '$.userId') = ?`,
  )
    .bind(
      workspaceId,
      ...(assignmentTarget
        ? [baseHash, metadata.target.id]
        : [metadata.target.id]),
      `${workspaceId}:${metadata.courseId}`,
      metadata.userId,
    )
    .first<{
      item_id: string;
      canvas_assignment_id: string | null;
      metadata_json: string;
    }>();
  if (!row) return null;
  const link = await notificationLinkIdentity(
    workspaceId,
    origin,
    { id: row.item_id, assignmentId: row.canvas_assignment_id },
    metadata.source,
    metadata.courseId,
  );
  const attachment = await env.DB.prepare(
    "SELECT url, size_bytes FROM attachment_link WHERE id = ? AND item_id = ? AND workspace_id = ?",
  )
    .bind(link.id, row.item_id, workspaceId)
    .first<{ url: string; size_bytes: number }>();
  if (!attachment) return null;
  const version = await sha256(metadata.updatedAt);
  const extension = {
    "application/pdf": "pdf",
    "application/msword": "doc",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      "docx",
    "text/plain": "txt",
    "image/png": "png",
    "image/jpeg": "jpeg",
  }[metadata.mime];
  const keyPrefix = `${workspaceId}/${row.item_id}/${link.id}-${version}`;
  const storedKey = attachment.url.startsWith(`kv://${keyPrefix}`)
    ? attachment.url.slice(`kv://${keyPrefix}`.length)
    : null;
  const currentVersion =
    storedKey === `.${extension}` ||
    (storedKey?.endsWith(`.${extension}`) &&
      /^-[0-9a-f-]{36}$/.test(storedKey.slice(0, -extension.length - 1)));
  return {
    ...row,
    ...attachment,
    id: link.id,
    key: `${keyPrefix}-${crypto.randomUUID()}.${extension}`,
    needed: !currentVersion,
  };
}
