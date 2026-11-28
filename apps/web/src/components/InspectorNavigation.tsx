import { useLayoutEffect, useRef } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";
import {
  useOrganatoActions,
  useOrganatoUi,
  useOrganatoWorkspace,
} from "../state/OrganatoProvider";

type InspectorLocationState = { inspectorItem?: string };

export function InspectorNavigation() {
  const { selectedItemId: itemId, searchOpen, commandOpen } = useOrganatoUi();
  const { ready } = useOrganatoWorkspace();
  const { dispatch } = useOrganatoActions();
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const lastLocation = useRef<typeof location | null>(null);
  const entryItemId =
    (location.state as InspectorLocationState | null)?.inspectorItem ?? null;

  useLayoutEffect(() => {
    if (!ready) return;
    const previous = lastLocation.current;
    lastLocation.current = location;
    if (location.pathname.startsWith("/items/")) return;

    const changedEntry = previous?.key !== location.key;
    const returningFromItemLink = previous?.pathname.startsWith("/items/");
    if (changedEntry && !returningFromItemLink) {
      if (entryItemId && navigationType === "POP") {
        if (searchOpen) dispatch({ type: "search", open: false });
        if (commandOpen) dispatch({ type: "command", open: false });
      }
      if (entryItemId !== itemId) {
        dispatch({ type: "select", id: entryItemId });
      }
      return;
    }

    if (itemId === entryItemId) return;
    if (!itemId) {
      void navigate(-1);
      return;
    }
    void navigate(
      {
        pathname: location.pathname,
        search: location.search,
        hash: location.hash,
      },
      {
        replace: entryItemId !== null,
        preventScrollReset: true,
        state: { ...location.state, inspectorItem: itemId },
      },
    );
  }, [
    commandOpen,
    dispatch,
    entryItemId,
    itemId,
    location,
    navigate,
    navigationType,
    ready,
    searchOpen,
  ]);
  return null;
}
