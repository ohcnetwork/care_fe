import { expect, type Locator } from "@playwright/test";

/**
 * Simulate Base UI's keyboard inset, then check that the panel keeps the
 * viewport's bottom edge with the inset as an inner spacer, and that the
 * in-document fill under Safari's toolbar strip starts at that edge without
 * making the document taller.
 */
export async function expectDrawerBottomCoverage(
  drawer: Locator,
  keyboardInset: number,
) {
  await drawer.evaluate((element, inset) => {
    element.style.setProperty("--drawer-keyboard-inset", `${inset}px`);
  }, keyboardInset);

  await expect
    .poll(() =>
      drawer.evaluate((element, inset) => {
        const fill = document.querySelector<HTMLElement>(
          '[data-slot="drawer-chrome-fill"]',
        );
        const spacer = element.querySelector<HTMLElement>(
          '[data-slot="drawer-keyboard-spacer"]',
        );
        if (!fill || !spacer) return { present: false };
        const html = document.documentElement;
        const body = document.body;
        const surface = getComputedStyle(element);
        const styles = getComputedStyle(fill);
        const viewportBottom =
          html.scrollTop + body.scrollTop + window.innerHeight;
        const documentHeight = Math.max(html.scrollHeight, body.scrollHeight);
        const top = Number.parseFloat(styles.top);
        return {
          present: true,
          panelOnViewportEdge:
            Math.abs(
              element.getBoundingClientRect().bottom - window.innerHeight,
            ) <= 1,
          spacerMatchesInset:
            Math.round(spacer.getBoundingClientRect().height) === inset,
          inBody: fill.parentElement === body,
          position: styles.position,
          startsAtViewportBottom: Math.abs(top - viewportBottom) <= 1,
          withinDocument:
            top + Number.parseFloat(styles.height) <= documentHeight + 1,
          matchesSurface: styles.backgroundColor === surface.backgroundColor,
          pointerEvents: styles.pointerEvents,
        };
      }, keyboardInset),
    )
    .toEqual({
      present: true,
      panelOnViewportEdge: true,
      spacerMatchesInset: true,
      inBody: true,
      position: "absolute",
      startsAtViewportBottom: true,
      withinDocument: true,
      matchesSurface: true,
      pointerEvents: "none",
    });
}
