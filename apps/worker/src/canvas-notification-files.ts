import type { CanvasAssignment } from "@organato/integrations";
import { z } from "zod";
import { sha256 } from "./security";
import type { Env } from "./types";

export const notificationMetadataSchema = z
  .object({
    assignmentId: z.string().min(1).max(100),
    courseId: z.string().min(1).max(100),
    fileId: z.string().regex(/^\d+$/).max(100),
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
  })
  .strict();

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

export async function canvasNotificationTarget(
  env: Env,
  workspaceId: string,
  metadata: z.infer<typeof notificationMetadataSchema>,
) {
  const origin = new URL(env.CANVAS_BASE_URL).origin;
  const baseHash = `${workspaceId}:${await sha256(origin)}`;
  const id = await notificationId(
    workspaceId,
    baseHash,
    metadata.assignmentId,
    metadata.fileId,
  );
  const row = await env.DB.prepare(
    `SELECT a.item_id, a.url, a.size_bytes, c.metadata_json
    FROM attachment_link a JOIN item i ON i.id = a.item_id AND i.workspace_id = a.workspace_id
    JOIN integration_connection c ON c.workspace_id = a.workspace_id AND c.provider = 'canvas'
    WHERE a.id = ? AND a.workspace_id = ? AND i.canvas_base_url_hash = ?
    AND i.canvas_assignment_id = ? AND i.canvas_course_id = ? AND i.archived_at IS NULL
    AND c.status <> 'disconnected' AND json_extract(c.metadata_json, '$.transport') = 'browser'
    AND json_extract(c.metadata_json, '$.userId') = ?`,
  )
    .bind(
      id,
      workspaceId,
      baseHash,
      metadata.assignmentId,
      `${workspaceId}:${metadata.courseId}`,
      metadata.userId,
    )
    .first<{
      item_id: string;
      url: string;
      size_bytes: number;
      metadata_json: string;
    }>();
  if (!row) return null;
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
  const key = `${workspaceId}/${row.item_id}/${id}-${version}.${extension}`;
  return { ...row, id, key, needed: row.url !== `kv://${key}` };
}
