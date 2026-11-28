import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";

interface FloatingMenuPosition {
  top: number;
  left: number;
  width: number;
}

export function useFloatingMenu(
  anchorRef: RefObject<HTMLElement | null>,
  open: boolean,
  minWidth: number,
  maxHeight: number,
) {
  const [position, setPosition] = useState<FloatingMenuPosition | null>(null);

  const updatePosition = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const bounds = anchor.getBoundingClientRect();
    const viewportPadding = 10;
    const gap = 6;
    const width = Math.min(
      Math.max(bounds.width, minWidth),
      window.innerWidth - viewportPadding * 2,
    );
    const availableBelow = window.innerHeight - bounds.bottom - viewportPadding;
    const availableAbove = bounds.top - viewportPadding;
    const opensAbove =
      availableBelow < Math.min(maxHeight, 280) &&
      availableAbove > availableBelow;
    const top = opensAbove
      ? Math.max(viewportPadding, bounds.top - Math.min(maxHeight, 340) - gap)
      : Math.min(
          Math.max(viewportPadding, bounds.bottom + gap),
          Math.max(
            viewportPadding,
            window.innerHeight - Math.min(maxHeight, 340) - viewportPadding,
          ),
        );
    const left = Math.min(
      Math.max(viewportPadding, bounds.left),
      Math.max(viewportPadding, window.innerWidth - width - viewportPadding),
    );
    setPosition((current) =>
      current &&
      current.top === top &&
      current.left === left &&
      current.width === width
        ? current
        : { top, left, width },
    );
  }, [anchorRef, maxHeight, minWidth]);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    let frame: number | null = null;
    const handleViewportChange = () => {
      if (frame !== null || document.hidden) return;
      frame = window.requestAnimationFrame(() => {
        frame = null;
        updatePosition();
      });
    };
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, {
      capture: true,
      passive: true,
    });
    document.addEventListener("visibilitychange", handleViewportChange);
    return () => {
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
      document.removeEventListener("visibilitychange", handleViewportChange);
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, [open, updatePosition]);

  return position;
}

export function menuStyle(
  position: FloatingMenuPosition | null,
  maxHeight: number,
): CSSProperties {
  if (!position) return { visibility: "hidden" };
  return {
    left: position.left,
    maxHeight,
    top: position.top,
    width: position.width,
  };
}

export function useFloatingMenuDismissal({
  triggerRef,
  menuRef,
  open,
  setOpen,
}: {
  triggerRef: RefObject<HTMLElement | null>;
  menuRef: RefObject<HTMLElement | null>;
  open: boolean;
  setOpen(open: boolean): void;
}) {
  const close = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, [setOpen, triggerRef]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      const target = event.target;
      if (
        !triggerRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        event.target instanceof Node &&
        (triggerRef.current?.contains(event.target) ||
          menuRef.current?.contains(event.target))
      ) {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };
    const handleFocusIn = (event: FocusEvent) => {
      if (
        event.target instanceof Node &&
        !triggerRef.current?.contains(event.target) &&
        !menuRef.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("focusin", handleFocusIn);
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [close, menuRef, open, setOpen, triggerRef]);
  return close;
}
