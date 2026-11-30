import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { build } from "esbuild";
import { Miniflare } from "miniflare";

const directory = await mkdtemp(join(tmpdir(), "organato-connector-test-"));
const hash = (value) => createHash("sha256").update(value).digest("base64url");
let mf;
try {
  await build({
    stdin: {
      contents: `import worker from ${JSON.stringify(resolve("apps/worker/src/index.ts"))};
        import { runCanvasSync } from ${JSON.stringify(resolve("apps/worker/src/sync.ts"))};
        export * from ${JSON.stringify(resolve("apps/worker/src/index.ts"))};
        export default { ...worker, async fetch(request, env, ctx) {
          if (new URL(request.url).pathname !== "/__test/import") return worker.fetch(request, env, ctx);
          const input = await request.json();
          let queries = 0, importing = false;
          const testDB = {
            prepare(sql) { queries++; if (sql.startsWith("INSERT INTO subject")) importing = true; return env.DB.prepare(sql); },
            async batch(statements) {
              if (importing && input.fault) {
                importing = false;
                if (input.fault === "disconnect") await env.DB.prepare("UPDATE integration_connection SET status='disconnected' WHERE workspace_id='alice' AND provider='canvas'").run();
                else await env.DB.prepare("UPDATE integration_connection SET metadata_json=json_set(metadata_json, '$.userId', 'replacement') WHERE workspace_id='alice' AND provider='canvas'").run();
              }
              return env.DB.batch(statements);
            }
          };
          try {
            const outcome = await runCanvasSync({ ...env, DB: testDB }, "alice", "manual", { result: input.data, deliveryId: crypto.randomUUID() });
            return Response.json({ outcome, queries });
          } catch (error) { return Response.json({ error: error.message, queries }); }
        }};`,
      resolveDir: process.cwd(),
      loader: "js",
    },
    outfile: join(directory, "worker.mjs"),
    bundle: true,
    format: "esm",
    platform: "browser",
    external: ["cloudflare:workers"],
  });
  mf = new Miniflare({
    modulesRoot: directory,
    modules: true,
    scriptPath: join(directory, "worker.mjs"),
    compatibilityDate: "2026-07-25",
    durableObjects: {
      CANVAS_CONNECTOR: { className: "CanvasConnector", useSQLite: true },
    },
    d1Databases: { DB: "connector-test" },
    kvNamespaces: ["ATTACHMENTS"],
    bindings: {
      APP_ORIGIN: "https://organato.test",
      CONNECTOR_PUBLIC_ORIGIN: "https://worker.test",
      CANVAS_BASE_URL: "https://canvas.test",
      DATA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64url"),
      DEMO_MODE: "false",
    },
  });
  const db = await mf.getD1Database("DB");
  for (const file of (await readdir("migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    const sql = (await readFile(join("migrations", file), "utf8")).replace(
      /^--.*$/gm,
      "",
    );
    let statement = "";
    for (const part of sql
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean)) {
      statement += part + ";";
      if (/^CREATE TRIGGER/i.test(statement) && !/END;$/i.test(statement))
        continue;
      await db.prepare(statement).run();
      statement = "";
    }
  }
  const now = new Date().toISOString(),
    expiry = new Date(Date.now() + 86400000).toISOString();
  for (const user of ["alice", "bob"]) {
    await db
      .prepare(
        "INSERT INTO workspace (id, name, created_at, updated_at) VALUES (?, 'Test', ?, ?)",
      )
      .bind(user, now, now)
      .run();
    await db
      .prepare(
        "INSERT INTO allowed_identity (email_normalized, workspace_id, display_name, enabled, created_at) VALUES (?, ?, ?, 1, ?)",
      )
      .bind(`${user}@test.invalid`, user, user, now)
      .run();
    await db
      .prepare(
        "INSERT INTO session (id_hash, email_normalized, csrf_hash, created_at, last_activity_at, idle_expires_at, absolute_expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        hash(user),
        `${user}@test.invalid`,
        hash("csrf"),
        now,
        now,
        expiry,
        expiry,
      )
      .run();
  }
  const userRequest = (path, user = "alice", body) =>
    mf.dispatchFetch(
      `https://worker.test/api/integrations/canvas/connector${path}`,
      {
        method: body === undefined ? "GET" : "POST",
        headers: {
          Cookie: `organato_session=${user}`,
          Origin: "https://organato.test",
          "X-CSRF-Token": "csrf",
          "Content-Type": "application/json",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
    );
  const deviceRequest = (path, token, body = {}) =>
    mf.dispatchFetch(`https://worker.test/api/canvas-device${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  async function ok(responsePromise) {
    const response = await responsePromise;
    const body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    return body;
  }
  assert.equal((await ok(userRequest(""))).state, "unpaired");
  assert.equal(
    (
      await mf.dispatchFetch(
        "https://worker.test/api/integrations/canvas/connector",
      )
    ).status,
    401,
  );
  const pair = await ok(userRequest("/pair", "alice", {}));
  const paired = await ok(
    deviceRequest("/pair", "", { code: pair.code, name: "Test Pi" }),
  );
  assert.equal(
    (await deviceRequest("/pair", "", { code: pair.code, name: "Replay" }))
      .status,
    401,
  );
  assert.equal((await ok(userRequest("", "bob"))).paired, false);
  assert.equal((await ok(userRequest(""))).paired, true);
  assert.equal(
    (await userRequest("/confirm", "alice", { userId: "42" })).status,
    409,
  );
  await ok(userRequest("/login", "alice", {}));
  let poll = await ok(deviceRequest("/poll", paired.token));
  assert.equal(poll.command.kind, "login");
  let loginSession = poll.loginSession.id;
  await ok(
    deviceRequest("/result", paired.token, {
      commandId: poll.command.id,
      status: "login_ready",
    }),
  );
  await ok(userRequest("/verify", "alice", {}));
  const failedVerify = await ok(deviceRequest("/poll", paired.token));
  await ok(
    deviceRequest("/result", paired.token, {
      commandId: failedVerify.command.id,
      status: "error",
      error: "read_failed",
    }),
  );
  assert.equal(
    (await ok(userRequest(""))).loginExpiresAt,
    null,
    "Failed sign-in must release the sign-in session",
  );
  await ok(userRequest("/login", "alice", {}));
  poll = await ok(deviceRequest("/poll", paired.token));
  await ok(
    deviceRequest("/result", paired.token, {
      commandId: poll.command.id,
      status: "login_ready",
    }),
  );
  loginSession = poll.loginSession.id;
  const deviceSocketResponse = await mf.dispatchFetch(
    `https://worker.test/api/canvas-device/socket?sessionId=${loginSession}`,
    {
      headers: {
        Authorization: `Bearer ${paired.token}`,
        Upgrade: "websocket",
      },
    },
  );
  assert.equal(deviceSocketResponse.status, 101);
  const deviceSocket = deviceSocketResponse.webSocket;
  deviceSocket.accept();
  const view = await ok(userRequest("/view", "alice", {}));
  assert.equal(
    view.expiresAt,
    poll.loginSession.expiresAt,
    "Viewer lifetime must use the login session expiry, not the one-minute ticket expiry",
  );
  assert.equal(
    (
      await mf.dispatchFetch(view.url.replace("wss:", "https:"), {
        headers: { Origin: "https://evil.test", Upgrade: "websocket" },
      })
    ).status,
    403,
  );
  const viewerResponse = await mf.dispatchFetch(
    view.url.replace("wss:", "https:"),
    { headers: { Origin: "https://organato.test", Upgrade: "websocket" } },
  );
  assert.equal(viewerResponse.status, 101);
  const viewer = viewerResponse.webSocket;
  viewer.accept();
  assert.equal(
    (
      await mf.dispatchFetch(view.url.replace("wss:", "https:"), {
        headers: { Origin: "https://organato.test", Upgrade: "websocket" },
      })
    ).status,
    401,
  );
  const forwarded = new Promise((resolve) =>
    deviceSocket.addEventListener("message", (e) => {
      if (typeof e.data !== "string") resolve(e.data);
    }),
  );
  viewer.send(new Uint8Array([1, 2, 3]).buffer);
  assert.deepEqual(new Uint8Array(await forwarded), new Uint8Array([1, 2, 3]));
  await ok(userRequest("/verify", "alice", {}));
  poll = await ok(deviceRequest("/poll", paired.token));
  const identity = { id: "42", name: "Alice Canvas", hostname: "canvas.test" };
  await ok(
    deviceRequest("/result", paired.token, {
      commandId: poll.command.id,
      status: "identity",
      identity,
    }),
  );
  assert.equal((await ok(userRequest(""))).state, "awaiting_confirmation");
  assert.equal(
    (await userRequest("/confirm", "alice", { userId: "wrong" })).status,
    409,
  );
  await ok(userRequest("/confirm", "alice", { userId: "42" }));
  poll = await ok(deviceRequest("/poll", paired.token));
  assert.equal(poll.command.kind, "sync");
  const data = {
    courses: [{ id: "7", name: "English", workflowState: "available" }],
    assignments: [
      {
        id: "12",
        courseId: "7",
        name: "Read Macbeth",
        dueAt: expiry,
        htmlUrl: "https://canvas.test/courses/7/assignments/12",
        updatedAt: now,
        published: true,
        submitted: false,
        notificationFiles: [{ id: "99", name: "Assessment notification.pdf" }],
      },
    ],
    partialFailures: [],
    successfulCourseIds: ["7"],
    catalogueComplete: true,
    skippedMalformedItems: 0,
  };
  const result = { commandId: poll.command.id, status: "sync", identity, data };
  const queued = await ok(userRequest("/sync", "alice", {}));
  assert.equal(queued.status, "queued");
  assert.equal(queued.commandId, poll.command.id);

  await ok(deviceRequest("/result", paired.token, result));
  const importedStatus = await ok(userRequest(""));
  assert.equal(importedStatus.lastSync.commandId, result.commandId);
  assert.equal(importedStatus.lastSync.created, 1);
  assert.equal(importedStatus.lastSync.fetched, 1);

  await ok(deviceRequest("/result", paired.token, result));
  assert.equal(
    (
      await db
        .prepare("SELECT COUNT(*) AS n FROM item WHERE workspace_id = 'alice'")
        .first()
    ).n,
    1,
  );
  assert.equal(
    (
      await db
        .prepare("SELECT COUNT(*) AS n FROM item WHERE workspace_id = 'bob'")
        .first()
    ).n,
    0,
  );
  assert.equal((await ok(userRequest(""))).state, "connected");
  assert.equal(
    (
      await db
        .prepare(
          "SELECT encrypted_credential FROM integration_connection WHERE workspace_id = 'alice'",
        )
        .first()
    ).encrypted_credential,
    null,
  );
  const notification = await db
    .prepare("SELECT * FROM attachment_link WHERE workspace_id = 'alice'")
    .first();
  assert.equal(notification.url, "https://canvas.test/courses/7/files/99");
  assert.equal(notification.link_type, "brief");
  assert.equal(
    (
      await db
        .prepare(
          "SELECT COUNT(*) AS n FROM attachment_link WHERE workspace_id = 'alice'",
        )
        .first()
    ).n,
    1,
    "Replay must not duplicate notification links",
  );
  const notificationMetadata = {
    assignmentId: "12",
    courseId: "7",
    fileId: "99",
    userId: "42",
    name: "Assessment notification.pdf",
    updatedAt: now,
    mime: "application/pdf",
  };
  assert.equal(
    (
      await ok(
        deviceRequest("/attachment-status", paired.token, notificationMetadata),
      )
    ).needed,
    true,
  );
  assert.equal(
    (
      await ok(
        deviceRequest("/attachment-status", paired.token, {
          ...notificationMetadata,
          userId: "bob",
        }),
      )
    ).needed,
    false,
  );
  async function uploadNotification(
    metadata = notificationMetadata,
    contents = "%PDF-1.4 notification",
  ) {
    const form = new FormData();
    form.set("metadata", JSON.stringify(metadata));
    form.set(
      "file",
      new File([contents], "notification.pdf", { type: "application/pdf" }),
    );
    const request = new Request(
      "https://worker.test/api/canvas-device/attachment-upload",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${paired.token}` },
        body: form,
      },
    );
    return mf.dispatchFetch(request.url, {
      method: "POST",
      headers: Object.fromEntries(request.headers),
      body: await request.arrayBuffer(),
    });
  }
  assert.equal(
    (await uploadNotification({ ...notificationMetadata, userId: "bob" }))
      .status,
    404,
  );
  assert.equal(
    (await uploadNotification({ ...notificationMetadata, fileId: "100" }))
      .status,
    404,
  );
  assert.equal((await ok(uploadNotification())).copied, true);
  assert.equal(
    (await ok(uploadNotification())).copied,
    false,
    "Duplicate delivery reuses stored notification",
  );
  assert.equal(
    (
      await ok(
        deviceRequest("/attachment-status", paired.token, notificationMetadata),
      )
    ).needed,
    false,
  );
  const storedNotification = await db
    .prepare("SELECT * FROM attachment_link WHERE workspace_id = 'alice'")
    .first();
  const storedBytes = await (
    await mf.getKVNamespace("ATTACHMENTS")
  ).get(storedNotification.url.slice(5));
  assert.equal(storedBytes, "%PDF-1.4 notification");
  const fileResponse = await mf.dispatchFetch(
    `https://worker.test/api/attachments/${notification.id}/file`,
    { headers: { Cookie: "organato_session=alice" } },
  );
  assert.equal(fileResponse.status, 200);
  assert.match(fileResponse.headers.get("cache-control"), /\bno-store\b/);
  assert.equal(await fileResponse.text(), "%PDF-1.4 notification");
  assert.equal(
    (
      await mf.dispatchFetch(
        `https://worker.test/api/attachments/${notification.id}/file`,
        { headers: { Cookie: "organato_session=bob" } },
      )
    ).status,
    404,
  );
  const oldDeviceToken = paired.token;
  const rotatedDeviceToken = "r".repeat(64);
  await ok(
    deviceRequest("/rotate-token", oldDeviceToken, {
      newTokenHash: hash(rotatedDeviceToken),
    }),
  );
  assert.equal(
    (
      await mf.dispatchFetch(
        "https://worker.test/api/canvas-device/credential",
        { headers: { Authorization: `Bearer ${oldDeviceToken}` } },
      )
    ).status,
    410,
  );
  assert.equal(
    (
      await mf.dispatchFetch(
        "https://worker.test/api/canvas-device/credential",
        { headers: { Authorization: `Bearer ${rotatedDeviceToken}` } },
      )
    ).status,
    200,
  );
  paired.token = rotatedDeviceToken;
  assert.equal(
    (await ok(userRequest(""))).identity.id,
    identity.id,
    "Credential rotation preserves the confirmed Canvas account",
  );
  assert.equal(
    (await ok(deviceRequest("/poll", paired.token))).command,
    null,
    "Rotated credential also authenticates to the Durable Object",
  );
  const newerMetadata = {
    ...notificationMetadata,
    updatedAt: new Date(Date.now() + 1000).toISOString(),
  };
  assert.equal(
    (await ok(uploadNotification(newerMetadata, "%PDF-1.4 updated"))).copied,
    true,
  );
  assert.equal(
    (
      await db
        .prepare(
          "SELECT COUNT(*) AS n FROM attachment_link WHERE workspace_id = 'alice'",
        )
        .first()
    ).n,
    1,
  );
  assert.equal(
    (
      await db
        .prepare(
          "SELECT COUNT(*) AS n FROM storage_deletion_queue WHERE workspace_id = 'alice'",
        )
        .first()
    ).n,
    1,
  );
  await ok(deviceRequest("/result", paired.token, result));
  assert.match(
    (
      await db
        .prepare("SELECT url FROM attachment_link WHERE workspace_id = 'alice'")
        .first()
    ).url,
    /^kv:\/\//,
    "Sync must preserve downloaded notification",
  );
  const retriedMetadata = {
    ...newerMetadata,
    updatedAt: new Date(Date.now() + 2000).toISOString(),
  };
  await db
    .prepare(
      `CREATE TRIGGER reject_notification_link BEFORE UPDATE OF url ON attachment_link
    BEGIN SELECT RAISE(IGNORE); END;`,
    )
    .run();
  assert.equal((await uploadNotification(retriedMetadata)).status, 409);
  await db.prepare("DROP TRIGGER reject_notification_link").run();
  assert.equal((await ok(uploadNotification(retriedMetadata))).copied, true);
  const linkedAfterRetry = await db
    .prepare("SELECT url FROM attachment_link WHERE id = ?")
    .bind(notification.id)
    .first();
  const deletionKeys = await db
    .prepare(
      "SELECT storage_key FROM storage_deletion_queue WHERE workspace_id = 'alice'",
    )
    .all();
  assert.equal(deletionKeys.results.length, 3);
  assert.ok(
    deletionKeys.results.every(
      (row) => `kv://${row.storage_key}` !== linkedAfterRetry.url,
    ),
    "Cleanup must never target the successful copy of the same source version",
  );
  // A failed D1 batch must leave the staged KV key discoverable by cleanup.
  await db
    .prepare(
      `CREATE TRIGGER abort_notification_link BEFORE UPDATE OF url ON attachment_link
    BEGIN SELECT RAISE(ABORT, 'injected link failure'); END;`,
    )
    .run();
  const failedUpdate = await uploadNotification({
    ...retriedMetadata,
    updatedAt: new Date(Date.now() + 3000).toISOString(),
  });
  assert.equal(failedUpdate.status, 500);
  await db.prepare("DROP TRIGGER abort_notification_link").run();
  const queuedAfterAbort = await db
    .prepare(
      "SELECT storage_key, next_attempt_at FROM storage_deletion_queue WHERE workspace_id = 'alice'",
    )
    .all();
  const previouslyQueued = new Set(
    deletionKeys.results.map((row) => row.storage_key),
  );
  const [stagedUpload, ...otherUploads] = queuedAfterAbort.results.filter(
    (row) => !previouslyQueued.has(row.storage_key),
  );
  assert.ok(
    stagedUpload,
    "The aborted upload must leave its own cleanup entry",
  );
  assert.equal(otherUploads.length, 0);
  assert.ok(Date.parse(stagedUpload.next_attempt_at) > Date.now());
  assert.notEqual(`kv://${stagedUpload.storage_key}`, linkedAfterRetry.url);
  assert.ok(
    await (
      await mf.getKVNamespace("ATTACHMENTS")
    ).get(stagedUpload.storage_key),
  );
  const restoreHeaders = {
    Cookie: "organato_session=alice",
    "Content-Type": "application/json",
    Origin: "https://organato.test",
    "X-CSRF-Token": "csrf",
  };
  const backup = await ok(
    mf.dispatchFetch("https://worker.test/api/export", {
      headers: restoreHeaders,
    }),
  );
  const backedUpAttachment = backup.items
    .flatMap((item) => item.attachments)
    .find((entry) => entry.id === notification.id);
  assert.ok(backedUpAttachment);
  backedUpAttachment.url = "kv://bob/private.pdf";
  const restore = await mf.dispatchFetch(
    "https://worker.test/api/import/apply",
    {
      method: "POST",
      headers: restoreHeaders,
      body: JSON.stringify({ backup, confirmation: "RESTORE ORGANATO" }),
    },
  );
  assert.equal(restore.status, 400);
  assert.equal(
    (await restore.json()).error,
    "Backup references a file outside this workspace.",
  );
  // Broader discovery attaches notices to manual work and empty Canvas descriptions.
  const matchingYear = new Date(expiry).getUTCFullYear();
  const discoveryCases = [
    {
      id: "manual-geography",
      courseId: "8",
      name: "Year 9 Geography yearly exam",
      subject: "09 Geography",
      source: { kind: "file", id: "801" },
      document: `NOTIFICATION ${matchingYear} Year 9 Geography AT 4 Yearly Exam.pdf`,
      type: "manual",
    },
    {
      id: "manual-commerce",
      courseId: "9",
      name: "Year 9 Commerce yearly exam",
      subject: "09 Commerce",
      source: { kind: "file", id: "901" },
      document: `${matchingYear} Year 9 Commerce Assessment Task 4 Yearly Exam Notification.pdf`,
      type: "manual",
    },
    {
      id: "canvas-science",
      courseId: "10",
      name: "09 SCI Checkpoint 4: Topic Test",
      subject: "09 Science",
      source: { kind: "file", id: "1001" },
      document: `${matchingYear} Year 9 Science Checkpoint 4 Notification.pdf`,
      type: "canvas",
    },
    {
      id: "manual-computing",
      courseId: "11",
      name: "Year 9 Computing Technology yearly exam",
      subject: "Stage 5 Computing Technology",
      source: {
        kind: "page",
        id: "1101",
        slug: "year-9-final-examination-notification",
      },
      document: "Year 9 Assessment Task 3 - Final Examination Notification",
      type: "manual",
    },
  ];
  for (const example of discoveryCases) {
    const subjectId = `alice:discovery-${example.courseId}`;
    await db
      .prepare(
        "INSERT INTO subject (id,workspace_id,canvas_course_id,display_name,colour,created_at,updated_at) VALUES (?,'alice',?,?,'#a78bfa',?,?)",
      )
      .bind(subjectId, `alice:${example.courseId}`, example.subject, now, now)
      .run();
    await db
      .prepare(
        `INSERT INTO item (id,workspace_id,kind,classification,source_type,display_name,working_status,calendar_sync_state,subject_id,due_at,notes_markdown,canvas_course_id,canvas_assignment_id,canvas_base_url_hash,created_at,updated_at)
      VALUES (?,'alice','work','both',?,?,'not_started','synced',?,?,'My own exam notes',?,?,?,?,?)`,
      )
      .bind(
        example.id,
        example.type,
        example.name,
        subjectId,
        expiry,
        example.type === "canvas" ? `alice:${example.courseId}` : null,
        example.type === "canvas" ? "science-assignment" : null,
        example.type === "canvas"
          ? `alice:${hash("https://canvas.test")}`
          : null,
        now,
        now,
      )
      .run();
  }
  const discoveryIds = discoveryCases.map((example) => example.id);
  const placeholders = discoveryIds.map(() => "?").join(",");
  const beforeDiscovery = await db
    .prepare(`SELECT * FROM item WHERE id IN (${placeholders}) ORDER BY id`)
    .bind(...discoveryIds)
    .all();
  const discoveredCourses = await ok(
    mf.dispatchFetch(
      "https://worker.test/api/canvas-device/notification-courses",
      { headers: { Authorization: `Bearer ${paired.token}` } },
    ),
  );
  assert.ok(
    discoveryCases.every((example) =>
      discoveredCourses.courseIds.includes(example.courseId),
    ),
  );
  const candidates = discoveryCases.map((example) => ({
    courseId: example.courseId,
    source: example.source,
    name: example.document,
    contextTitle: "",
    dueAt: null,
  }));
  assert.equal(
    (
      await deviceRequest("/notification-discovery", paired.token, {
        userId: "bob",
        candidates,
      })
    ).status,
    409,
  );
  const discovered = await ok(
    deviceRequest("/notification-discovery", paired.token, {
      userId: identity.id,
      candidates,
    }),
  );
  assert.equal(discovered.matches.length, 4);
  await ok(
    deviceRequest("/notification-discovery", paired.token, {
      userId: identity.id,
      candidates,
    }),
  );
  assert.deepEqual(
    (
      await db
        .prepare(`SELECT * FROM item WHERE id IN (${placeholders}) ORDER BY id`)
        .bind(...discoveryIds)
        .all()
    ).results,
    beforeDiscovery.results,
    "Matching must preserve manual names, dates, notes, source type and item versions",
  );
  assert.equal(
    (
      await db
        .prepare(
          `SELECT COUNT(*) AS n FROM attachment_link WHERE item_id IN (${placeholders})`,
        )
        .bind(...discoveryIds)
        .first()
    ).n,
    4,
    "Repeated discovery must not duplicate notices",
  );
  assert.equal(
    (
      await db
        .prepare(
          `SELECT COUNT(*) AS n FROM item_history WHERE item_id IN (${placeholders}) AND action='canvas_notification_matched'`,
        )
        .bind(...discoveryIds)
        .first()
    ).n,
    4,
  );
  assert.equal(
    (
      await db
        .prepare(
          "SELECT COUNT(*) AS n FROM attachment_link WHERE workspace_id='bob'",
        )
        .first()
    ).n,
    0,
  );
  for (const match of discovered.matches) {
    const isPage = match.source.kind === "page";
    const metadata = {
      ...match,
      userId: identity.id,
      name: isPage ? "Notification.txt" : "Notification.pdf",
      updatedAt: now,
      mime: isPage ? "text/plain" : "application/pdf",
    };
    assert.equal(
      (await ok(deviceRequest("/attachment-status", paired.token, metadata)))
        .needed,
      true,
    );
    const form = new FormData();
    form.set("metadata", JSON.stringify(metadata));
    form.set(
      "file",
      new File(
        [
          isPage
            ? "Exam date: To be confirmed"
            : "%PDF assessment notification",
        ],
        metadata.name,
        { type: metadata.mime },
      ),
    );
    const request = new Request(
      "https://worker.test/api/canvas-device/attachment-upload",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${paired.token}` },
        body: form,
      },
    );
    await ok(
      mf.dispatchFetch(request.url, {
        method: "POST",
        headers: Object.fromEntries(request.headers),
        body: await request.arrayBuffer(),
      }),
    );
    assert.equal(
      (await ok(deviceRequest("/attachment-status", paired.token, metadata)))
        .needed,
      false,
    );
    const attachment = await db
      .prepare("SELECT id,url FROM attachment_link WHERE item_id=?")
      .bind(match.target.id)
      .first();
    assert.match(attachment.url, /^kv:\/\//);
    const response = await mf.dispatchFetch(
      `https://worker.test/api/attachments/${attachment.id}/file`,
      { headers: { Cookie: "organato_session=alice" } },
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), metadata.mime);
    assert.equal(
      await response.text(),
      isPage ? "Exam date: To be confirmed" : "%PDF assessment notification",
    );
    assert.equal(
      (
        await mf.dispatchFetch(
          `https://worker.test/api/attachments/${attachment.id}/file`,
          { headers: { Cookie: "organato_session=bob" } },
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await ok(
          deviceRequest("/attachment-status", paired.token, {
            ...metadata,
            courseId: "999",
          }),
        )
      ).needed,
      false,
    );
  }
  await db
    .prepare(`DELETE FROM item WHERE id IN (${placeholders})`)
    .bind(...discoveryIds)
    .run();
  for (const example of discoveryCases)
    await db
      .prepare("DELETE FROM subject WHERE id=?")
      .bind(`alice:discovery-${example.courseId}`)
      .run();
  await db
    .prepare(
      "UPDATE item SET display_name='My own title' WHERE workspace_id='alice'",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO field_override (item_id, field_name, override_value_json, origin, created_at, updated_at, workspace_id) SELECT id, 'name', '\"My own title\"', 'organato', ?, ?, 'alice' FROM item WHERE workspace_id='alice'",
    )
    .bind(now, now)
    .run();
  await ok(userRequest("/sync", "alice", {}));
  poll = await ok(deviceRequest("/poll", paired.token));
  assert.equal(
    (
      await deviceRequest("/result", paired.token, {
        ...result,
        commandId: poll.command.id,
        data: { ...data, successfulCourseIds: ["unknown"] },
      })
    ).status,
    400,
  );
  await ok(
    deviceRequest("/result", paired.token, {
      ...result,
      commandId: poll.command.id,
      data: {
        ...data,
        assignments: [],
        partialFailures: [{ courseId: "7", category: "read_failed" }],
        successfulCourseIds: [],
      },
    }),
  );
  assert.equal(
    (
      await db
        .prepare(
          "SELECT missing_sync_count FROM item WHERE workspace_id='alice'",
        )
        .first()
    ).missing_sync_count,
    0,
  );
  await ok(userRequest("/sync", "alice", {}));
  poll = await ok(deviceRequest("/poll", paired.token));
  await ok(
    deviceRequest("/result", paired.token, {
      ...result,
      commandId: poll.command.id,
      data: {
        ...data,
        assignments: [
          { ...data.assignments[0], name: "Teacher updated title" },
        ],
      },
    }),
  );
  const overridden = await db
    .prepare(
      "SELECT display_name, source_name FROM item WHERE workspace_id='alice'",
    )
    .first();
  assert.equal(overridden.display_name, "My own title");
  assert.equal(overridden.source_name, "Teacher updated title");
  const generation = await db
    .prepare(
      "SELECT metadata_json FROM integration_connection WHERE workspace_id='alice' AND provider='canvas'",
    )
    .first();
  for (const fault of ["disconnect", "switch"]) {
    const fenced = await ok(
      mf.dispatchFetch("https://worker.test/__test/import", {
        method: "POST",
        body: JSON.stringify({
          fault,
          data: {
            ...data,
            assignments: [
              { ...data.assignments[0], name: "Stale update must not import" },
            ],
          },
        }),
      }),
    );
    assert.match(fenced.error, /connection changed/);
    assert.ok(
      fenced.queries < 25,
      `Import issued ${fenced.queries} database statements`,
    );
    assert.equal(
      (
        await db
          .prepare("SELECT source_name FROM item WHERE workspace_id='alice'")
          .first()
      ).source_name,
      "Teacher updated title",
    );
    if (fault === "disconnect")
      assert.equal(
        (
          await db
            .prepare(
              "SELECT status FROM integration_connection WHERE workspace_id='alice' AND provider='canvas'",
            )
            .first()
        ).status,
        "disconnected",
      );
    await db
      .prepare(
        "UPDATE integration_connection SET metadata_json=?, status='healthy' WHERE workspace_id='alice' AND provider='canvas'",
      )
      .bind(generation.metadata_json)
      .run();
  }
  await ok(userRequest("/sync", "alice", {}));
  poll = await ok(deviceRequest("/poll", paired.token));
  const missingResult = {
    ...result,
    commandId: poll.command.id,
    data: { ...data, assignments: [] },
  };
  await db
    .prepare(
      "CREATE TRIGGER fail_connector_finish BEFORE UPDATE ON integration_connection WHEN NEW.workspace_id='alice' AND NEW.status='healthy' BEGIN SELECT RAISE(ABORT, 'injected test interruption'); END",
    )
    .run();
  assert.equal(
    (await deviceRequest("/result", paired.token, missingResult)).status,
    503,
  );
  await db.prepare("DROP TRIGGER fail_connector_finish").run();
  await ok(deviceRequest("/result", paired.token, missingResult));
  const retained = await db
    .prepare(
      "SELECT missing_sync_count, archived_at FROM item WHERE workspace_id='alice'",
    )
    .first();
  assert.equal(retained.missing_sync_count, 1);
  assert.equal(retained.archived_at, null);
  if (process.env.CONNECTOR_STRESS === "1") {
    await ok(userRequest("/sync", "alice", {}));
    poll = await ok(deviceRequest("/poll", paired.token));
    const assignments = Array.from({ length: 2000 }, (_, index) => ({
      ...data.assignments[0],
      id: String(12 + index),
      htmlUrl: `https://canvas.test/courses/7/assignments/${12 + index}`,
    }));
    const started = performance.now();
    await ok(
      deviceRequest("/result", paired.token, {
        ...result,
        commandId: poll.command.id,
        data: { ...data, assignments },
      }),
    );
    assert.equal(
      (
        await db
          .prepare("SELECT COUNT(*) AS n FROM item WHERE workspace_id='alice'")
          .first()
      ).n,
      2000,
    );
    console.log(
      `Imported the maximum 2000-assignment payload locally in ${Math.round(performance.now() - started)} ms.`,
    );
    const bulk = await ok(
      mf.dispatchFetch("https://worker.test/__test/import", {
        method: "POST",
        body: JSON.stringify({
          data: {
            ...data,
            assignments: assignments.map((a) => ({
              ...a,
              name: "Bulk update",
            })),
          },
        }),
      }),
    );
    assert.equal(bulk.outcome.updated, 2000);
    assert.ok(
      bulk.queries < 25,
      `Maximum import issued ${bulk.queries} statements`,
    );
    console.log(`Maximum update uses ${bulk.queries} database statements.`);
    await db
      .prepare(
        "DELETE FROM item WHERE workspace_id='alice' AND canvas_assignment_id <> '12'",
      )
      .run();
  }
  await ok(userRequest("/sync", "alice", {}));
  poll = await ok(deviceRequest("/poll", paired.token));
  await ok(
    deviceRequest("/result", paired.token, {
      ...result,
      commandId: poll.command.id,
      identity: { ...identity, id: "another-user" },
    }),
  );
  assert.equal((await ok(userRequest(""))).state, "login_required");
  await ok(userRequest("/disconnect", "alice", {}));
  assert.equal((await deviceRequest("/poll", paired.token)).status, 410);
  assert.equal(
    (await deviceRequest("/result", paired.token, result)).status,
    410,
  );
  assert.equal(
    (
      await db
        .prepare("SELECT COUNT(*) AS n FROM item WHERE workspace_id='alice'")
        .first()
    ).n,
    1,
  );
  assert.equal((await ok(userRequest(""))).paired, false);
  assert.equal((await ok(userRequest(""))).erasurePending, true);
  await ok(deviceRequest("/erased", paired.token));
  assert.equal((await ok(userRequest(""))).erasurePending, false);
  const replacementCode = await ok(userRequest("/pair", "alice", {}));
  const replacement = await ok(
    deviceRequest("/pair", "", {
      code: replacementCode.code,
      name: "Replacement Pi",
    }),
  );
  const namespace = await mf.getDurableObjectNamespace("CANVAS_CONNECTOR");
  const stale = await namespace
    .get(namespace.idFromName("alice"))
    .fetch("https://connector/poll", {
      method: "POST",
      headers: { "X-Connector-Key": hash(paired.token) },
    });
  assert.equal(stale.status, 410);
  assert.equal(
    (await ok(deviceRequest("/poll", replacement.token))).command,
    null,
  );
  await ok(userRequest("/login", "alice", {}));
  const logoutPoll = await ok(deviceRequest("/poll", replacement.token));
  await ok(
    deviceRequest("/result", replacement.token, {
      commandId: logoutPoll.command.id,
      status: "login_ready",
    }),
  );
  const logoutDeviceResponse = await mf.dispatchFetch(
    `https://worker.test/api/canvas-device/socket?sessionId=${logoutPoll.loginSession.id}`,
    {
      headers: {
        Authorization: `Bearer ${replacement.token}`,
        Upgrade: "websocket",
      },
    },
  );
  assert.equal(logoutDeviceResponse.status, 101);
  logoutDeviceResponse.webSocket.accept();
  const logoutView = await ok(userRequest("/view", "alice", {}));
  const logoutSocketResponse = await mf.dispatchFetch(
    logoutView.url.replace("wss:", "https:"),
    { headers: { Origin: "https://organato.test", Upgrade: "websocket" } },
  );
  assert.equal(logoutSocketResponse.status, 101);
  logoutSocketResponse.webSocket.accept();
  await ok(
    mf.dispatchFetch("https://worker.test/api/auth/logout", {
      method: "POST",
      headers: {
        Cookie: "organato_session=alice",
        Origin: "https://organato.test",
        "X-CSRF-Token": "csrf",
        "Content-Type": "application/json",
      },
      body: "{}",
    }),
  );
  const loggedOut = await namespace
    .get(namespace.idFromName("alice"))
    .fetch("https://connector/status")
    .then((r) => r.json());
  assert.equal(loggedOut.loginExpiresAt, null);
  let forwardedAfterLogout = false;
  logoutDeviceResponse.webSocket.addEventListener("message", (event) => {
    if (typeof event.data !== "string") forwardedAfterLogout = true;
  });
  logoutSocketResponse.webSocket.send(new Uint8Array([8, 9]).buffer);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(
    forwardedAfterLogout,
    false,
    "Logout must end remote browser input",
  );
  logoutSocketResponse.webSocket.close();
  logoutDeviceResponse.webSocket.close();
  assert.equal((await userRequest("")).status, 401);
  console.log(
    "PASS: real Worker + D1 + Durable Object pairing, CSRF session access, one-use view ticket, RFB binary relay, identity confirmation, import, repeated delivery, tenant isolation, partial sync, override preservation, injected import failure/retry, identity change, and revoke.",
  );
} finally {
  await mf?.dispose();
  await rm(directory, { recursive: true, force: true });
}
