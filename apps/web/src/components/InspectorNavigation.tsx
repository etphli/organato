import { useLayoutEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  useOrganatoActions,
  useOrganatoUi,
  useOrganatoWorkspace,
} from "../state/OrganatoProvider";

type InspectorLocationState = { inspectorItem?: string };

export function InspectorNavigation() {
  const { selectedItem } = useOrganatoUi();
  const { ready } = useOrganatoWorkspace();
  const { dispatch } = useOrganatoActions();
  const location = useLocation();
  const navigate = useNavigate();
  const lastLocation = useRef<typeof location | null>(null);
  const itemId = selectedItem?.id ?? null;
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
  }, [dispatch, entryItemId, itemId, location, navigate, ready]);
  return null;
}
