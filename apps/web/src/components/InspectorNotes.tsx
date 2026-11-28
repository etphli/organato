import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { OrganatoItem } from "@organato/domain/core";
import { useOrganatoActions } from "../state/OrganatoProvider";

function notesWithEmphasis(text: string) {
  return text
    .split(/(\*\*[^*]+\*\*)/)
    .map((part, index) =>
      index % 2 ? <strong key={index}>{part.slice(2, -2)}</strong> : part,
    );
}

function NotesPreview({ value }: { value: string }) {
  return (
    <div className="inspector-notes-preview">
      {value
        .trim()
        .split(/\r?\n\s*\r?\n/)
        .map((block, index) => {
          const lines = block.split(/\r?\n/);
          const heading = lines[0]?.match(/^#{1,6}\s+(.+)$/);
          if (heading) {
            return (
              <div key={index}>
                <h3>{notesWithEmphasis(heading[1] ?? "")}</h3>
                {lines.length > 1 ? (
                  <p>{notesWithEmphasis(lines.slice(1).join("\n"))}</p>
                ) : null}
              </div>
            );
          }
          if (lines.every((line) => /^\s*[-*+]\s+/.test(line))) {
            return (
              <ul key={index}>
                {lines.map((line, row) => (
                  <li key={row}>
                    {notesWithEmphasis(line.replace(/^\s*[-*+]\s+/, ""))}
                  </li>
                ))}
              </ul>
            );
          }
          return <p key={index}>{notesWithEmphasis(block)}</p>;
        })}
    </div>
  );
}

export function InspectorNotes({ item }: { item: OrganatoItem }) {
  const { dispatch } = useOrganatoActions();
  const [editing, setEditing] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const action = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const draft = useRef<{ before: string; value: string } | null>(null);
  const saveNotes = useCallback(() => {
    const change = draft.current;
    draft.current = null;
    if (change && change.value !== change.before) {
      dispatch({
        type: "patchItem",
        id: item.id,
        patch: { notesMarkdown: change.value },
      });
    }
  }, [dispatch, item.id]);

  useEffect(() => saveNotes, [saveNotes]);
  useEffect(() => {
    const editor = textarea.current;
    if (!draft.current && editor) editor.value = item.notesMarkdown;
  }, [item.notesMarkdown]);
  useLayoutEffect(() => {
    if (editing) textarea.current?.focus();
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      action.current?.focus();
    }
  }, [editing]);

  function finishEditing(save: boolean) {
    if (save) saveNotes();
    else draft.current = null;
    restoreFocus.current = true;
    setEditing(false);
  }

  const hasNotes = Boolean(item.notesMarkdown.trim());
  return (
    <section
      className="inspector-section inspector-notes"
      onKeyDown={(event) => {
        if (!editing || event.key !== "Escape") return;
        event.stopPropagation();
        event.preventDefault();
        finishEditing(false);
      }}
    >
      <header>
        <h2>Notes</h2>
        {editing ? (
          <div className="inspector-notes-actions">
            <button
              type="button"
              className="text-button"
              onClick={() => finishEditing(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="text-button"
              onClick={() => finishEditing(true)}
            >
              Save notes
            </button>
          </div>
        ) : (
          <button
            ref={action}
            type="button"
            className="text-button"
            onClick={() => setEditing(true)}
          >
            {hasNotes ? "Edit notes" : "Add notes"}
          </button>
        )}
      </header>
      {editing ? (
        <>
          <textarea
            ref={textarea}
            aria-label="Notes"
            defaultValue={item.notesMarkdown}
            onChange={({ target }) => {
              draft.current = {
                before: item.notesMarkdown,
                value: target.value,
              };
            }}
            placeholder="Add notes…"
          />
          <p className="inspector-notes-save-hint">
            Closing details saves your edit.
          </p>
        </>
      ) : hasNotes ? (
        <NotesPreview value={item.notesMarkdown} />
      ) : null}
    </section>
  );
}
