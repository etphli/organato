import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useNavigationType,
} from "react-router-dom";

export const settingsCategories = [
  ["account", "Account & access"],
  ["api", "API keys"],
  ["appearance", "Appearance"],
  ["home", "Home"],
  ["work", "Assignments"],
  ["todo", "To-do"],
  ["calendar", "Calendar"],
  ["canvas", "Canvas sync"],
  ["email", "Email & reminders"],
  ["ai", "AI"],
  ["subjects", "Subjects"],
  ["search", "Search & shortcuts"],
  ["accessibility", "Accessibility"],
  ["data", "Data & archive"],
  ["security", "Security"],
  ["advanced", "Advanced"],
  ["about", "About"],
] as const;

export type SettingsCategoryId = (typeof settingsCategories)[number][0];

const groups: Array<{
  label: string;
  categories: SettingsCategoryId[];
}> = [
  { label: "Account", categories: ["account"] },
  {
    label: "Preferences",
    categories: [
      "appearance",
      "home",
      "work",
      "todo",
      "calendar",
      "search",
      "accessibility",
    ],
  },
  { label: "Integrations", categories: ["canvas", "email", "ai", "api"] },
  {
    label: "Data & security",
    categories: ["subjects", "data", "security", "advanced"],
  },
  { label: "About", categories: ["about"] },
];

const searchTerms: Record<SettingsCategoryId, string> = {
  api: "api keys token developer integration automation read write revoke expiry",
  account:
    "profile display name timezone sydney google account allowed identity owner sign in active sessions browser revoke",
  appearance:
    "theme obsidian dark mode black light system density compact comfortable font size sidebar corners animation colour",
  home: "mini calendar quick todo upcoming workload panels",
  work: "assignment checkpoint both table columns inline editing source icons submitted bulk archive sort view",
  todo: "task quick add natural shorthand recurrence repeat reminder calendar attachment",
  calendar:
    "month week agenda default view first day drag to reschedule all day google calendar event",
  canvas:
    "canvas reshet Emanuel School session cookie course upcoming assignment import sync read only connect",
  email:
    "gmail email digest reminders notifications notification 6 am Sydney recipient test message short notice",
  ai: "ai artificial intelligence openrouter api key model planning suggestions",
  subjects: "course subject name rename short label colour color active hidden",
  search:
    "search notes fuzzy recent command palette keyboard shortcuts key bindings",
  accessibility:
    "reduced motion contrast underline links icon text screen reader focus font",
  data: "archive restore export csv json backup import retention delete reset statistics",
  security:
    "session sign in event reauthenticate revoke token encryption privacy diagnostic scope",
  advanced:
    "rescan rebuild sync token device preferences diagnostics usage ceiling internal ids",
  about: "version build schema license privacy free policy update PWA source",
};

type SearchableSetting = {
  category: SettingsCategoryId;
  label: string;
  aliases?: string;
};

export const searchableSettings = {
  "workspace-timezone": {
    category: "account",
    label: "Workspace timezone",
    aliases: "timezone time zone",
  },
  density: {
    category: "appearance",
    label: "Density",
    aliases: "compact comfortable",
  },
  theme: {
    category: "appearance",
    label: "Theme",
    aliases: "dark mode Obsidian light appearance",
  },
  "font-scale": {
    category: "appearance",
    label: "Font size",
    aliases: "larger text",
  },
  checklist: { category: "work", label: "Checklist templates" },
  "calendar-view": { category: "calendar", label: "Default view" },
  "calendar-drag": { category: "calendar", label: "Drag to reschedule" },
  "calendar-week-start": {
    category: "calendar",
    label: "Week starts on",
    aliases: "first day of week start of week Sunday Monday",
  },
  "exam-day-escalation": {
    category: "email",
    label: "Exam-day escalation",
    aliases: "urgent exams SMS text reminder alerts",
  },
  "reminder-inclusion-by-default": {
    category: "todo",
    label: "Reminder inclusion by default",
    aliases: "reminders to-do reminder default",
  },
  "increase-contrast": {
    category: "accessibility",
    label: "Increase contrast",
    aliases: "high contrast stronger borders secondary text",
  },
} as const satisfies Record<string, SearchableSetting>;

function normalize(value: string) {
  return value
    .toLocaleLowerCase()
    .replace(/[-‐‑–—]+/g, " ")
    .replace(/\bto\s+do\b/g, "todo")
    .trim();
}

export function SettingsNavigation({
  active,
  index,
  additionalSettings,
}: {
  active: SettingsCategoryId;
  index: boolean;
  additionalSettings: Record<string, SearchableSetting>;
}) {
  const { key, state } = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const navigationRef = useRef<HTMLElement>(null);
  const returnTo = useRef<{ key: string; id: SettingsCategoryId } | null>(null);
  const searchFromResult: unknown = state?.settingsSearch;
  const restoreSearch: unknown = state?.restoreSettingsSearch;
  const fromDirectory = state?.fromSettingsDirectory === true;
  const [draft, setDraft] = useState<{ key: string; value: string }>();
  const query =
    draft?.key === key
      ? draft.value
      : index && typeof restoreSearch === "string"
        ? restoreSearch
        : "";
  const setQuery = (value: string) => setDraft({ key, value });
  const searchInput = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const origin = returnTo.current;
    if (!origin || navigationType !== "POP" || origin.key !== key) return;
    const result = navigationRef.current?.querySelector<HTMLElement>(
      `[data-settings-result="${origin.id}"]`,
    );
    (result ?? searchInput.current)?.focus();
    returnTo.current = null;
  }, [key, navigationType]);

  const normalizedQuery = normalize(query);
  const words = normalizedQuery.split(/\s+/);
  const indexedSettings: Record<string, SearchableSetting> = {
    ...additionalSettings,
    ...searchableSettings,
  };
  const visibleGroups = groups
    .map(({ label, categories }) => ({
      label,
      categories: categories.flatMap((id) => {
        const category = settingsCategories.find(
          ([categoryId]) => categoryId === id,
        );
        if (!category) return [];
        const name = category[1];
        const matches = Object.entries(indexedSettings).find(([, setting]) => {
          if (setting.category !== id) return false;
          const searchable = normalize(
            `${setting.label} ${setting.aliases ?? ""}`,
          );
          return (
            words.some((word) => searchable.includes(word)) &&
            words.every((word) =>
              `${normalize(name)} ${searchable}`.includes(word),
            )
          );
        });
        if (
          normalizedQuery &&
          !matches &&
          !words.every((word) =>
            `${normalize(name)} ${searchTerms[id]}`.includes(word),
          )
        ) {
          return [];
        }
        return [{ id, name, match: normalizedQuery ? matches : undefined }];
      }),
    }))
    .filter(({ categories }) => categories.length > 0);
  const results = visibleGroups.flatMap(({ categories }) => categories);
  const sortedResults = results.toSorted(
    (first, second) =>
      Number(normalize(second.name) === normalizedQuery) -
        Number(normalize(first.name) === normalizedQuery) ||
      Number(normalize(second.name).startsWith(normalizedQuery)) -
        Number(normalize(first.name).startsWith(normalizedQuery)) ||
      Number(Boolean(second.match)) - Number(Boolean(first.match)),
  );
  const resultCount = results.length;

  return (
    <aside
      ref={navigationRef}
      className={`settings-nav${normalize(query) ? " settings-nav--searching" : ""}`}
      aria-label="Settings navigation"
      id="setting-navigation"
      tabIndex={-1}
    >
      {!index && !normalizedQuery ? (
        <Link
          to="/settings"
          className="settings-index-link"
          onClick={(event: MouseEvent<HTMLAnchorElement>) => {
            if (
              !fromDirectory ||
              event.button !== 0 ||
              event.altKey ||
              event.ctrlKey ||
              event.metaKey ||
              event.shiftKey
            )
              return;
            event.preventDefault();
            void navigate(-1);
          }}
          state={{
            settingsTarget: "navigation",
            restoreSettingsSearch: searchFromResult,
          }}
        >
          <ChevronLeft size={15} aria-hidden="true" /> All settings
        </Link>
      ) : null}
      <div className="settings-search">
        <Search size={15} aria-hidden="true" />
        <input
          ref={searchInput}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape" && query) {
              event.preventDefault();
              event.stopPropagation();
              setQuery("");
              return;
            }
            if (event.key !== "Enter") return;
            const result =
              navigationRef.current?.querySelector<HTMLAnchorElement>(
                ".settings-search-results a",
              );
            if (!result) return;
            event.preventDefault();
            result.click();
          }}
          placeholder="Search settings"
          aria-label="Search settings"
        />
        {query ? (
          <button
            type="button"
            aria-label="Clear settings search"
            onClick={() => {
              setQuery("");
              searchInput.current?.focus();
            }}
          >
            <X size={16} aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {normalizedQuery && resultCount ? (
        <p className="settings-results" aria-live="polite">
          {resultCount}{" "}
          {resultCount === 1 ? "matching section" : "matching sections"}
        </p>
      ) : null}
      {normalizedQuery ? (
        <div className="settings-search-results">
          {sortedResults.map(({ id, name, match }) => (
            <Link
              key={id}
              to={`/settings/${id}`}
              data-settings-result={id}
              onClick={() => {
                returnTo.current = { key, id };
              }}
              state={{
                settingsTarget: match?.[0] ?? "section",
                settingsSearch: query,
                fromSettingsDirectory: index,
              }}
            >
              <span>{name}</span>
              {match ? <small>{match[1].label}</small> : null}
            </Link>
          ))}
        </div>
      ) : (
        visibleGroups.map(({ label, categories }) => (
          <div className="settings-nav-group" key={label}>
            <strong>{label}</strong>
            {categories.map(({ id, name }) => (
              <Link
                key={id}
                to={`/settings/${id}`}
                data-settings-result={id}
                onClick={() => {
                  if (index) returnTo.current = { key, id };
                }}
                state={{
                  settingsTarget: "section",
                  fromSettingsDirectory: index,
                }}
                aria-current={active === id ? "page" : undefined}
                className={active === id ? "active" : ""}
              >
                <span>{name}</span>
                <ChevronRight
                  className="settings-section-chevron"
                  size={16}
                  aria-hidden="true"
                />
              </Link>
            ))}
          </div>
        ))
      )}
      {!resultCount ? (
        <p className="settings-nav-empty">No matching sections.</p>
      ) : null}
    </aside>
  );
}
