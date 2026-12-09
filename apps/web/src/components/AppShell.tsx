import { prefetchRoute, warmSidebarRoutes } from "../lib/routeModules";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import {
  CalendarDays,
  CheckSquare2,
  ChevronRight,
  ClipboardList,
  Home,
  Settings,
} from "lucide-react";
import type { IntegrationHealth } from "@organato/domain";
import {
  NavLink,
  useLocation,
  useNavigationType,
  type NavLinkRenderProps,
} from "react-router-dom";
import {
  useOrganatoActions,
  useOrganatoUi,
  useOrganatoWorkspace,
} from "../state/OrganatoProvider";
import { useAuthOwner } from "./AuthGate";
import { BrandMark } from "./BrandMark";
import { Toast } from "./Toast";

const navigation = [
  { to: "/", label: "Home", icon: Home },
  { to: "/assignments", label: "Assignments", icon: ClipboardList },
  { to: "/calendar", label: "Calendar", icon: CalendarDays },
  { to: "/todo", label: "To-do", icon: CheckSquare2 },
];
type ShellSyncTone = "neutral" | "healthy" | "busy" | "attention";

const integrationSettingsPath: Record<IntegrationHealth["provider"], string> = {
  canvas: "/settings/canvas",
  google_calendar: "/settings/calendar",
  gmail: "/settings/email",
};

export function getShellSyncStatus(
  integrations: IntegrationHealth[],
  syncing: boolean,
): {
  label: string;
  tone: ShellSyncTone;
  to?: string;
  targetLabel?: string;
} {
  if (syncing) return { label: "Syncing…", tone: "busy" };
  if (
    !integrations.length ||
    integrations.every(({ state }) => state === "disconnected")
  ) {
    return { label: "Not connected", tone: "neutral" };
  }
  const actionable = integrations.find(
    ({ state }) => state === "action_needed",
  );
  if (actionable) {
    return {
      label: "Action needed",
      tone: "attention",
      to: integrationSettingsPath[actionable.provider],
      targetLabel: actionable.label,
    };
  }
  const delayed = integrations.find(({ state }) =>
    ["delayed", "partial"].includes(state),
  );
  if (delayed) {
    return {
      label: "Sync delayed",
      tone: "attention",
      to: integrationSettingsPath[delayed.provider],
      targetLabel: delayed.label,
    };
  }
  if (integrations.every(({ state }) => state === "healthy")) {
    return { label: "Up to date", tone: "healthy" };
  }
  return { label: "Partly connected", tone: "neutral" };
}

export function AppShell({ children }: { children: ReactNode }) {
  useEffect(warmSidebarRoutes, []);
  const { pathname, key, search, state } = useLocation();
  const navigationType = useNavigationType();
  const destination = pathname.split("/")[1] ?? "";
  const lastLists = useRef<Record<string, { search: string; state: object }>>(
    {},
  );
  useLayoutEffect(() => {
    if (pathname === "/assignments") {
      const view = new URLSearchParams(search).get("view");
      lastLists.current[pathname] = {
        search: view ? `?${new URLSearchParams({ view })}` : "",
        state: {
          assignmentList: state?.assignmentList,
          resumePlannerList: true,
        },
      };
    } else if (pathname === "/todo") {
      lastLists.current[pathname] = {
        search: "",
        state: { todoGroup: state?.todoGroup, resumePlannerList: true },
      };
    }
  }, [pathname, search, state]);
  const listDestination = (to: string) =>
    to === pathname ? undefined : lastLists.current[to];
  const main = useRef<HTMLElement>(null);
  const mobilePositions = useRef(new Map<string, number>());
  const listPositions = useRef(new Map<string, number>());
  const previous = useRef({ destination, key });
  useLayoutEffect(() => {
    const content = main.current;
    const changedPage = previous.current.destination !== destination;
    if (content && getComputedStyle(content).overflowY === "auto") {
      if (!changedPage && navigationType === "PUSH" && state?.inspectorItem)
        mobilePositions.current.set(previous.current.key, content.scrollTop);
      const restored =
        navigationType === "POP"
          ? mobilePositions.current.get(key)
          : changedPage && state?.resumePlannerList
            ? listPositions.current.get(pathname)
            : undefined;
      if (restored !== undefined || changedPage)
        content.scrollTop = restored ?? 0;
      mobilePositions.current.set(key, content.scrollTop);
    } else if (
      changedPage &&
      navigationType !== "POP" &&
      document.scrollingElement
    ) {
      document.scrollingElement.scrollTop = 0;
    }
    if (navigationType === "REPLACE" && previous.current.key !== key) {
      mobilePositions.current.delete(previous.current.key);
    }
    previous.current = { destination, key };
  }, [
    destination,
    key,
    navigationType,
    pathname,
    state?.inspectorItem,
    state?.resumePlannerList,
  ]);
  const owner = useAuthOwner();
  const { integrations } = useOrganatoWorkspace();
  const { syncing, revalidating, selectedItem, commandOpen, searchOpen } =
    useOrganatoUi();
  const { dispatch } = useOrganatoActions();
  const closeInspector = () => dispatch({ type: "select", id: null });
  const displayName = owner?.displayName || owner?.email || "Owner";
  const syncStatus = revalidating
    ? { label: "Refreshing…", tone: "busy" as const }
    : getShellSyncStatus(integrations, syncing);
  const initials =
    displayName
      .trim()
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase()
      .slice(0, 2) || "O";
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <aside className="sidebar" aria-label="Sidebar navigation">
        <NavLink
          to="/"
          onMouseEnter={() => prefetchRoute("/")}
          onFocus={() => prefetchRoute("/")}
          onTouchStart={() => prefetchRoute("/")}
          className="wordmark brand-lockup"
          aria-label="Organato Home"
        >
          <BrandMark size={22} />
          <span className="brand-lockup__name">Organato</span>
        </NavLink>
        <nav className="sidebar-nav">
          {navigation.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={`${to}${listDestination(to)?.search ?? ""}`}
              state={listDestination(to)?.state}
              end={to === "/"}
              aria-label={label}
              onClick={closeInspector}
              onMouseEnter={() => prefetchRoute(to)}
              onFocus={() => prefetchRoute(to)}
              onTouchStart={() => prefetchRoute(to)}
              className={({ isActive }: NavLinkRenderProps) =>
                `nav-item${isActive ? " active" : ""}`
              }
            >
              <Icon size={18} strokeWidth={1.7} aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-account">
          {syncStatus.to ? (
            <NavLink
              to={syncStatus.to}
              onMouseEnter={() => prefetchRoute(syncStatus.to ?? "/settings")}
              onFocus={() => prefetchRoute(syncStatus.to ?? "/settings")}
              onTouchStart={() => prefetchRoute(syncStatus.to ?? "/settings")}
              className={`sync-quiet sync-state sync-state--${syncStatus.tone} sync-state--link`}
              aria-label={`${syncStatus.label}: open ${syncStatus.targetLabel} settings`}
              title={`Open ${syncStatus.targetLabel} settings`}
            >
              <span className="sync-state__indicator" aria-hidden="true" />
              <span>{syncStatus.label}</span>
              <span className="sync-state__arrow" aria-hidden="true">
                <ChevronRight size={14} strokeWidth={1.8} />
              </span>
            </NavLink>
          ) : (
            <div
              className={`sync-quiet sync-state sync-state--${syncStatus.tone}`}
              role="status"
            >
              <span className="sync-state__indicator" aria-hidden="true" />
              <span>{syncStatus.label}</span>
            </div>
          )}
          <NavLink
            to="/settings"
            onMouseEnter={() => prefetchRoute("/settings")}
            onFocus={() => prefetchRoute("/settings")}
            onTouchStart={() => prefetchRoute("/settings")}
            className="account-link"
            aria-label={`${displayName} Settings`}
          >
            <span className="avatar" aria-hidden="true">
              {initials}
            </span>
            <span className="account-link__label">
              <strong>{displayName}</strong>
              <small>Settings</small>
            </span>
            <Settings size={17} strokeWidth={1.7} aria-hidden="true" />
          </NavLink>
        </div>
      </aside>
      <main
        ref={main}
        className="main-content"
        id="main-content"
        tabIndex={-1}
        onScroll={(event) => {
          const position = event.currentTarget.scrollTop;
          mobilePositions.current.set(key, position);
          if (pathname === "/assignments" || pathname === "/todo")
            listPositions.current.set(pathname, position);
        }}
      >
        {children}
      </main>
      {!selectedItem ? <Toast covered={commandOpen || searchOpen} /> : null}
      <nav className="bottom-nav" aria-label="Primary navigation">
        {navigation.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={`${to}${listDestination(to)?.search ?? ""}`}
            state={listDestination(to)?.state}
            end={to === "/"}
            aria-label={label}
            onClick={closeInspector}
            onMouseEnter={() => prefetchRoute(to)}
            onFocus={() => prefetchRoute(to)}
            onTouchStart={() => prefetchRoute(to)}
            className={({ isActive }: NavLinkRenderProps) =>
              isActive ? "active" : ""
            }
          >
            <Icon size={21} strokeWidth={1.7} aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
        <NavLink
          to="/settings"
          aria-label={`Open Settings for ${displayName}`}
          onClick={closeInspector}
          onMouseEnter={() => prefetchRoute("/settings")}
          onFocus={() => prefetchRoute("/settings")}
          onTouchStart={() => prefetchRoute("/settings")}
        >
          <Settings size={21} strokeWidth={1.7} aria-hidden="true" />
          <span>Settings</span>
        </NavLink>
      </nav>
    </div>
  );
}
