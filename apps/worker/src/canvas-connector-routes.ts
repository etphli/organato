import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import {
  canvasNotificationTarget,
  notificationMetadataSchema,
  notificationTargets,
  notificationLinkIdentity,
} from "./canvas-notification-files";
import { enqueueStorageDeletions, storageKeyFromUrl } from "./storage-cleanup";
import {
  notificationCandidateSchema,
  matchNotification,
} from "./canvas-notification-matching";
import { configuredCanvasInstallation } from "./canvas-connection";
import {
  randomToken,
  rateLimit,
  requireRecentSession,
  sha256,
} from "./security";
import type { Env, Variables } from "./types";

type ConnectorVariables = Variables & {
  connectorWorkspace: string;
  connectorKey: string;
};
const pairingSchema = z
  .object({
    code: z.string().min(12).max(100),
    name: z.string().trim().min(1).max(80),
  })
  .strict();

export function connectorStub(env: Env, workspaceId: string) {
  if (!env.CANVAS_CONNECTOR)
    throw new Error("Canvas connector is not deployed.");
  return env.CANVAS_CONNECTOR.get(env.CANVAS_CONNECTOR.idFromName(workspaceId));
}
async function markNotificationsUpdated(
  env: Env,
  input: { workspaceId: string; deviceKey: string; userId: string },
) {
  await connectorStub(env, input.workspaceId)
    .fetch(
      new Request("https://connector/notification-updated", {
        method: "POST",
        headers: { "X-Connector-Key": input.deviceKey },
        body: JSON.stringify({ userId: input.userId }),
      }),
    )
    .catch(() => undefined);
}
export async function browserConnectorActive(env: Env, workspaceId: string) {
  if (!env.CANVAS_CONNECTOR) return false;
  const row = await env.DB.prepare(
    "SELECT 1 AS active FROM integration_connection WHERE workspace_id = ? AND provider = 'canvas' AND status <> 'disconnected' AND json_extract(metadata_json, '$.transport') = 'browser'",
  )
    .bind(workspaceId)
    .first<{ active: number }>();
  return Boolean(row);
}

export const canvasDeviceRoutes = new Hono<{
  Bindings: Env;
  Variables: ConnectorVariables;
}>();
canvasDeviceRoutes.use("*", (c, next) =>
  bodyLimit({
    maxSize: c.req.path.endsWith("/attachment-upload") ? 10_100_000 : 3_000_000,
    onError: (c) => c.json({ error: "Connector request is too large." }, 413),
  })(c, next),
);
canvasDeviceRoutes.use("*", async (c, next) => {
  if (!c.env.CANVAS_CONNECTOR)
    return c.json({ error: "Canvas connector is not deployed." }, 503);
  if (
    c.req.method === "POST" &&
    !c.req.path.endsWith("/attachment-upload") &&
    !c.req.header("Content-Type")?.startsWith("application/json")
  )
    return c.json({ error: "Expected JSON." }, 415);
  await next();
});
canvasDeviceRoutes.post("/pair", async (c) => {
  const address = c.req.header("CF-Connecting-IP") ?? "local";
  if (!(await rateLimit(c, `connector-pair:${address}`, 10, 10)))
    return c.json({ error: "Too many attempts. Wait ten minutes." }, 429);
  const parsed = pairingSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json({ error: "Enter the pairing code shown in Organato." }, 400);
  const codeHash = await sha256(parsed.data.code.trim());
  const row = await c.env.DB.prepare(
    "DELETE FROM canvas_connector_pairing WHERE code_hash = ? AND expires_at > ? RETURNING workspace_id",
  )
    .bind(codeHash, new Date().toISOString())
    .first<{ workspace_id: string }>();
  if (!row)
    return c.json(
      {
        error:
          "Pairing code expired or already used. Create another in Organato.",
      },
      401,
    );
  const existing = await c.env.DB.prepare(
    "SELECT 1 AS active FROM canvas_connector_device WHERE workspace_id = ? AND revoked_at IS NULL",
  )
    .bind(row.workspace_id)
    .first();
  if (existing)
    return c.json(
      { error: "A Pi is already paired. Disconnect it in Organato first." },
      409,
    );
  const token = randomToken(48);
  const installation = configuredCanvasInstallation(c.env);
  const result = await c.env.DB.prepare(
    `INSERT INTO canvas_connector_device (token_hash, workspace_id, device_name, revoked_at, created_at)
    VALUES (?, ?, ?, NULL, ?) ON CONFLICT DO NOTHING`,
  )
    .bind(
      await sha256(token),
      row.workspace_id,
      parsed.data.name,
      new Date().toISOString(),
    )
    .run();
  if (!result.meta.changes)
    return c.json({ error: "Another device paired first." }, 409);
  const bound = await connectorStub(c.env, row.workspace_id).fetch(
    new Request("https://connector/bind", {
      method: "POST",
      body: JSON.stringify({
        workspaceId: row.workspace_id,
        deviceKey: await sha256(token),
        baseUrl: installation.baseUrl.origin,
        deviceName: parsed.data.name,
      }),
    }),
  );
  if (!bound.ok) {
    await c.env.DB.prepare(
      "UPDATE canvas_connector_device SET revoked_at = ? WHERE token_hash = ?",
    )
      .bind(new Date().toISOString(), await sha256(token))
      .run();
    return c.json(
      { error: "Pairing could not finish. Create a new code." },
      503,
    );
  }
  return c.json({
    token,
    workspaceId: row.workspace_id,
    canvasBaseUrl: installation.baseUrl.origin,
  });
});
canvasDeviceRoutes.post("/erased", async (c) => {
  const token = c.req
    .header("Authorization")
    ?.match(/^Bearer ([A-Za-z0-9_-]{64})$/)?.[1];
  if (!token)
    return c.json({ error: "Connector authorization required." }, 401);
  const result = await c.env.DB.prepare(
    "UPDATE canvas_connector_device SET erased_at = ? WHERE token_hash = ? AND revoked_at IS NOT NULL",
  )
    .bind(new Date().toISOString(), await sha256(token))
    .run();
  return result.meta.changes
    ? c.json({ ok: true })
    : c.json({ error: "No revoked connector found." }, 410);
});
canvasDeviceRoutes.use("*", async (c, next) => {
  const token = c.req
    .header("Authorization")
    ?.match(/^Bearer ([A-Za-z0-9_-]{64})$/)?.[1];
  if (!token)
    return c.json({ error: "Connector authorization required." }, 401);
  const row = await c.env.DB.prepare(
    `SELECT d.workspace_id FROM canvas_connector_device d WHERE d.token_hash = ? AND d.revoked_at IS NULL
    AND EXISTS (SELECT 1 FROM allowed_identity i WHERE i.workspace_id = d.workspace_id AND i.enabled = 1)`,
  )
    .bind(await sha256(token))
    .first<{ workspace_id: string }>();
  if (!row)
    return c.json(
      {
        error:
          "This connector has been disconnected. Erase its local browser profile.",
      },
      410,
    );
  c.set("connectorWorkspace", row.workspace_id);
  c.set("connectorKey", await sha256(token));
  await next();
});
canvasDeviceRoutes.get("/credential", (c) => c.json({ ok: true }));
canvasDeviceRoutes.post("/rotate-token", async (c) => {
  const input = z
    .object({ newTokenHash: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ error: "Invalid credential hash." }, 400);
  return connectorStub(c.env, c.get("connectorWorkspace")).fetch(
    new Request("https://connector/rotate-key", {
      method: "POST",
      headers: { "X-Connector-Key": c.get("connectorKey") },
      body: JSON.stringify(input.data),
    }),
  );
});
canvasDeviceRoutes.get("/notification-courses", async (c) => {
  const targets = await notificationTargets(c.env, c.get("connectorWorkspace"));
  return c.json({
    courseIds: [...new Set(targets.map((target) => target.courseId))],
  });
});
canvasDeviceRoutes.post("/notification-discovery", async (c) => {
  const parsed = z
    .object({
      userId: z.string().min(1).max(100),
      candidates: z.array(notificationCandidateSchema).max(1500),
    })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json({ error: "Invalid notification candidates." }, 400);
  const workspaceId = c.get("connectorWorkspace");
  const connection = await c.env.DB.prepare(
    `SELECT metadata_json FROM integration_connection WHERE workspace_id = ? AND provider = 'canvas'
    AND status <> 'disconnected' AND json_extract(metadata_json, '$.transport') = 'browser' AND json_extract(metadata_json, '$.userId') = ?`,
  )
    .bind(workspaceId, parsed.data.userId)
    .first<{ metadata_json: string }>();
  if (!connection)
    return c.json({ error: "Confirm the Canvas account first." }, 409);
  const targets = await notificationTargets(c.env, workspaceId);
  const workspace = await c.env.DB.prepare(
    "SELECT timezone FROM workspace WHERE id = ?",
  )
    .bind(workspaceId)
    .first<{ timezone: string }>();
  const matches = [];
  const now = new Date().toISOString();
  for (const target of targets) {
    const candidate = matchNotification(
      target,
      parsed.data.candidates,
      workspace?.timezone ?? "Australia/Sydney",
    );
    if (!candidate) continue;
    const link = await notificationLinkIdentity(
      workspaceId,
      c.env.CANVAS_BASE_URL,
      target,
      candidate.source,
      target.courseId,
    );
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO attachment_link (id,item_id,workspace_id,label,url,link_type,created_at)
        SELECT ?,i.id,?,?,?,'brief',? FROM item i LEFT JOIN subject s ON s.id = i.subject_id AND s.workspace_id = i.workspace_id
        WHERE i.id = ? AND i.workspace_id = ? AND i.display_name = ? AND i.due_at IS ? AND i.due_date_local IS ?
          AND i.archived_at IS NULL AND i.working_status NOT IN ('completed','submitted')
          AND COALESCE(i.canvas_course_id,s.canvas_course_id) = ?
          AND EXISTS (SELECT 1 FROM integration_connection WHERE workspace_id = ? AND provider = 'canvas' AND status <> 'disconnected' AND metadata_json = ?)
          AND EXISTS (SELECT 1 FROM canvas_connector_device WHERE workspace_id = ? AND token_hash = ? AND revoked_at IS NULL)
        ON CONFLICT(id) DO NOTHING`,
      ).bind(
        link.id,
        workspaceId,
        candidate.name.slice(0, 200),
        link.url,
        now,
        target.id,
        workspaceId,
        target.name,
        target.dueAt,
        target.dueDateLocal,
        `${workspaceId}:${target.courseId}`,
        workspaceId,
        connection.metadata_json,
        workspaceId,
        c.get("connectorKey"),
      ),
      c.env.DB.prepare(
        `INSERT INTO item_history (id,item_id,workspace_id,actor_type,actor_identity,action,summary,after_json,created_at)
        SELECT ?,?,?,'canvas','Canvas','canvas_notification_matched','Matched a notification from the Canvas course',?,? WHERE changes() > 0`,
      ).bind(
        crypto.randomUUID(),
        target.id,
        workspaceId,
        JSON.stringify({
          sourceUrl: link.url,
          sourceTitle: candidate.contextTitle || candidate.name,
        }),
        now,
      ),
    ]);
    matches.push({
      target: { kind: "item", id: target.id },
      source: candidate.source,
      courseId: target.courseId,
    });
  }
  if (matches.length)
    await markNotificationsUpdated(c.env, {
      workspaceId,
      deviceKey: c.get("connectorKey"),
      userId: parsed.data.userId,
    });
  return c.json({ matches });
});
canvasDeviceRoutes.post("/attachment-status", async (c) => {
  const parsed = notificationMetadataSchema.safeParse(
    await c.req.json().catch(() => null),
  );
  if (!parsed.success)
    return c.json({ error: "Invalid notification metadata." }, 400);
  const target = await canvasNotificationTarget(
    c.env,
    c.get("connectorWorkspace"),
    parsed.data,
  );
  return c.json({ needed: Boolean(target?.needed) });
});
canvasDeviceRoutes.post("/attachment-upload", async (c) => {
  if (!c.env.ATTACHMENTS)
    return c.json({ error: "File storage unavailable." }, 503);
  const workspaceId = c.get("connectorWorkspace");
  const form = await c.req.formData().catch(() => null);
  const raw = form?.get("metadata");
  const parsed = notificationMetadataSchema.safeParse(
    typeof raw === "string"
      ? (() => {
          try {
            return JSON.parse(raw);
          } catch {
            return null;
          }
        })()
      : null,
  );
  const file = form?.get("file");
  if (!parsed.success || !(file instanceof File) || !file.size)
    return c.json({ error: "Invalid notification upload." }, 400);
  if (file.size > 10_000_000)
    return c.json({ error: "File exceeds 10 MB." }, 413);
  if (file.type !== parsed.data.mime)
    return c.json({ error: "File type mismatch." }, 415);
  const target = await canvasNotificationTarget(
    c.env,
    workspaceId,
    parsed.data,
  );
  if (!target) return c.json({ error: "Assignment file is unavailable." }, 404);
  if (!target.needed) return c.json({ ok: true, copied: false });
  if (!(await rateLimit(c, `canvas-file-upload:${workspaceId}`, 120, 60)))
    return c.json({ error: "Upload limit reached." }, 429);
  const usage = await c.env.DB.prepare(
    "SELECT COALESCE(SUM(size_bytes), 0) AS total FROM attachment_link WHERE workspace_id = ?",
  )
    .bind(workspaceId)
    .first<{ total: number }>();
  if (Number(usage?.total ?? 0) - target.size_bytes + file.size > 1_000_000_000)
    return c.json({ error: "Workspace storage is full." }, 413);
  await c.env.ATTACHMENTS.put(target.key, await file.arrayBuffer(), {
    metadata: { contentType: parsed.data.mime },
  });
  let linked;
  try {
    const updated = await c.env.DB.prepare(
      `UPDATE attachment_link SET url = ?, size_bytes = ?, label = ?
      WHERE id = ? AND workspace_id = ? AND url = ?
      AND (SELECT COALESCE(SUM(size_bytes), 0) FROM attachment_link WHERE workspace_id = ?) - size_bytes + ? <= 1000000000
      AND EXISTS (SELECT 1 FROM item WHERE item.id = attachment_link.item_id AND item.workspace_id = ? AND item.archived_at IS NULL)
      AND EXISTS (SELECT 1 FROM integration_connection WHERE workspace_id = ? AND provider = 'canvas' AND status <> 'disconnected' AND metadata_json = ?)
      AND EXISTS (SELECT 1 FROM canvas_connector_device WHERE workspace_id = ? AND token_hash = ? AND revoked_at IS NULL)`,
    )
      .bind(
        `kv://${target.key}`,
        file.size,
        parsed.data.name.slice(0, 200),
        target.id,
        workspaceId,
        target.url,
        workspaceId,
        file.size,
        workspaceId,
        workspaceId,
        target.metadata_json,
        workspaceId,
        c.get("connectorKey"),
      )
      .run();
    linked = Boolean(updated.meta.changes);
  } catch (error) {
    const current = await c.env.DB.prepare(
      "SELECT url FROM attachment_link WHERE id = ? AND workspace_id = ?",
    )
      .bind(target.id, workspaceId)
      .first<{ url: string }>();
    if (current?.url !== `kv://${target.key}`) {
      await enqueueStorageDeletions(c.env.DB, workspaceId, [target.key]);
      throw error;
    }
    linked = true;
  }
  if (!linked) {
    await enqueueStorageDeletions(c.env.DB, workspaceId, [target.key]);
    return c.json({ error: "Assignment or connection changed. Retry." }, 409);
  }
  const previousKey = storageKeyFromUrl(target.url);
  if (previousKey?.startsWith(`${workspaceId}/`) && previousKey !== target.key)
    await enqueueStorageDeletions(c.env.DB, workspaceId, [previousKey]);
  await markNotificationsUpdated(c.env, {
    workspaceId,
    deviceKey: c.get("connectorKey"),
    userId: parsed.data.userId,
  });
  return c.json({ ok: true, copied: true });
});
canvasDeviceRoutes.post("/poll", (c) =>
  connectorStub(c.env, c.get("connectorWorkspace")).fetch(
    new Request("https://connector/poll", {
      method: "POST",
      headers: { "X-Connector-Key": c.get("connectorKey") },
    }),
  ),
);
canvasDeviceRoutes.post("/result", async (c) =>
  connectorStub(c.env, c.get("connectorWorkspace")).fetch(
    new Request("https://connector/result", {
      method: "POST",
      headers: { "X-Connector-Key": c.get("connectorKey") },
      body: await c.req.text(),
    }),
  ),
);
canvasDeviceRoutes.get("/socket", (c) => {
  const target = new URL("https://connector/device-socket");
  target.searchParams.set("sessionId", c.req.query("sessionId") ?? "");
  return connectorStub(c.env, c.get("connectorWorkspace")).fetch(
    new Request(target, {
      headers: {
        Upgrade: c.req.header("Upgrade") ?? "",
        "X-Connector-Key": c.get("connectorKey"),
      },
    }),
  );
});

export const canvasConnectorRoutes = new Hono<{
  Bindings: Env;
  Variables: Variables;
}>();
canvasConnectorRoutes.use(
  "*",
  bodyLimit({
    maxSize: 4096,
    onError: (c) => c.json({ error: "Request too large." }, 413),
  }),
);
canvasConnectorRoutes.use("*", async (c, next) => {
  if (!c.env.CANVAS_CONNECTOR) {
    if (c.req.method === "GET")
      return c.json({
        enabled: false,
        paired: false,
        state: "unpaired",
        deviceName: null,
        lastSeenAt: null,
        identity: null,
        candidateIdentity: null,
        lastSyncAt: null,
        error: null,
        loginExpiresAt: null,
      });
    return c.json(
      { error: "The Canvas connector must be deployed first." },
      503,
    );
  }
  if (c.env.DEMO_MODE === "true" && c.req.method !== "GET")
    return c.json({ error: "Pairing is unavailable in demo mode." }, 403);
  await next();
});
canvasConnectorRoutes.get("/", async (c) => {
  const workspaceId = c.get("user").workspaceId;
  const response = await connectorStub(c.env, workspaceId).fetch(
    new Request("https://connector/status"),
  );
  if (!response.ok) return response;
  const status = z.record(z.string(), z.unknown()).parse(await response.json());
  const device = await c.env.DB.prepare(
    "SELECT 1 AS pending FROM canvas_connector_device WHERE workspace_id = ? AND revoked_at IS NOT NULL AND erased_at IS NULL LIMIT 1",
  )
    .bind(workspaceId)
    .first<{ pending: number }>();
  return c.json({
    ...status,
    erasurePending: Boolean(device?.pending),
  });
});
canvasConnectorRoutes.use("*", async (c, next) => {
  if (c.req.path.endsWith("/sync") || c.req.path.endsWith("/close"))
    return next();
  return requireRecentSession(30)(c, next);
});
canvasConnectorRoutes.post("/pair", async (c) => {
  const workspaceId = c.get("user").workspaceId;
  if (!(await rateLimit(c, `connector-pair-create:${workspaceId}`, 10, 10)))
    return c.json({ error: "Wait before creating another pairing code." }, 429);
  const existing = await c.env.DB.prepare(
    "SELECT 1 FROM canvas_connector_device WHERE workspace_id = ? AND revoked_at IS NULL",
  )
    .bind(workspaceId)
    .first();
  if (existing)
    return c.json(
      { error: "Disconnect the existing Pi before pairing another." },
      409,
    );
  const code = randomToken(18);
  const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare(
      "DELETE FROM canvas_connector_pairing WHERE expires_at <= ? OR workspace_id = ?",
    ).bind(new Date().toISOString(), workspaceId),
    c.env.DB.prepare(
      "INSERT INTO canvas_connector_pairing (code_hash, workspace_id, expires_at) VALUES (?, ?, ?)",
    ).bind(await sha256(code), workspaceId, expiresAt),
  ]);
  return c.json({ code, expiresAt });
});
for (const action of [
  "login",
  "view",
  "verify",
  "confirm",
  "close",
  "sync",
  "disconnect",
]) {
  canvasConnectorRoutes.post(`/${action}`, async (c) => {
    const workspaceId = c.get("user").workspaceId;
    if (!(await rateLimit(c, `connector-actions:${workspaceId}`, 60, 10)))
      return c.json(
        { error: "Too many connector requests. Wait a few minutes." },
        429,
      );
    return connectorStub(c.env, workspaceId).fetch(
      new Request(`https://connector/${action}`, {
        method: "POST",
        body: await c.req.text(),
      }),
    );
  });
}

export async function canvasViewer(request: Request, env: Env) {
  if (
    !env.CANVAS_CONNECTOR ||
    request.headers.get("Origin") !== new URL(env.APP_ORIGIN).origin
  )
    return Response.json(
      { error: "Sign-in origin rejected." },
      { status: 403 },
    );
  const url = new URL(request.url);
  const workspace = url.searchParams.get("workspace");
  const ticket = url.searchParams.get("ticket");
  if (!workspace || workspace.length > 320 || !ticket || ticket.length > 100)
    return Response.json({ error: "Invalid sign-in link." }, { status: 400 });
  if (
    !(await rateLimit(
      { env },
      `connector-view:${request.headers.get("CF-Connecting-IP") ?? "local"}`,
      30,
      10,
    ))
  )
    return Response.json(
      { error: "Too many sign-in attempts." },
      { status: 429 },
    );
  const active = await env.DB.prepare(
    `SELECT 1 FROM canvas_connector_device d
    WHERE d.workspace_id = ? AND d.revoked_at IS NULL
    AND EXISTS (SELECT 1 FROM allowed_identity a WHERE a.workspace_id = d.workspace_id AND a.enabled = 1)`,
  )
    .bind(workspace)
    .first();
  if (!active)
    return Response.json({ error: "Sign-in link expired." }, { status: 403 });
  const target = new URL("https://connector/viewer-socket");
  target.searchParams.set("ticket", ticket);
  return connectorStub(env, workspace).fetch(
    new Request(target, {
      headers: { Upgrade: request.headers.get("Upgrade") ?? "" },
    }),
  );
}

export async function closeCanvasViewer(env: Env, workspaceId: string) {
  if (!env.CANVAS_CONNECTOR) return;
  const active = await env.DB.prepare(
    "SELECT 1 FROM canvas_connector_device WHERE workspace_id = ? AND revoked_at IS NULL",
  )
    .bind(workspaceId)
    .first();
  if (active)
    await connectorStub(env, workspaceId).fetch(
      new Request("https://connector/close", { method: "POST" }),
    );
}
