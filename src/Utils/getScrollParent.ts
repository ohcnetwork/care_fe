/** The nearest ancestor set to scroll vertically, or null for the viewport. */
export function getScrollParent(node: HTMLElement | null): HTMLElement | null {
  let el = node?.parentElement;
  while (el) {
    const { overflowY } = getComputedStyle(el);
    if (overflowY === "auto" || overflowY === "scroll") {
      return el;
    }
    el = el.parentElement;
  }
  return null;
}
