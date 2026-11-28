import { useCallback, useEffect, useRef } from "react";
import type { OrganatoItem } from "@organato/domain/core";
import { useOrganatoActions } from "../state/OrganatoProvider";

export function InspectorNotes({ item }: { item: OrganatoItem }) {
  const { dispatch } = useOrganatoActions();
  const textarea = useRef<HTMLTextAreaElement>(null);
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

  return (
    <section className="inspector-section">
      <h2>Notes</h2>
      <textarea
        ref={textarea}
        aria-label="Notes"
        defaultValue={item.notesMarkdown}
        onChange={({ target }) => {
          draft.current = { before: item.notesMarkdown, value: target.value };
        }}
        onBlur={saveNotes}
        placeholder="Add notes…"
      />
    </section>
  );
}
