import {
  Columns3,
  Eye,
  EyeOff,
  Link2,
  MoreHorizontal,
  Pin,
} from "lucide-react";
import { useEffect, useRef, type RefObject } from "react";
import type { SavedView } from "@organato/domain/core";
import { useOrganatoActions } from "../state/OrganatoProvider";

export function AssignmentViewOptions({
  triggerRef,
  canSelect,
  completedVisible,
  savedView,
  onSelect,
  onToggleCompleted,
  onOpenPanel,
}: {
  triggerRef: RefObject<HTMLElement | null>;
  canSelect: boolean;
  completedVisible: boolean | undefined;
  savedView: SavedView | undefined;
  onSelect(): void;
  onToggleCompleted(): void;
  onOpenPanel(panel: "columns" | "save"): void;
}) {
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const { dispatch } = useOrganatoActions();
  useEffect(() => {
    const closeOutside = ({ target }: PointerEvent) => {
      const details = detailsRef.current;
      if (
        details?.open &&
        target instanceof Node &&
        !details.contains(target)
      ) {
        details.open = false;
      }
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);

  function close() {
    if (!detailsRef.current?.open) return;
    detailsRef.current.open = false;
    triggerRef.current?.focus();
  }

  function showPanel(panel: "columns" | "save") {
    close();
    onOpenPanel(panel);
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      dispatch({ type: "toast", message: "View link copied" });
    } catch {
      dispatch({
        type: "toast",
        message: "Copy the link from the address bar.",
      });
    }
  }

  return (
    <details
      ref={detailsRef}
      className="work-view-options"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !event.currentTarget.open) return;
        event.stopPropagation();
        close();
      }}
    >
      <summary ref={triggerRef} aria-label="Assignment options">
        <MoreHorizontal size={18} aria-hidden="true" />
        <span className="work-options-label">Options</span>
      </summary>
      <div className="work-options-panel">
        {canSelect ? (
          <button
            type="button"
            className="work-start-selecting"
            onClick={() => {
              close();
              onSelect();
            }}
          >
            Select assignments
          </button>
        ) : null}
        <button type="button" onClick={() => showPanel("columns")}>
          <Columns3 size={16} aria-hidden="true" /> Columns
        </button>
        <button type="button" onClick={() => showPanel("save")}>
          Save current view
        </button>
        {completedVisible !== undefined ? (
          <button
            type="button"
            aria-pressed={completedVisible}
            onClick={onToggleCompleted}
          >
            {completedVisible ? (
              <EyeOff size={16} aria-hidden="true" />
            ) : (
              <Eye size={16} aria-hidden="true" />
            )}
            {completedVisible ? "Hide completed" : "Show completed"}
          </button>
        ) : null}
        {savedView ? (
          <>
            <button
              type="button"
              aria-pressed={savedView.isDefault}
              onClick={() =>
                dispatch({
                  type: "saveView",
                  view: { ...savedView, isDefault: !savedView.isDefault },
                })
              }
            >
              <Pin size={16} aria-hidden="true" />
              {savedView.isDefault ? "Unpin saved view" : "Pin saved view"}
            </button>
            <button type="button" onClick={copyLink}>
              <Link2 size={16} aria-hidden="true" /> Copy view link
            </button>
          </>
        ) : null}
      </div>
    </details>
  );
}
