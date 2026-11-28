import { useLayoutEffect, type RefObject } from "react";

const focusableSelector = [
  "a[href]",
  "summary",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

export function focusableElements(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(focusableSelector)].filter(
    (element) => {
      if (
        element.getAttribute("tabindex") === "-1" ||
        element.closest('[hidden], [inert], [aria-hidden="true"]')
      ) {
        return false;
      }
      for (
        let disclosure = element.closest("details:not([open])");
        disclosure;
        disclosure =
          disclosure.parentElement?.closest("details:not([open])") ?? null
      ) {
        if (!disclosure.querySelector(":scope > summary")?.contains(element)) {
          return false;
        }
      }
      return true;
    },
  );
}

export function useDialogFocus(
  open: boolean,
  containerRef: RefObject<HTMLElement | null>,
  initialFocusRef: RefObject<HTMLElement | null>,
  focusKey: string,
  backgroundSelector?: string,
) {
  useLayoutEffect(() => {
    if (!open || !containerRef.current) return;
    const container = containerRef.current;
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const fallback = previousFocus?.closest<HTMLElement>(
      'section[tabindex="-1"]',
    );
    const list =
      previousFocus?.closest<HTMLElement>("[data-dialog-list]") ?? fallback;
    const itemId = previousFocus?.dataset.dialogItem;
    const listTargets =
      previousFocus?.hasAttribute("data-dialog-return-target") && list
        ? Array.from(
            list.querySelectorAll<HTMLElement>("[data-dialog-return-target]"),
          )
        : [];
    const openerIndex = previousFocus ? listTargets.indexOf(previousFocus) : -1;
    const priorities =
      openerIndex < 0
        ? []
        : [listTargets[openerIndex + 1], listTargets[openerIndex - 1]];
    const background = backgroundSelector
      ? document.querySelector<HTMLElement>(backgroundSelector)
      : null;
    const wasInert = background?.inert ?? false;

    const initial =
      initialFocusRef.current ?? focusableElements(container)[0] ?? container;
    initial.focus();
    if (background) background.inert = true;

    const containFocus = (event: KeyboardEvent) => {
      if (
        event.key !== "Tab" ||
        (event.target instanceof Element &&
          event.target.closest("[data-dialog-popover]"))
      )
        return;
      const focusable = focusableElements(container);
      if (!focusable.length) {
        event.preventDefault();
        container.focus();
        return;
      }
      const first = focusable[0]!;
      const last = focusable.at(-1)!;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !container.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (active === last || !container.contains(active))
      ) {
        event.preventDefault();
        first.focus();
      }
    };

    container.addEventListener("keydown", containFocus);
    return () => {
      container.removeEventListener("keydown", containFocus);
      if (background) background.inert = wasInert;
      if (previousFocus?.isConnected) {
        previousFocus.focus();
      } else {
        const movedItem = itemId
          ? Array.from(
              document.querySelectorAll<HTMLElement>("[data-dialog-item]"),
            ).find(
              (element) =>
                element.dataset.dialogItem === itemId &&
                !element.closest("[hidden], [inert]"),
            )
          : undefined;
        const adjacent = priorities.find((target) => target?.isConnected);
        const listFallback = list?.querySelector<HTMLElement>(
          "[data-dialog-list-fallback]",
        );
        const returnTarget = movedItem ?? adjacent ?? listFallback;
        if (returnTarget) {
          returnTarget.focus();
          requestAnimationFrame(() => {
            if (document.activeElement === returnTarget)
              returnTarget.scrollIntoView?.({ block: "nearest" });
          });
        } else if (fallback?.isConnected) {
          fallback.focus({ preventScroll: true });
          fallback.scrollIntoView?.({ block: "start" });
        } else if (background) document.getElementById("main-content")?.focus();
      }
    };
  }, [backgroundSelector, containerRef, focusKey, initialFocusRef, open]);
}
