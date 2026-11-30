/* global URL, fetch, AbortSignal, TextEncoder */
import { assignmentNotificationFiles } from "./notification-files.mjs";

export async function notificationDiscoveryInPage({ origin, courseIds }) {
  const get = async (path) => {
    const url = new URL(path, origin);
    if (url.origin !== origin || url.username || url.password)
      throw new Error("Unexpected Canvas resource origin");
    const response = await fetch(url.href, {
      credentials: "include",
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
    if (response.status === 429 || response.status >= 500)
      throw new Error("Canvas course discovery temporarily unavailable");
    if (!response.ok) return null;
    const text = await response.text();
    if (new TextEncoder().encode(text).length > 3_000_000)
      throw new Error("Canvas resource exceeded the response limit");
    return { value: JSON.parse(text), link: response.headers.get("link") };
  };
  const list = async (path) => {
    const rows = [];
    let next = path;
    for (let page = 0; page < 5 && next; page++) {
      const result = await get(next);
      if (!result || !Array.isArray(result.value)) break;
      rows.push(...result.value);
      next = result.link?.match(/<([^>]+)>;\s*rel="next"/)?.[1];
    }
    return rows;
  };
  const courses = [];
  for (const id of courseIds) {
    if (!/^\d+$/.test(id)) throw new Error("Invalid Canvas course");
    const assignments = await list(
      `/api/v1/courses/${id}/assignments?override_assignment_dates=true&per_page=100`,
    );
    const files = await list(
      `/api/v1/courses/${id}/files?search_term=notifi&per_page=100&sort=updated_at&order=desc`,
    );
    const pages = await list(`/api/v1/courses/${id}/pages?per_page=100`);
    const modules = await list(
      `/api/v1/courses/${id}/modules?include[]=items&per_page=100`,
    );
    const pageSlugs = new Set(
      pages
        .filter(
          (p) =>
            p.published !== false && /notificat|assess|exam/i.test(p.title),
        )
        .map((p) => p.url),
    );
    for (const module of modules) {
      const items =
        module.items_count > (module.items?.length ?? 0)
          ? await list(
              `/api/v1/courses/${id}/modules/${module.id}/items?per_page=100`,
            )
          : (module.items ?? []);
      for (const item of items)
        if (item.type === "Page" && /notificat|assess|exam/i.test(item.title))
          pageSlugs.add(item.page_url);
    }
    const documents = [];
    for (const slug of [...pageSlugs].slice(0, 30)) {
      if (typeof slug !== "string" || !slug || /[/?#]/.test(slug)) continue;
      const page = await get(
        `/api/v1/courses/${id}/pages/${encodeURIComponent(slug)}`,
      );
      if (page?.value?.published !== false && page?.value?.page_id)
        documents.push(page.value);
    }
    courses.push({
      id,
      assignments: assignments
        .filter((a) => a.published !== false)
        .map((a) => ({
          id: String(a.id),
          name: a.name,
          dueAt: a.due_at ?? null,
          description: typeof a.description === "string" ? a.description : "",
        })),
      files: files.map((f) => ({
        id: String(f.id),
        name: f.display_name || f.filename,
      })),
      pages: documents.map((p) => ({
        id: String(p.page_id),
        slug: p.url,
        title: p.title,
        body: p.body ?? "",
      })),
    });
  }
  return courses;
}

export function notificationCandidates(courses, origin) {
  const candidates = [];
  const supported = (name) => /\.(?:pdf|docx?|txt|png|jpe?g)$/i.test(name);
  const notice = (name) => /notification|assessment notice/i.test(name);
  for (const course of courses) {
    for (const file of course.files) {
      if (typeof file.name !== "string" || !/^\d+$/.test(file.id)) continue;
      if (notice(file.name) && supported(file.name))
        candidates.push({
          courseId: course.id,
          source: { kind: "file", id: file.id },
          name: file.name,
          contextTitle: "",
          dueAt: null,
        });
    }
    for (const assignment of course.assignments) {
      if (
        typeof assignment.name !== "string" ||
        !assignment.name ||
        assignment.name.length > 1000 ||
        (assignment.dueAt !== null &&
          !Number.isFinite(Date.parse(assignment.dueAt)))
      )
        continue;
      for (const file of assignmentNotificationFiles(
        assignment.description,
        origin,
      )) {
        if (notice(`${file.name} ${assignment.name}`))
          candidates.push({
            courseId: course.id,
            source: { kind: "file", id: file.id },
            name: file.name,
            contextTitle: assignment.name,
            dueAt: assignment.dueAt,
          });
      }
    }
    for (const page of course.pages) {
      if (
        typeof page.title !== "string" ||
        !page.title ||
        page.title.length > 1000 ||
        typeof page.slug !== "string" ||
        !page.slug ||
        !/^\d+$/.test(page.id)
      )
        continue;
      const files = assignmentNotificationFiles(page.body, origin).filter(
        (file) => notice(file.name),
      );
      for (const file of files)
        candidates.push({
          courseId: course.id,
          source: { kind: "file", id: file.id },
          name: file.name,
          contextTitle: page.title,
          dueAt: null,
        });
      if (!files.length && notice(page.title))
        candidates.push({
          courseId: course.id,
          source: { kind: "page", id: page.id, slug: page.slug },
          name: page.title,
          contextTitle: page.title,
          dueAt: null,
        });
    }
  }
  if (candidates.length > 1500)
    throw new Error("Too many notification candidates");
  return candidates;
}

export function notificationPageText(html) {
  return String(html)
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<(?:br|hr)\b[^>]*>/gi, "\n")
    .replace(/<\/(?:p|div|h[1-6]|tr|li|ul|ol|table|section)>/gi, "\n")
    .replace(/<\/(?:td|th)>/gi, "  ")
    .replace(/<li\b[^>]*>/gi, "- ")
    .replace(/<[^>]*>/g, "")
    .replace(
      /&(?:nbsp|amp|lt|gt|quot|apos|ndash|mdash);/g,
      (entity) =>
        ({
          "&nbsp;": " ",
          "&amp;": "&",
          "&lt;": "<",
          "&gt;": ">",
          "&quot;": '"',
          "&apos;": "'",
          "&ndash;": "–",
          "&mdash;": "—",
        })[entity],
    )
    .replace(/&#(x[\da-f]+|\d+);/gi, (entity, number) => {
      try {
        return String.fromCodePoint(
          number[0].toLowerCase() === "x"
            ? parseInt(number.slice(1), 16)
            : Number(number),
        );
      } catch {
        return entity;
      }
    })
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
