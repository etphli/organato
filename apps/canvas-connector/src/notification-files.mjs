/* global URL, AbortSignal, Buffer */
import {
  assertPublicOriginResolution,
  isSafeDestinationUrl,
} from "./protocol.mjs";

export const MAX_NOTIFICATION_BYTES = 10_000_000;

export class NotificationRequestError extends Error {
  constructor(status) {
    super(`Notification request failed (${status})`);
    this.status = status;
  }
}

export function assignmentNotificationFiles(html, origin) {
  if (typeof html !== "string") return [];
  const files = new Map();
  for (const anchor of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)) {
    for (const attribute of anchor[1].matchAll(
      /\b(?:href|data-api-endpoint)\s*=\s*(["'])(.*?)\1/gi,
    )) {
      let url;
      try {
        url = new URL(attribute[2].replace(/&amp;/g, "&"), origin);
      } catch {
        continue;
      }
      if (url.origin !== origin || url.username || url.password) continue;
      const match =
        /^\/(?:api\/v1\/)?(?:courses\/\d+\/)?files\/(\d+)(?:\/|$)/.exec(
          url.pathname,
        );
      if (!match || files.has(match[1])) continue;
      const name = anchor[2]
        .replace(/<[^>]*>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/\s+/g, " ")
        .trim();
      files.set(match[1], {
        id: match[1],
        name: (name || `Notification ${match[1]}`).slice(0, 500),
      });
    }
  }
  return [...files.values()].slice(0, 40);
}

export function isCanvasFileDestination(value, canvasOrigin) {
  if (!isSafeDestinationUrl(value)) return false;
  const url = new URL(value);
  if (url.port) return false;
  return (
    url.origin === canvasOrigin ||
    [
      ".instructure.com",
      ".instructureusercontent.com",
      ".canvas-user-content.com",
      ".inscloudgate.net",
    ].some((suffix) => url.hostname.endsWith(suffix))
  );
}

export async function downloadNotificationFile({
  url,
  canvasOrigin,
  cookie,
  fetcher = globalThis.fetch,
  checkOrigin = assertPublicOriginResolution,
}) {
  for (let redirects = 0; redirects < 6; redirects++) {
    if (!isCanvasFileDestination(url, canvasOrigin))
      throw new Error("Untrusted file destination");
    const target = new URL(url);
    await checkOrigin(target.origin);
    const response = await fetcher(target.href, {
      redirect: "manual",
      signal: AbortSignal.timeout(60_000),
      headers:
        target.origin === canvasOrigin
          ? { Cookie: cookie, Accept: "*/*" }
          : { Accept: "*/*" },
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) throw new Error("Missing file redirect");
      url = new URL(location, target).href;
      continue;
    }
    if (!response.ok) throw new NotificationRequestError(response.status);
    if (
      Number(response.headers.get("content-length")) > MAX_NOTIFICATION_BYTES
    ) {
      await response.body?.cancel();
      throw new Error("Notification file exceeds 10 MB");
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body ?? []) {
      size += chunk.byteLength;
      if (size > MAX_NOTIFICATION_BYTES) {
        throw new Error("Notification file exceeds 10 MB");
      }
      chunks.push(chunk);
    }
    if (!size) throw new Error("Empty notification file");
    return Buffer.concat(chunks);
  }
  throw new Error("Too many file redirects");
}
