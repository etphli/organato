/* global Response, Buffer, URL, DOMException */
import assert from "node:assert/strict";
import test from "node:test";
import {
  assignmentNotificationFiles,
  downloadNotificationFile,
  isCanvasFileDestination,
  MAX_NOTIFICATION_BYTES,
} from "../src/notification-files.mjs";
import { ConnectorService } from "../src/service.mjs";
import { DeviceClient } from "../src/client.mjs";
import { CanvasBrowserError } from "../src/canvas-browser.mjs";
const origin = "https://school.instructure.com";

test("finds notification documents, deduplicates Canvas links and rejects unrelated URLs", () => {
  const html = `<p><a href="/courses/7/files/99/download?download_frd=1" data-api-endpoint="${origin}/api/v1/courses/7/files/99">Assessment <span>notification.pdf</span></a>
  <a href='/files/99'>duplicate</a><a href='/files/100'>Rubric &amp; criteria.docx</a>
  <a href='https://evil.test/files/101'>external</a><a href='https://user@school.instructure.com/files/102'>credentials</a><a href='/files/103fake'>bad</a></p>`;
  assert.deepEqual(assignmentNotificationFiles(html, origin), [
    { id: "99", name: "Assessment notification.pdf" },
    { id: "100", name: "Rubric & criteria.docx" },
  ]);
  assert.deepEqual(assignmentNotificationFiles(null, origin), []);
});

test("file downloads validate every redirect and only send Canvas cookies to Canvas", async () => {
  const requests = [];
  const result = await downloadNotificationFile({
    url: `${origin}/files/99/download`,
    canvasOrigin: origin,
    cookie: "session=private",
    checkOrigin: async () => {},
    fetcher: async (url, options) => {
      requests.push({ url, options });
      return requests.length === 1
        ? new Response(null, {
            status: 302,
            headers: {
              location:
                "https://inst-fs-syd-prod.inscloudgate.net/files/99?token=example",
            },
          })
        : new Response("%PDF notification");
    },
  });
  assert.equal(result.toString(), "%PDF notification");
  assert.equal(requests[0].options.headers.Cookie, "session=private");
  assert.equal(requests[1].options.headers.Cookie, undefined);
  await assert.rejects(
    downloadNotificationFile({
      url: `${origin}/files/99/download`,
      canvasOrigin: origin,
      cookie: "secret",
      checkOrigin: async () => {},
      fetcher: async () =>
        new Response(null, {
          status: 302,
          headers: { location: "https://127.0.0.1/private" },
        }),
    }),
    /Untrusted/,
  );
  for (const url of [
    "http://school.instructure.com/file",
    "https://school.instructure.com:8443/file",
    "https://evilinscloudgate.net/file",
    "https://user:secret@school.instructure.com/file",
  ])
    assert.equal(isCanvasFileDestination(url, origin), false);
});

test("file download enforces size even when the server omits Content-Length", async () => {
  await assert.rejects(
    downloadNotificationFile({
      url: `${origin}/files/99/download`,
      canvasOrigin: origin,
      cookie: "",
      checkOrigin: async () => {},
      fetcher: async () =>
        new Response(Buffer.alloc(MAX_NOTIFICATION_BYTES + 1)),
    }),
    /exceeds/,
  );
});

test("file retries survive a failed download and upload while commands keep polling", async () => {
  let result = {
    commandId: "sync-command",
    result: {
      status: "sync",
      identity: { id: "42" },
      data: {
        assignments: [
          { id: "9", courseId: "7", notificationFiles: [{ id: "99" }] },
        ],
      },
    },
  };
  let notifications = null;
  let now = Date.now();
  let polls = 0;
  let resultPosts = 0;
  let downloads = 0;
  let uploads = 0;
  let login = false;
  const state = {
    loadPending: async () => result,
    clearPending: async () => {
      result = null;
    },
    savePendingNotifications: async (commandId, pending) => {
      notifications = { commandId, result: pending };
    },
    loadPendingNotifications: async () => notifications,
    clearPendingNotifications: async () => {
      notifications = null;
    },
  };
  const client = new DeviceClient({
    apiBase: "https://api.example.org",
    token: "a".repeat(64),
    state,
    fetcher: async (url) => {
      switch (new URL(url).pathname) {
        case "/api/canvas-device/result":
          resultPosts++;
          return Response.json({ ok: true });
        case "/api/canvas-device/notification-courses":
          return Response.json({ courseIds: [] });
        case "/api/canvas-device/attachment-status":
          return Response.json({ needed: true });
        case "/api/canvas-device/attachment-upload":
          return Response.json(
            { ok: ++uploads > 1 },
            { status: uploads === 1 ? 409 : 200 },
          );
        default:
          throw new Error("Unexpected request");
      }
    },
  });
  client.poll = async () => {
    polls++;
    return { command: null, loginSession: login ? { id: "session" } : null };
  };
  const service = new ConnectorService({
    state,
    client,
    relay: { update: async () => {} },
    now: () => now,
    browser: {
      readIdentity: async () => ({ id: "42" }),
      readNotificationFile: async () => ({
        name: "Notification.pdf",
        mime: "application/pdf",
        updatedAt: "2026-10-30T00:00:00Z",
      }),
      downloadNotification: async () => {
        if (++downloads === 1)
          throw new DOMException("Timed out", "TimeoutError");
        return Buffer.from("%PDF notice");
      },
    },
  });
  await service.runOnce();
  assert.equal(result, null);
  assert.equal(downloads, 1);
  assert.ok(notifications);
  login = true;
  now += 15_000;
  await service.runOnce();
  assert.equal(downloads, 1);
  login = false;
  await service.runOnce();
  assert.ok(notifications);
  assert.equal(uploads, 1);
  now += 30_000;
  await service.runOnce();
  assert.equal(notifications, null);
  assert.equal(uploads, 2);
  assert.equal(resultPosts, 1);
  assert.equal(polls, 4);
});

test("service skips unchanged files and copies changed notifications with multipart upload", async () => {
  const uploads = [];
  let downloaded = 0;
  const service = new ConnectorService({
    browser: {
      readIdentity: async () => ({ id: "42" }),
      readNotificationFile: async (id) => ({
        id,
        name: "Notification.pdf",
        mime: "application/pdf",
        updatedAt: "2026-10-30T00:00:00Z",
      }),
      downloadNotification: async () => {
        downloaded++;
        return Buffer.from("%PDF document");
      },
    },
    client: {
      request: async (path, options) => {
        if (path.endsWith("notification-courses"))
          return Response.json({ courseIds: [] });
        if (path.endsWith("attachment-status"))
          return Response.json({ needed: options.body.source.id === "2" });
        uploads.push(options.body);
        return Response.json({ ok: true });
      },
    },
  });
  await service.syncNotificationFiles({
    identity: { id: "42" },
    data: {
      assignments: [
        {
          id: "12",
          courseId: "7",
          notificationFiles: [{ id: "1" }, { id: "2" }],
        },
      ],
    },
  });
  assert.equal(downloaded, 1);
  assert.equal(uploads.length, 1);
  assert.equal(await uploads[0].get("file").text(), "%PDF document");
  assert.equal(JSON.parse(uploads[0].get("metadata")).source.id, "2");
});

test("device token rotation recovers after a lost acknowledgement without exposing the token", async () => {
  const fs = await import("node:fs/promises");
  const os = await import("node:os");
  const path = await import("node:path");
  const { createHash } = await import("node:crypto");
  const { DurableState } = await import("../src/state.mjs");
  const { rotateDeviceToken } = await import("../bin/rotate-token.mjs");
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "organato-rotate-test-"),
  );
  try {
    const state = new DurableState(directory);
    await state.init();
    const oldToken = "a".repeat(64);
    await state.saveCredential({
      token: oldToken,
      apiBase: "https://api.example.org",
      canvasBaseUrl: origin,
      workspaceId: "alice",
      pairedAt: new Date().toISOString(),
    });
    const hash = (value) =>
      createHash("sha256").update(value).digest("base64url");
    let accepted = hash(oldToken);
    const fetcher = async (url, options) => {
      if (url.endsWith("/rotate-token")) {
        accepted = JSON.parse(options.body).newTokenHash;
        throw new Error("Acknowledgement lost");
      }
      return Response.json(
        { ok: true },
        {
          status:
            hash(options.headers.Authorization.slice(7)) === accepted
              ? 200
              : 410,
        },
      );
    };
    assert.deepEqual(await rotateDeviceToken({ state, fetcher }), {
      rotated: true,
    });
    const current = await state.loadCredential();
    assert.notEqual(current.token, oldToken);
    assert.equal(hash(current.token), accepted);
    assert.equal(current.workspaceId, "alice");
    assert.equal((await fs.stat(state.credentialFile)).mode & 0o777, 0o600);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("expired Canvas login during file copy does not prevent polling for a fresh sign-in", async () => {
  const service = new ConnectorService({
    browser: {
      readIdentity: async () => {
        throw new CanvasBrowserError("login_required");
      },
    },
  });
  await assert.rejects(
    service.syncNotificationFiles({
      identity: { id: "42" },
      data: { assignments: [{ notificationFiles: [{ id: "99" }] }] },
    }),
    /login_required/,
  );
});

test("Canvas regional login is navigable and browser chrome cannot become the sign-in tab", async () => {
  const { DestinationPolicy } = await import("../src/protocol.mjs");
  const { CanvasBrowserAdapter } = await import("../src/canvas-browser.mjs");
  const regional =
    "https://fc63458d-dae7-4444-9cbe-912a1c3529e1.syd.login.instructure.com";
  const policy = new DestinationPolicy({ canvasBaseUrl: origin });
  assert.equal(policy.isNavigationAllowed(regional), true);
  assert.equal(policy.isWriteAllowed(regional, "POST"), true);
  assert.equal(
    policy.isNavigationAllowed("https://fonts.googleapis.com"),
    false,
  );
  const adapter = new CanvasBrowserAdapter({
    canvasBaseUrl: origin,
    profileDir: "/tmp/organato-test-profile",
  });
  const blank = { url: () => "about:blank" };
  assert.equal(
    adapter.preferredPage([
      { url: () => "chrome://omnibox-popup.top-chrome/" },
      blank,
      { url: () => "chrome://omnibox-popup.top-chrome/omnibox_popup_aim.html" },
    ]),
    blank,
  );
});

test("every verified sign-in origin permits navigation and authentication requests", async () => {
  const { CANVAS_SIGN_IN_ORIGINS, DEFAULT_SSO_ALLOWLIST, DestinationPolicy } =
    await import("../src/protocol.mjs");
  const policy = new DestinationPolicy({ canvasBaseUrl: origin });
  assert.ok(CANVAS_SIGN_IN_ORIGINS.includes("https://sso.canvaslms.com"));
  for (const host of CANVAS_SIGN_IN_ORIGINS) {
    assert.ok(DEFAULT_SSO_ALLOWLIST.includes(host));
    assert.equal(policy.isNavigationAllowed(host), true);
    assert.equal(policy.isWriteAllowed(host, "POST"), true);
    assert.equal(
      policy.isNavigationAllowed(host.replace("https:", "http:")),
      false,
    );
  }
  assert.equal(
    policy.isNavigationAllowed("https://sso.canvaslms.com.evil.test"),
    false,
  );
});

test("assignment-linked files hidden from the Canvas file list remain downloadable when unlocked", async () => {
  const { CanvasBrowserAdapter } = await import("../src/canvas-browser.mjs");
  const adapter = new CanvasBrowserAdapter({
    canvasBaseUrl: origin,
    profileDir: "/tmp/organato-file-metadata-test",
  });
  adapter.ensureCanvasOrigin = async () => {};
  let locked = false;
  adapter.evaluateWithTimeout = async (callback, argument) => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      Response.json({
        id: 99,
        display_name: "Notification.pdf",
        url: `${origin}/files/99/download`,
        updated_at: "2026-10-30T00:00:00Z",
        size: 100,
        "content-type": "application/pdf",
        hidden_for_user: true,
        locked_for_user: locked,
      });
    try {
      return await callback(argument);
    } finally {
      globalThis.fetch = originalFetch;
    }
  };
  assert.equal(
    (await adapter.readNotificationFile("99")).name,
    "Notification.pdf",
  );
  locked = true;
  await assert.rejects(adapter.readNotificationFile("99"));
});
