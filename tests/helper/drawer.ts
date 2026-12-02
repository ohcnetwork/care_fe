import { expect, type Locator } from "@playwright/test";

/** Simulate Base UI's keyboard inset and Safari chrome beyond the fixed edge. */
export async function expectDrawerBottomCoverage(
  drawer: Locator,
  keyboardInset: number,
  toolbarGap: number,
) {
  await drawer.evaluate((element, inset) => {
    element.style.setProperty("--drawer-keyboard-inset", `${inset}px`);
  }, keyboardInset);

  await expect
    .poll(() =>
      drawer.evaluate((element, gap) => {
        const surface = getComputedStyle(element);
        const fill = getComputedStyle(element, "::before");
        const rect = element.getBoundingClientRect();
        return {
          generated: fill.content !== "none",
          matchesSurface: fill.backgroundColor === surface.backgroundColor,
          coversBottom:
            rect.bottom + Number.parseFloat(fill.height) >=
            window.innerHeight + gap,
          coversWidth: Number.parseFloat(fill.width) >= rect.width - 0.5,
          pointerEvents: fill.pointerEvents,
        };
      }, toolbarGap),
    )
    .toEqual({
      generated: true,
      matchesSurface: true,
      coversBottom: true,
      coversWidth: true,
      pointerEvents: "none",
    });
}
