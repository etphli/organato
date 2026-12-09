import { format } from "date-fns";
import { ChevronRight, Flag, X } from "lucide-react";
import { useId, useRef, useState, type RefObject } from "react";
import { Link } from "react-router-dom";
import {
  itemDeadline,
  localDateKey,
  type OrganatoItem,
} from "@organato/domain/core";
import { createItemTextMatcher, itemKindLabel } from "../lib/itemDisplay";
import { SubjectDot } from "../components/SubjectDot";
import { useOrganatoActions, useOrganatoData } from "../state/OrganatoProvider";
import { dateFromKey } from "./calendar/model";
import type { HomeDeadline } from "./homeDeadlines";

export function HomeDeadlineList({
  deadlines,
  kind,
  previewSize,
  reviewLink,
  note,
  missedToday = 0,
  showHeading = true,
  pageHeading,
}: {
  deadlines: HomeDeadline[];
  kind: "today" | "overdue" | "next";
  previewSize?: number;
  reviewLink?: string;
  note?: string | undefined;
  missedToday?: number;
  showHeading?: boolean;
  pageHeading: RefObject<HTMLHeadingElement | null>;
}) {
  const { settings, subjectsById } = useOrganatoData();
  const { dispatch } = useOrganatoActions();
  const [itemType, setItemType] = useState<"all" | OrganatoItem["kind"]>("all");
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const headingId = useId();
  const fullList = previewSize === undefined;
  const review =
    reviewLink && previewSize !== undefined && deadlines.length > previewSize;
  const reviewLabel = `See all ${deadlines.length} ${kind === "overdue" ? "overdue items" : "items still due today"}`;
  const title =
    kind === "today" ? "Today" : kind === "next" ? "Next due" : "Overdue";
  const showExactTime = kind !== "overdue" && !fullList;
  const section = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const mixedTypes =
    deadlines.some(({ item }) => item.kind === "todo") &&
    deadlines.some(({ item }) => item.kind === "work");
  const showType = kind === "next" || fullList || mixedTypes;
  const matches = createItemTextMatcher(query);
  const visible = fullList
    ? deadlines.filter(
        ({ item }) =>
          (itemType === "all" || item.kind === itemType) &&
          matches(
            item.displayName,
            subjectsById.get(item.subjectId ?? "")?.displayName,
          ),
      )
    : deadlines.slice(0, previewSize);
  const urgentOutsidePreview =
    kind === "today" && !fullList
      ? deadlines
          .slice(previewSize)
          .find(({ item }) => item.priority === "urgent")
      : undefined;
  const urgentChoice = visible.some(({ item }) => item.priority === "urgent")
    ? undefined
    : urgentOutsidePreview;
  const groups = new Map<string, typeof visible>();
  for (const deadline of visible) {
    const due = itemDeadline(deadline.item, settings.timezone);
    const groupLabel =
      !fullList || !due
        ? ""
        : kind === "today"
          ? deadline.label
          : format(
              dateFromKey(localDateKey(due, settings.timezone)),
              "EEE d MMM yyyy",
            );
    const group = groups.get(groupLabel);
    if (group) group.push(deadline);
    else groups.set(groupLabel, [deadline]);
  }

  return (
    <section
      className={`home-deadlines${showExactTime ? " home-deadlines--featured" : ""}`}
      ref={section}
      data-dialog-list
      tabIndex={-1}
      aria-labelledby={showHeading ? headingId : undefined}
      aria-label={showHeading ? undefined : title}
    >
      {showHeading ? (
        <header>
          <h2 id={headingId} ref={headingRef} tabIndex={-1}>
            {title}
          </h2>
          <div className="home-deadline-heading-actions">
            {missedToday > 0 ? (
              <Link
                id="home-missed-today"
                className="home-missed-today"
                to="/?deadlines=missed-today"
              >
                {missedToday} missed today
              </Link>
            ) : null}
            {review ? (
              <Link
                id={`home-review-${kind}`}
                to={reviewLink}
                aria-label={reviewLabel}
              >
                {kind === "today"
                  ? `${deadlines.length} still due`
                  : `See all ${deadlines.length}`}
              </Link>
            ) : kind !== "next" ? (
              <span className={kind === "overdue" ? "danger-text" : undefined}>
                {kind === "today"
                  ? `${deadlines.length} still due`
                  : `${deadlines.length} ${deadlines.length === 1 ? "item" : "items"}`}
              </span>
            ) : null}
          </div>
        </header>
      ) : null}
      {fullList ? (
        <div className="home-queue-tools">
          <div className="home-queue-search">
            <input
              ref={search}
              type="search"
              value={query}
              aria-label="Search deadlines"
              placeholder="Name or subject"
              data-dialog-list-fallback
              onChange={(event) => setQuery(event.target.value)}
            />
            {query ? (
              <button
                type="button"
                aria-label="Clear deadline search"
                onClick={() => {
                  setQuery("");
                  search.current?.focus();
                }}
              >
                <X size={16} aria-hidden="true" />
              </button>
            ) : null}
          </div>
          {mixedTypes || itemType !== "all" ? (
            <label className="home-queue-filter">
              <span>Show</span>
              <select
                value={itemType}
                onChange={(event) =>
                  setItemType(event.target.value as typeof itemType)
                }
              >
                <option value="all">All items</option>
                <option value="work">Assignments and checkpoints</option>
                <option value="todo">To-dos</option>
              </select>
            </label>
          ) : null}
          {query.trim() || itemType !== "all" ? (
            <span className="home-queue-matches" role="status">
              {visible.length} of {deadlines.length} items
            </span>
          ) : null}
        </div>
      ) : null}
      {[...groups].map(([heading, group]) => (
        <div className="home-deadline-group" key={heading}>
          {heading ? <h3>{heading}</h3> : null}
          <ul>
            {group.map(({ item, label, overdue, dateLabel }) => {
              const itemLabel = itemKindLabel(item);
              const subject = subjectsById.get(
                item.subjectId ?? "",
              )?.displayName;
              return (
                <li key={item.id} className="home-deadline-row">
                  {item.kind === "todo" ? (
                    <button
                      className="home-deadline-complete"
                      type="button"
                      aria-label={`Complete ${item.displayName}`}
                      onClick={(event) => {
                        const title =
                          event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(
                            ".home-deadline-open",
                          );
                        const titles = Array.from(
                          section.current?.querySelectorAll<HTMLButtonElement>(
                            ".home-deadline-open",
                          ) ?? [],
                        );
                        const index = title ? titles.indexOf(title) : -1;
                        const nearby = titles[index + 1] ?? titles[index - 1];
                        (
                          nearby ??
                          (deadlines.length > 1
                            ? (search.current ?? headingRef.current)
                            : pageHeading.current)
                        )?.focus();
                        dispatch({
                          type: "patchItem",
                          id: item.id,
                          patch: {
                            workingStatus: "completed",
                            completedAt: new Date().toISOString(),
                          },
                        });
                      }}
                    >
                      <span aria-hidden="true" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="home-deadline-open"
                    data-dialog-item={item.id}
                    data-dialog-return-target
                    aria-haspopup="dialog"
                    onClick={() => dispatch({ type: "select", id: item.id })}
                  >
                    <SubjectDot subjectId={item.subjectId} />
                    <span className="home-deadline-copy">
                      <strong>{item.displayName}</strong>
                      <small>
                        {showExactTime ? (
                          <span className="home-deadline-mobile-time">
                            {label}
                          </span>
                        ) : null}
                        {dateLabel ? (
                          <>
                            <span>{dateLabel}</span>
                            <span aria-hidden="true">·</span>
                          </>
                        ) : null}
                        <span>
                          {subject
                            ? showType
                              ? `${subject} · ${itemLabel}`
                              : subject
                            : itemLabel}
                        </span>
                        {(!fullList && !showExactTime) || overdue ? (
                          <>
                            {overdue ? null : <span aria-hidden="true">·</span>}
                            <span
                              className={overdue ? "danger-text" : undefined}
                            >
                              {label}
                            </span>
                          </>
                        ) : null}
                        {item.priority === "urgent" ? (
                          <span className="deadline-note">Urgent</span>
                        ) : null}
                        {note ? (
                          <span className="deadline-note">{note}</span>
                        ) : null}
                      </small>
                    </span>
                    {showExactTime ? (
                      <span className="home-deadline-time">{label}</span>
                    ) : null}
                    <ChevronRight
                      className="home-deadline-arrow"
                      size={15}
                      aria-hidden="true"
                    />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {urgentChoice ? (
        <button
          type="button"
          className="home-urgent-deadline"
          data-dialog-item={urgentChoice.item.id}
          data-dialog-return-target
          aria-haspopup="dialog"
          onClick={() => dispatch({ type: "select", id: urgentChoice.item.id })}
        >
          <Flag size={15} aria-hidden="true" />
          <strong>Urgent</strong>
          <span>{urgentChoice.item.displayName}</span>
          <time>{urgentChoice.label}</time>
        </button>
      ) : null}
      {!visible.length ? (
        <p className="home-empty-state">No items match this view.</p>
      ) : null}
    </section>
  );
}
