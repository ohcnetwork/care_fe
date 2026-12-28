import { useLayoutEffect, useRef } from "react";

/**
 * For a list of rows with an add button below it: moves focus to the first
 * field of a newly added row, so a keyboard user lands in the row instead of
 * staying on the button.
 *
 * Put `listRef` on the element whose children are the rows and `addButtonRef`
 * on the button, and call `focusOnAdd()` in the add handler. The row exists
 * only after the parent re-renders with it, so the focus moves when `count`
 * changes.
 */
export function useFocusAddedRow(count: number) {
  const listRef = useRef<HTMLDivElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const pending = useRef(false);

  useLayoutEffect(() => {
    if (!pending.current) return;
    pending.current = false;
    const row = listRef.current?.lastElementChild;
    row
      ?.querySelector<HTMLElement>('[role="combobox"]:not(:disabled)')
      ?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
    // The new row pushes the button down, possibly off screen. Bring it back
    // so adding several rows in a row needs no scrolling.
    addButtonRef.current?.scrollIntoView({ block: "nearest" });
  }, [count]);

  const focusOnAdd = () => {
    pending.current = true;
  };

  return { listRef, addButtonRef, focusOnAdd };
}
