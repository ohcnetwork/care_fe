import { expect, type Locator } from "@playwright/test";

/**
 * Simulate Base UI's keyboard inset, then check that the panel keeps the
 * viewport's bottom edge and carries the inset as a spacer inside it.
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
        const spacer = element.querySelector<HTMLElement>(
          '[data-slot="drawer-keyboard-spacer"]',
        );
        return {
          panelOnViewportEdge:
            Math.abs(
              element.getBoundingClientRect().bottom - window.innerHeight,
            ) <= 1,
          spacerMatchesInset:
            spacer !== null &&
            Math.round(spacer.getBoundingClientRect().height) === inset,
        };
      }, keyboardInset),
    )
    .toEqual({ panelOnViewportEdge: true, spacerMatchesInset: true });
}
