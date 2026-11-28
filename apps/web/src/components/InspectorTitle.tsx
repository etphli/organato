import { Pencil } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { OrganatoItem } from "@organato/domain/core";
import { useOrganatoActions } from "../state/OrganatoProvider";

export function InspectorTitle({ item }: { item: OrganatoItem }) {
  const { dispatch } = useOrganatoActions();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const rename = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  useLayoutEffect(() => {
    if (editing) editor.current?.focus();
    else if (returnFocus.current) {
      returnFocus.current = false;
      rename.current?.focus();
    }
  }, [editing]);

  function finish(save: boolean) {
    returnFocus.current = true;
    const name = draft?.trim();
    if (save && name && name !== item.displayName) {
      dispatch({
        type: "patchItem",
        id: item.id,
        patch: { displayName: name },
      });
    }
    setDraft(null);
    setEditing(false);
  }

  return (
    <div className="inspector-title">
      {editing ? (
        <div className="inspector-title-edit">
          <textarea
            ref={editor}
            rows={2}
            value={draft ?? item.displayName}
            onChange={(event) =>
              setDraft(event.target.value.replaceAll(/\s*\n\s*/g, " "))
            }
            onKeyDown={(event) => {
              if (event.key !== "Enter" && event.key !== "Escape") return;
              event.preventDefault();
              event.stopPropagation();
              if (event.key === "Escape" || (draft ?? item.displayName).trim())
                finish(event.key === "Enter");
            }}
            aria-label="Item name"
          />
          <div className="inspector-title-actions">
            <button
              type="button"
              className="create-work-cancel"
              onClick={() => finish(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="new-button"
              disabled={!(draft ?? item.displayName).trim()}
              onClick={() => finish(true)}
            >
              Save name
            </button>
          </div>
        </div>
      ) : (
        <>
          <h2>{item.displayName}</h2>
          <button
            type="button"
            ref={rename}
            className="inspector-rename"
            aria-label="Edit item name"
            onClick={() => setEditing(true)}
          >
            <Pencil size={16} aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );
}
