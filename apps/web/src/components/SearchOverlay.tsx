import { History, Search, Settings2, X } from "lucide-react";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { visibleStatus, type OrganatoItem } from "@organato/domain/core";
import { describeDeadline } from "../lib/deadlineDisplay";
import { itemKindLabel, itemStatusLabel } from "../lib/itemDisplay";
import { usePlannerClock } from "../lib/usePlannerClock";
import {
  useOrganatoActions,
  useOrganatoData,
  useOrganatoUi,
} from "../state/OrganatoProvider";
import { SubjectDot } from "./SubjectDot";
import { useDialogFocus } from "./useDialogFocus";
import "./search-overlay.css";

function oneEditApart(word: string, query: string): boolean {
  if (Math.abs(word.length - query.length) > 1) return false;
  const [shorter, longer] =
    word.length <= query.length ? [word, query] : [query, word];
  let index = 0;
  while (index < shorter.length && shorter[index] === longer[index]) index++;
  if (shorter.length !== longer.length)
    return shorter.slice(index) === longer.slice(index + 1);
  if (shorter.slice(index + 1) === longer.slice(index + 1)) return true;
  return (
    shorter[index] === longer[index + 1] &&
    shorter[index + 1] === longer[index] &&
    shorter.slice(index + 2) === longer.slice(index + 2)
  );
}

function fuzzyIncludes(text: string, words: string[]): boolean {
  const candidates = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.every(
    (word) =>
      text.includes(word) ||
      (word.length >= 4 &&
        candidates.some((candidate) => oneEditApart(candidate, word))),
  );
}

const itemPageSize = 12;

export function SearchOverlay() {
  const { items, subjectsById, settings } = useOrganatoData();
  const now = usePlannerClock();
  const { searchOpen, selectedItemId } = useOrganatoUi();
  const { dispatch } = useOrganatoActions();
  const dialogRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const resultsPosition = useRef(0);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [recent, setRecent] = useState<string[]>(() => {
    try {
      return JSON.parse(
        localStorage.getItem("organato_recent_searches") ?? "[]",
      ) as string[];
    } catch {
      return [];
    }
  });
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const resultInDetails = useRef<{
    id: string;
    route: string;
    scrollTop: number;
    index: number;
    phase: "details" | "opening-search" | "search";
  } | null>(null);
  const route = pathname + search;
  const revealReturnedResult = useRef(false);
  const [historyHits, setHistoryHits] = useState<
    Array<{
      summary: string;
      action: string;
      created_at: string;
      item_id: string;
      display_name: string;
    }>
  >([]);
  const [historyError, setHistoryError] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [itemLimit, setItemLimit] = useState(itemPageSize);
  useEffect(() => {
    if (!searchOpen || import.meta.env.VITE_DEMO_MODE === "true") return;
    const needle = deferredQuery.trim();
    if (needle.length < 2 || needle.includes(":")) {
      setHistoryHits([]);
      setHistoryError(false);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetch(`/api/search/all?q=${encodeURIComponent(needle)}`, {
        credentials: "same-origin",
      })
        .then((response) => (response.ok ? response.json() : null))
        .then((result) => {
          if (cancelled) return;
          if (result) {
            setHistoryHits(result.history ?? []);
            setHistoryError(false);
          } else {
            setHistoryError(true);
          }
        })
        .catch(() => {
          if (!cancelled) setHistoryError(true);
        });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [deferredQuery, searchOpen]);
  useDialogFocus(
    searchOpen,
    dialogRef,
    inputRef,
    searchOpen ? "search-open" : "search-closed",
  );
  useLayoutEffect(() => {
    const list = resultsRef.current;
    if (!searchOpen || !list) return;
    const scrollTop = resultsPosition.current;
    list.scrollTop = scrollTop;
    if (revealReturnedResult.current) {
      revealReturnedResult.current = false;
      list
        .querySelector('[aria-selected="true"]')
        ?.scrollIntoView?.({ block: "nearest" });
      return;
    }
    if (list.scrollTop !== scrollTop) {
      const frame = requestAnimationFrame(() => {
        list.scrollTop = scrollTop;
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [searchOpen]);

  const rememberSearch = () => {
    const value = query.trim();
    if (!settings.recentSearches || !value) return;
    const next = [value, ...recent.filter((entry) => entry !== value)].slice(
      0,
      6,
    );
    setRecent(next);
    try {
      localStorage.setItem("organato_recent_searches", JSON.stringify(next));
    } catch {
      // Recent searches are a convenience; the search still works without them.
    }
  };
  const findItems = useCallback(
    (input: string) => {
      const needle = input.trim().toLowerCase().replace(/\s+/g, " ");
      if (!needle) return items.filter((item) => !item.archivedAt).slice(0, 6);
      const tokens = needle.split(" ");
      const words = tokens.filter(
        (token) => !/^(subject|priority|status):/.test(token),
      );
      const phrase = words.join(" ");
      const ranked: Array<OrganatoItem[]> = [[], [], [], [], []];
      for (const item of items) {
        const subject = item.subjectId
          ? (subjectsById.get(item.subjectId)?.displayName ?? "").toLowerCase()
          : "";
        const status = visibleStatus(item, now, settings.timezone);
        if (
          tokens.some((token) => {
            if (token.startsWith("subject:"))
              return !subject.includes(token.slice(8));
            if (token.startsWith("priority:"))
              return item.priority !== token.slice(9);
            if (token.startsWith("status:")) return status !== token.slice(7);
            return false;
          })
        )
          continue;
        const title = item.displayName
          .trim()
          .toLowerCase()
          .replace(/\s+/g, " ");
        const text = `${title} ${subject} ${settings.searchNotes ? item.notesMarkdown.toLowerCase() : ""} ${status}`;
        const rank =
          phrase && title === phrase
            ? 0
            : phrase && title.includes(phrase)
              ? 1
              : phrase && words.every((word) => title.includes(word))
                ? 2
                : words.every((word) => text.includes(word))
                  ? 3
                  : settings.fuzzySearch && fuzzyIncludes(text, words)
                    ? 4
                    : null;
        if (rank !== null) ranked[rank]!.push(item);
      }
      return ranked.flat();
    },
    [
      items,
      now,
      settings.fuzzySearch,
      settings.searchNotes,
      settings.timezone,
      subjectsById,
    ],
  );
  useEffect(() => {
    const result = resultInDetails.current;
    if (!result) return;
    if (
      result.route !== route ||
      (selectedItemId && selectedItemId !== result.id)
    ) {
      resultInDetails.current = null;
      return;
    }
    if (selectedItemId) {
      result.phase = "details";
      return;
    }
    if (result.phase === "opening-search") {
      if (searchOpen) result.phase = "search";
      return;
    }
    if (result.phase === "search") {
      if (!searchOpen) resultInDetails.current = null;
      return;
    }
    const ranked = findItems(query);
    const itemIndex = ranked.findIndex((item) => item.id === result.id);
    const index =
      itemIndex === -1
        ? Math.max(0, Math.min(result.index, ranked.length - 1))
        : itemIndex;
    setActiveIndex(index);
    if (index >= itemLimit) setItemLimit(index + 1);
    revealReturnedResult.current = itemIndex === -1 || index !== result.index;
    resultsPosition.current = result.scrollTop;
    result.phase = "opening-search";
    dispatch({ type: "search", open: true });
  }, [
    dispatch,
    findItems,
    itemLimit,
    query,
    route,
    searchOpen,
    selectedItemId,
  ]);
  const matchedItems = useMemo(
    () => (searchOpen ? findItems(deferredQuery) : []),
    [deferredQuery, findItems, searchOpen],
  );
  if (!searchOpen) return null;
  const matches = matchedItems.slice(0, itemLimit);
  const remaining = matchedItems.length - matches.length;
  const resultCount = matches.length + historyHits.length;
  const selectedIndex = Math.min(activeIndex, resultCount - 1);
  const optionId = (index: number) => `search-option-${index}`;
  function revealOption(index: number) {
    resultsRef.current
      ?.querySelector(`#${optionId(index)}`)
      ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }
  function moveSelection(delta: number) {
    if (!resultCount) return;
    const index = Math.max(0, Math.min(selectedIndex + delta, resultCount - 1));
    setActiveIndex(index);
    revealOption(index);
  }

  function showMoreItems() {
    setItemLimit((limit) => limit + itemPageSize);
    setActiveIndex(matches.length);
    inputRef.current?.focus({ preventScroll: true });
    requestAnimationFrame(() => revealOption(matches.length));
  }

  function changeQuery(value: string) {
    setQuery(value);
    setActiveIndex(0);
    setItemLimit(itemPageSize);
    resultsPosition.current = 0;
    if (resultsRef.current) resultsRef.current.scrollTop = 0;
  }
  const openSearchItem = (id: string) => {
    rememberSearch();
    resultInDetails.current = {
      id,
      route,
      scrollTop: resultsRef.current?.scrollTop ?? resultsPosition.current,
      index: selectedIndex,
      phase: "details",
    };
    dispatch({ type: "select", id });
    dispatch({ type: "search", open: false });
  };
  const openResult = (index: number) => {
    const item = matches[index];
    if (item) {
      openSearchItem(item.id);
      return;
    }
    const history = historyHits[index - matches.length];
    if (history) openSearchItem(history.item_id);
  };
  return (
    <div
      className="overlay search-layer"
      role="presentation"
      onMouseDown={() => dispatch({ type: "search", open: false })}
    >
      <section
        ref={dialogRef}
        className="search-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Search Organato"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="search-input">
          <Search size={19} aria-hidden="true" />
          <input
            ref={inputRef}
            aria-label="Search Organato"
            aria-expanded="true"
            aria-controls="organato-search-listbox"
            aria-activedescendant={
              selectedIndex >= 0 ? optionId(selectedIndex) : undefined
            }
            aria-describedby="search-hint"
            role="combobox"
            aria-autocomplete="list"
            value={query}
            onChange={(event) => changeQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                moveSelection(event.key === "ArrowDown" ? 1 : -1);
              } else if (event.key === "Enter") {
                event.preventDefault();
                if (query !== deferredQuery) {
                  const first = findItems(query)[0];
                  if (first) openSearchItem(first.id);
                } else if (selectedIndex >= 0) {
                  openResult(selectedIndex);
                }
              }
            }}
            placeholder="Search items…"
          />
          <button
            type="button"
            className="search-close"
            aria-label="Close search"
            onClick={() => dispatch({ type: "search", open: false })}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {!query && settings.recentSearches && recent.length ? (
          <div className="recent-searches" aria-label="Recent searches">
            {recent.map((entry) => (
              <button key={entry} onClick={() => changeQuery(entry)}>
                {entry}
              </button>
            ))}
          </div>
        ) : null}
        <div
          className="search-results"
          ref={resultsRef}
          onScroll={(event) => {
            resultsPosition.current = event.currentTarget.scrollTop;
          }}
          role="listbox"
          tabIndex={-1}
          id="organato-search-listbox"
          aria-label="Search results"
        >
          <div className="search-group-label">
            {remaining
              ? `Items · ${matches.length} of ${matchedItems.length}`
              : `Items · ${matches.length}`}
          </div>
          {matches.map((item, index) => {
            const subject = item.subjectId
              ? subjectsById.get(item.subjectId)?.displayName
              : null;
            const deadline = describeDeadline(item, now, settings);
            const due = deadline
              ? [deadline.shortDate, deadline.time].filter(Boolean).join(" at ")
              : null;
            const context = [
              subject,
              itemKindLabel(item),
              due,
              itemStatusLabel(visibleStatus(item, now, settings.timezone)),
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <button
                key={item.id}
                id={optionId(index)}
                role="option"
                tabIndex={-1}
                aria-selected={index === selectedIndex}
                className={index === selectedIndex ? "is-active" : ""}
                onPointerMove={() => setActiveIndex(index)}
                onClick={() => openSearchItem(item.id)}
              >
                <SubjectDot subjectId={item.subjectId} />
                <span>
                  <strong>{item.displayName}</strong>
                  <small>{context}</small>
                </span>
              </button>
            );
          })}
          {!matches.length ? (
            <p className="empty-line">Nothing matches this search.</p>
          ) : null}
          {historyHits.length ? (
            <>
              <div className="search-group-label">History</div>
              {historyHits.map((entry, historyIndex) => {
                const optionIndex = matches.length + historyIndex;
                return (
                  <button
                    key={`${entry.item_id}-${entry.created_at}`}
                    id={optionId(optionIndex)}
                    role="option"
                    tabIndex={-1}
                    aria-selected={optionIndex === selectedIndex}
                    className={optionIndex === selectedIndex ? "is-active" : ""}
                    onPointerMove={() => setActiveIndex(optionIndex)}
                    onClick={() => openSearchItem(entry.item_id)}
                  >
                    <History size={15} aria-hidden="true" />
                    <span>
                      <strong>{entry.display_name}</strong>
                      <small>{entry.summary}</small>
                    </span>
                  </button>
                );
              })}
            </>
          ) : historyError ? (
            <p className="empty-line" role="status">
              History search is unavailable — item results above still work.
            </p>
          ) : null}
        </div>
        <footer className="search-footer">
          {remaining ? (
            <button
              type="button"
              className="search-more"
              onClick={showMoreItems}
            >
              Show {Math.min(itemPageSize, remaining)} more results
            </button>
          ) : null}
          <p id="search-hint">
            Use ↑ ↓ then Enter to open a result.
            {!query ? (
              <>
                {" "}
                Filter with <code>subject:english</code>,{" "}
                <code>priority:high</code>, or <code>status:overdue</code>.
              </>
            ) : null}
          </p>
          <button
            type="button"
            className="settings-result"
            onClick={() => {
              navigate("/settings/search");
              dispatch({ type: "search", open: false });
            }}
          >
            <Settings2 size={16} aria-hidden="true" /> Search settings
          </button>
        </footer>
      </section>
    </div>
  );
}
