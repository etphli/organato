import { z } from "zod";
import { localDateKey } from "@organato/domain";

const id = z.string().regex(/^\d+$/).max(100);
export const notificationSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("file"), id }).strict(),
  z
    .object({
      kind: z.literal("page"),
      id,
      slug: z
        .string()
        .min(1)
        .max(1000)
        .regex(/^[^/?#]+$/),
    })
    .strict(),
]);
export const notificationCandidateSchema = z
  .object({
    courseId: id,
    source: notificationSourceSchema,
    name: z.string().min(1).max(1000),
    contextTitle: z.string().max(1000),
    dueAt: z.string().datetime({ offset: true }).nullable(),
  })
  .strict();
export type NotificationCandidate = z.infer<typeof notificationCandidateSchema>;
export interface NotificationTarget {
  id: string;
  name: string;
  courseId: string;
  subjectName: string;
  dueAt: string | null;
  dueDateLocal: string | null;
  assignmentId: string | null;
}

function words(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
function grade(value: string): number | null {
  const match =
    /\b(?:year|yr|y)\s*0?(\d{1,2})\b/i.exec(value) ??
    /^0?(\d{1,2})\s/.exec(value);
  return match ? Number(match[1]) : null;
}
function assessment(
  value: string,
): { kind: "checkpoint" | "task"; number: string } | null {
  const checkpoint = /\bcheckpoint\s*(\d+)\b/.exec(value);
  if (checkpoint?.[1]) return { kind: "checkpoint", number: checkpoint[1] };
  const task = /\b(?:assessment(?: task)?|task|at|pou)\s*(\d+)\b/.exec(value);
  return task?.[1] ? { kind: "task", number: task[1] } : null;
}
function yearlyExam(value: string): boolean {
  return (
    /\b(yearly|annual|final|end of year)\b/.test(value) &&
    /\bexam(?:ination)?s?\b/.test(value)
  );
}

export function matchNotification(
  target: NotificationTarget,
  candidates: NotificationCandidate[],
  timezone = "Australia/Sydney",
): NotificationCandidate | null {
  const targetName = words(target.name);
  const targetAssessment = assessment(targetName);
  const targetYearly = yearlyExam(targetName);
  if (!targetYearly && !targetAssessment) return null;
  const targetGrade = grade(target.name) ?? grade(target.subjectName);
  const date =
    target.dueDateLocal ??
    (target.dueAt ? localDateKey(new Date(target.dueAt), timezone) : null);
  const year =
    date?.slice(0, 4) ?? target.subjectName.match(/\b20\d{2}\b/)?.[0];
  const sourceKey = (candidate: NotificationCandidate) =>
    `${candidate.source.kind}:${candidate.source.id}`;
  const datedSources = new Set(
    candidates
      .filter(
        (candidate) =>
          candidate.courseId === target.courseId && candidate.dueAt,
      )
      .map(sourceKey),
  );
  const matches = new Map<string, NotificationCandidate>();
  for (const candidate of candidates) {
    if (candidate.courseId !== target.courseId) continue;
    const key = sourceKey(candidate);
    if (!candidate.dueAt && datedSources.has(key)) continue;
    const title = words(`${candidate.name} ${candidate.contextTitle}`);
    if (!/\bnotification\b|\bassessment notice\b/.test(title)) continue;
    if (
      /\b(past paper|practice|sample|marking criteria|answer|solution|revision|study guide|scaffold)\b/.test(
        title,
      )
    )
      continue;
    const candidateGrade =
      grade(candidate.name) ?? grade(candidate.contextTitle);
    if (
      targetGrade !== null &&
      candidateGrade !== null &&
      targetGrade !== candidateGrade
    )
      continue;
    const years =
      `${candidate.name} ${candidate.contextTitle}`.match(/\b20\d{2}\b/g) ?? [];
    const shortYear = /^(\d{2})[_-]\d+/.exec(candidate.name)?.[1];
    if (
      year &&
      (years.some((candidateYear) => candidateYear !== year) ||
        (shortYear && shortYear !== year.slice(2)))
    )
      continue;
    if (
      date &&
      candidate.dueAt &&
      localDateKey(new Date(candidate.dueAt), timezone) !== date
    )
      continue;
    const fileAssessment = assessment(words(candidate.name));
    const contextAssessment = assessment(words(candidate.contextTitle));
    if (
      fileAssessment &&
      contextAssessment &&
      fileAssessment.kind === contextAssessment.kind &&
      fileAssessment.number !== contextAssessment.number
    )
      continue;
    if (targetYearly) {
      if (!yearlyExam(title)) continue;
      const candidateAssessment = assessment(title);
      if (
        targetAssessment &&
        candidateAssessment &&
        targetAssessment.kind === candidateAssessment.kind &&
        targetAssessment.number !== candidateAssessment.number
      )
        continue;
    } else {
      const candidateAssessment = assessment(title);
      if (
        !candidateAssessment ||
        !targetAssessment ||
        candidateAssessment.kind !== targetAssessment.kind ||
        candidateAssessment.number !== targetAssessment.number
      )
        continue;
    }
    if (!matches.has(key)) matches.set(key, candidate);
  }
  return matches.size === 1 ? (matches.values().next().value ?? null) : null;
}
