import { useRef } from "react";

export function CalendarDaySearch({
  query,
  total,
  matches,
  onChange,
}: {
  query: string;
  total: number;
  matches: number;
  onChange(value: string): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  if (total < 10 && !query) return null;
  return (
    <div className="oc-day-search-controls">
      <div>
        <input
          ref={input}
          type="search"
          className="oc-day-search"
          aria-label="Search this day"
          placeholder="Search this day"
          value={query}
          onChange={(event) => onChange(event.target.value)}
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              onChange("");
              input.current?.focus();
            }}
          >
            Clear search
          </button>
        ) : null}
      </div>
      {query.trim() ? (
        <p role="status">
          {matches} of {total} items
        </p>
      ) : null}
    </div>
  );
}
