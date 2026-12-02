import { expect, type Locator } from "@playwright/test";

/**
 * Simulate Base UI's keyboard inset, then check that the panel sits above it
 * and that the in-document fill that continues the panel's surface under
 * Safari's toolbar strip starts at the layout viewport's bottom edge.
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
        if (!fill) return { present: false };
        const html = document.documentElement;
        const body = document.body;
        const surface = getComputedStyle(element);
        const styles = getComputedStyle(fill);
        const viewportBottom =
          html.scrollTop + body.scrollTop + window.innerHeight;
        return {
          present: true,
          inBody: fill.parentElement === body,
          position: styles.position,
          startsAtViewportBottom:
            Math.abs(Number.parseFloat(styles.top) - viewportBottom) <= 1,
          coversChrome: Number.parseFloat(styles.height) >= window.innerHeight,
          matchesSurface: styles.backgroundColor === surface.backgroundColor,
          pointerEvents: styles.pointerEvents,
          panelAboveKeyboard:
            Math.round(element.getBoundingClientRect().bottom) <=
            window.innerHeight - inset + 1,
        };
      }, keyboardInset),
    )
    .toEqual({
      present: true,
      inBody: true,
      position: "absolute",
      startsAtViewportBottom: true,
      coversChrome: true,
      matchesSurface: true,
      pointerEvents: "none",
      panelAboveKeyboard: true,
    });
}
