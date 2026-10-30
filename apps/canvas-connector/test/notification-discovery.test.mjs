/* global Response, URL */
import assert from "node:assert/strict";
import test from "node:test";
import {
  notificationCandidates,
  notificationDiscoveryInPage,
  notificationPageText,
} from "../src/notification-discovery.mjs";
import { CanvasBrowserAdapter } from "../src/canvas-browser.mjs";
import { ConnectorService } from "../src/service.mjs";
const origin = "https://school.instructure.com";

test("discovers undated assignment notices and module pages when Files and Pages indexes are unavailable", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (value) => {
    const url = new URL(value);
    if (url.pathname.endsWith("/assignments"))
      return Response.json([
        {
          id: 12,
          name: "2026 Year 9 Commerce yearly exam notification",
          due_at: null,
          published: true,
          description:
            '<a href="/courses/8/files/501">2026 Year 9 Commerce yearly exam notification.docx</a>',
        },
      ]);
    if (url.pathname.endsWith("/modules"))
      return Response.json([
        {
          id: 1,
          items_count: 1,
          items: [
            {
              type: "Page",
              title: "Year 9 Final Examination Notification",
              page_url: "final-exam-notification",
            },
          ],
        },
      ]);
    if (url.pathname.endsWith("/pages/final-exam-notification"))
      return Response.json({
        page_id: 555,
        url: "final-exam-notification",
        title: "Year 9 Final Examination Notification",
        published: true,
        body: "<h1>ASSESSMENT NOTIFICATION</h1><p>Exam date: To be confirmed</p>",
      });
    return new Response(null, { status: 403 });
  };
  try {
    const courses = await notificationDiscoveryInPage({
      origin,
      courseIds: ["8"],
    });
    const candidates = notificationCandidates(courses, origin);
    assert.equal(candidates.length, 2);
    assert.deepEqual(candidates[0].source, { kind: "file", id: "501" });
    assert.equal(candidates[0].dueAt, null);
    assert.deepEqual(candidates[1].source, {
      kind: "page",
      id: "555",
      slug: "final-exam-notification",
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("inline notices become readable text without scripts and preserve the source date wording", async () => {
  const text = notificationPageText(
    "<h2>Notification</h2><table><tr><th>Date</th><td>To be confirmed</td></tr></table><p>Weighting: 30% &amp; 40 marks</p><script>danger()</script>",
  );
  assert.match(text, /Date To be confirmed/);
  assert.match(text, /30% & 40 marks/);
  assert.doesNotMatch(text, /danger|<table>/);
  const adapter = new CanvasBrowserAdapter({
    canvasBaseUrl: origin,
    profileDir: "/tmp/organato-page-test",
  });
  adapter.ensureCanvasOrigin = async () => {};
  adapter.evaluateWithTimeout = async () => ({
    id: "555",
    title: "Final Examination Notification",
    published: true,
    body: "<p>Exam date: To be confirmed</p>",
    updatedAt: "2026-10-30T00:00:00Z",
  });
  const file = await adapter.readNotificationPage(
    { kind: "page", id: "555", slug: "final-exam-notification" },
    "8",
  );
  assert.equal(file.mime, "text/plain");
  assert.match(file.name, /\.txt$/);
  assert.match(
    file.text,
    /Source: https:\/\/school.instructure.com\/courses\/8\/pages\/final-exam-notification/,
  );
  assert.match(file.text, /Exam date: To be confirmed/);
  await assert.rejects(
    adapter.readNotificationPage(
      { kind: "page", id: "999", slug: "final-exam-notification" },
      "8",
    ),
  );
  await assert.rejects(
    adapter.readNotificationPage(
      { kind: "page", id: "555", slug: "../../private" },
      "8",
    ),
  );
});

test("manual work can receive a discovered notice even when the assignment result has no direct files", async () => {
  const uploaded = [];
  const job = {
    target: { kind: "item", id: "manual-exam" },
    source: { kind: "page", id: "555", slug: "final-exam-notification" },
    courseId: "8",
  };
  const service = new ConnectorService({
    browser: {
      readIdentity: async () => ({ id: "42" }),
      discoverNotificationCandidates: async () => [
        {
          courseId: "8",
          source: job.source,
          name: "Final Examination Notification",
          contextTitle: "",
          dueAt: null,
        },
      ],
      readNotificationPage: async () => ({
        name: "Final Examination Notification.txt",
        mime: "text/plain",
        updatedAt: "2026-10-30T00:00:00Z",
        text: "Actual notification text",
      }),
    },
    client: {
      request: async (path, options) => {
        if (path.endsWith("notification-courses"))
          return Response.json({ courseIds: ["8"] });
        if (path.endsWith("notification-discovery")) {
          assert.equal(options.body.userId, "42");
          return Response.json({ matches: [job] });
        }
        if (path.endsWith("attachment-status")) {
          assert.deepEqual(options.body.target, job.target);
          return Response.json({ needed: true });
        }
        if (path.endsWith("attachment-upload")) {
          uploaded.push(options.body);
          return Response.json({ ok: true });
        }
        throw new Error("Unexpected request");
      },
    },
  });
  await service.syncNotificationFiles({
    identity: { id: "42" },
    data: { assignments: [] },
  });
  assert.equal(uploaded.length, 1);
  assert.equal(
    await uploaded[0].get("file").text(),
    "Actual notification text",
  );
});
