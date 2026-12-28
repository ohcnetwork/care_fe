import {
  ReactNode,
  RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { cn } from "@/lib/utils";

/** The nearest ancestor of `element` set to scroll vertically. */
function scrollContainerOf(element: HTMLElement) {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(node).overflowY)) return node;
  }
  return null;
}

/** Text entry: where a phone's keyboard opens. */
function isTextField(element: EventTarget | null) {
  if (element instanceof HTMLTextAreaElement) return true;
  if (element instanceof HTMLInputElement) {
    return !/^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/.test(
      element.type,
    );
  }
  return element instanceof HTMLElement && element.isContentEditable;
}

/**
 * Whether the user is typing in a field of the page, outside `bar`, on a
 * touch screen: the on-screen keyboard is up, and a bar stuck above it would
 * cover the field being typed in (a note at the end of the list). A field in
 * a drawer or dialog is above the page, which stays as it is.
 */
function useTypingElsewhere(bar: RefObject<HTMLDivElement | null>) {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const touch = window.matchMedia("(pointer: coarse)");
    const update = () => {
      const field = document.activeElement;
      setTyping(
        touch.matches &&
          isTextField(field) &&
          !bar.current?.contains(field as Node) &&
          !(field as Element).closest("[role=dialog]"),
      );
    };
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
    };
  }, [bar]);
  return typing;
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
  // Back in its place at the end of the list while the keyboard is up for
  // another field, so the field stays in view above the keyboard.
  const typingElsewhere = useTypingElsewhere(ref);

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
          // Reaches the card's edges through its padding (--card-inset). With
          // no card around it (a nested question) it stays in its column, so
          // it never overflows.
          "-mx-(--card-inset) border-t border-border bg-soft-background/95 px-(--card-inset) py-3 backdrop-blur",
        // Only the position changes: the same box, so nothing moves.
        sticky && !typingElsewhere && "sticky bottom-0 z-20",
      )}
    >
      {children}
    </div>
  );
}
