import { useOrganatoActions, useOrganatoUi } from "../state/OrganatoProvider";
import { Suspense, useEffect, useRef, useState } from "react";
import { prefetchablePage } from "../lib/prefetchablePage";
import { useDialogFocus } from "./useDialogFocus";

const inspector = prefetchablePage<{ covered: boolean }>(() =>
  import("./Inspector").then((module) => ({ default: module.Inspector })),
);
const commands = prefetchablePage<Record<string, never>>(() =>
  import("./CommandPalette").then((module) => ({
    default: module.CommandPalette,
  })),
);
const search = prefetchablePage<Record<string, never>>(() =>
  import("./SearchOverlay").then((module) => ({
    default: module.SearchOverlay,
  })),
);

function LoadingDetails() {
  const { dispatch } = useOrganatoActions();
  const dialog = useRef<HTMLElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const close = () => dispatch({ type: "select", id: null });
  useDialogFocus(true, dialog, cancel, "loading-details", ".app-shell");
  return (
    <div className="inspector-backdrop">
      <aside
        ref={dialog}
        className="inspector"
        role="dialog"
        aria-label="Loading item details"
        aria-modal="true"
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.stopPropagation();
          close();
        }}
      >
        <header>
          <span role="status">Loading details…</span>
          <button
            ref={cancel}
            type="button"
            className="text-button"
            onClick={close}
          >
            Cancel opening details
          </button>
        </header>
      </aside>
    </div>
  );
}

export function DeferredOverlays() {
  const { selectedItem, commandOpen, searchOpen } = useOrganatoUi();
  const [searchVisited, setSearchVisited] = useState(searchOpen);
  useEffect(() => {
    if (searchOpen) setSearchVisited(true);
  }, [searchOpen]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!navigator.onLine) return;
      void inspector.preload().catch(() => undefined);
      void commands.preload().catch(() => undefined);
      void search.preload().catch(() => undefined);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <>
      <Suspense fallback={<LoadingDetails />}>
        {selectedItem ? (
          <inspector.Page covered={commandOpen || searchOpen} />
        ) : null}
      </Suspense>
      <Suspense
        fallback={
          <div role="status" className="route-loading">
            Loading…
          </div>
        }
      >
        {commandOpen ? <commands.Page /> : null}
        {searchVisited || searchOpen ? <search.Page /> : null}
      </Suspense>
    </>
  );
}
