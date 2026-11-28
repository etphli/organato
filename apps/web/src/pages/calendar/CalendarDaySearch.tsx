import { useRef } from "react";
import { X } from "lucide-react";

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
  if (total < 4 && !query) return null;
  return (
    <div className="oc-day-search-controls">
      <div>
        <input
          ref={input}
          type="search"
          className="oc-day-search"
          aria-label="Search this day"
          placeholder="Title, subject, or time"
          data-dialog-list-fallback
          value={query}
          onChange={(event) => onChange(event.target.value)}
        />
        {query ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              onChange("");
              input.current?.focus();
            }}
          >
            <X size={16} aria-hidden="true" />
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
