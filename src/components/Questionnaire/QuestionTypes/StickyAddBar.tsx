import { ReactNode, RefObject, useLayoutEffect, useRef } from "react";

import { cn } from "@/lib/utils";

/** The nearest ancestor of `element` set to scroll vertically. */
function scrollContainerOf(element: HTMLElement) {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(node).overflowY)) return node;
  }
  return null;
}

interface StickyAddBarProps {
  /** Stays at the bottom of the screen; off while the list is empty. */
  sticky: boolean;
  barRef?: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}

/**
 * The add field of a list question. Once the list has entries, it stays at
 * the bottom of the screen while the list scrolls past, edge to edge in the
 * question's card.
 */
export function StickyAddBar({ sticky, barRef, children }: StickyAddBarProps) {
  const ownRef = useRef<HTMLDivElement>(null);
  const ref = barRef ?? ownRef;

  // A sticky box stops at its scroll container's padding, which would let
  // the list show through below the bar: reach past the padding.
  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar || !sticky) return;
    const place = () => {
      const container = scrollContainerOf(bar);
      const padding = container
        ? parseFloat(getComputedStyle(container).paddingBottom) || 0
        : 0;
      bar.style.bottom = `${-padding}px`;
    };
    place();
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("resize", place);
      bar.style.bottom = "";
    };
  }, [ref, sticky]);

  return (
    <div
      ref={ref}
      className={cn(
        sticky &&
          "sticky bottom-0 z-20 -mx-2 border-t border-border bg-soft-background/95 px-2 py-3 backdrop-blur md:-mx-3 md:px-3",
      )}
    >
      {children}
    </div>
  );
}
