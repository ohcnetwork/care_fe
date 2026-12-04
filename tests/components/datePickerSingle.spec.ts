import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const assets = new Map<
  string,
  { body: string | Buffer; contentType: string }
>();

test.describe.configure({ mode: "default" });

test.beforeAll(async () => {
  const { build } = await import("vite");
  const { default: react } = await import("@vitejs/plugin-react");
  const { default: tailwindcss } = await import("@tailwindcss/vite");
  const result = await build({
    configFile: false,
    root: path.resolve("tests/fixtures/date-picker-single"),
    base: "/__date-single-test/",
    plugins: [react(), tailwindcss()],
    resolve: { alias: { "@": path.resolve("src") } },
    logLevel: "error",
    build: { write: false, target: "esnext" },
  });
  for (const bundle of Array.isArray(result) ? result : [result]) {
    if (!("output" in bundle))
      throw new Error("Expected an in-memory Vite build");
    for (const file of bundle.output) {
      assets.set(`/__date-single-test/${file.fileName}`, {
        body: file.type === "chunk" ? file.code : Buffer.from(file.source),
        contentType: file.fileName.endsWith(".html")
          ? "text/html"
          : file.fileName.endsWith(".css")
            ? "text/css"
            : "application/javascript",
      });
    }
  }
});

test.beforeEach(async ({ page }) => {
  // Friday, 4 Dec 2026.
  await page.clock.install({ time: new Date(2026, 11, 4, 12) });
  await page.route("**/__date-single-test/**", (route) => {
    const asset = assets.get(new URL(route.request().url()).pathname);
    if (!asset) return route.abort();
    return route.fulfill(asset);
  });
});

const trigger = (page: Page) => page.getByRole("button", { name: /^Onset/ });
const input = (page: Page) =>
  page.getByRole("textbox", { name: "Type a date or how long ago" });
const panel = (page: Page) => page.locator('[data-slot="date-picker-single"]');
const hint = (page: Page) => panel(page).locator("p[aria-live]");
const day = (page: Page, date: string) => page.locator(`[data-day="${date}"]`);
const saved = (page: Page) => page.getByLabel("Saved onset");

async function open(page: Page, query = "") {
  await page.goto(`/__date-single-test/index.html?${query}`);
  await trigger(page).click();
  await expect(input(page)).toBeFocused();
}

test("opens on the input with an example, and a blocked-future note when empty", async ({
  page,
}) => {
  await open(page);
  await expect(input(page)).toHaveAttribute(
    "placeholder",
    "14/11/2026 or 3 weeks ago",
  );
  await expect(hint(page)).toHaveText(
    "Also 14/11, 12 Mar 2025, 2w or yesterday",
  );
  await expect(panel(page)).toContainText("Future dates are blocked for onset");
  await expect(
    panel(page).getByRole("button", { name: "Clear" }),
  ).toBeDisabled();
});

test("a typed duration previews on the calendar and Enter saves it", async ({
  page,
}) => {
  await open(page);
  await input(page).fill("3w");
  await expect(hint(page)).toContainText("Fri, 13 Nov, 2026 · 3 weeks ago");
  await expect(input(page)).toHaveAttribute("aria-invalid", "false");
  await expect(panel(page)).toContainText("Nov 2026");
  await expect(day(page, "2026-11-13")).toHaveClass(/bg-primary\/10/);
  // A preview isn't saved.
  await expect(saved(page)).toHaveText('{"count":0}');

  await input(page).press("Enter");
  await expect(panel(page)).toHaveCount(0);
  await expect(saved(page)).toHaveText('{"onset":"2026-11-13","count":1}');
  await expect(trigger(page)).toBeFocused();
  await expect(trigger(page)).toHaveAccessibleName("Onset 13 Nov 2026");
});

test("typed dates in each format", async ({ page }) => {
  await open(page);
  for (const [text, expected] of [
    ["14/11/2026", "Sat, 14 Nov, 2026 · 2 weeks ago"],
    ["14-11-26", "Sat, 14 Nov, 2026"],
    ["14.11.2026", "Sat, 14 Nov, 2026"],
    ["14/11", "Sat, 14 Nov, 2026"],
    ["12 mar 2025", "Wed, 12 Mar, 2025 · 1 year ago"],
    ["12 march 25", "Wed, 12 Mar, 2025"],
    ["6 months ago", "Thu, 4 Jun, 2026 · 6 months ago"],
    ["yesterday", "Thu, 3 Dec, 2026 · yesterday"],
    ["t", "Fri, 4 Dec, 2026 · today"],
    ["29/02/2024", "Thu, 29 Feb, 2024"],
  ]) {
    await input(page).fill(text);
    await expect(hint(page), text).toContainText(expected);
  }
});

test("impossible, future and unknown input explain themselves", async ({
  page,
}) => {
  await open(page);
  for (const [text, message] of [
    ["31/02/2026", "That date doesn't exist"],
    ["29/02/2025", "That date doesn't exist"],
    ["5/12/2026", "Onset can't be in the future"],
    ["banana", "Try 14/11/2026, 12 Mar 2025 or 3w"],
  ]) {
    await input(page).fill(text);
    await expect(hint(page), text).toHaveText(message);
    await expect(hint(page)).toHaveClass(/text-destructive/);
    await expect(input(page)).toHaveAttribute("aria-invalid", "true");
    // Enter does nothing with an invalid date.
    await input(page).press("Enter");
    await expect(panel(page)).toBeVisible();
  }
  // Part of a date is not an error yet.
  await input(page).fill("14/11/");
  await expect(input(page)).toHaveAttribute("aria-invalid", "false");
  await expect(saved(page)).toHaveText('{"count":0}');
});

test("Escape closes without saving and returns focus", async ({ page }) => {
  await open(page, "value");
  await input(page).fill("3d");
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(trigger(page)).toBeFocused();
  await expect(saved(page)).toHaveText('{"onset":"2026-11-20","count":0}');
});

test("a quick pick saves, closes, and shows as active", async ({ page }) => {
  await open(page);
  const picks = panel(page).getByRole("group", { name: "Quick picks" });
  await expect(picks.getByRole("button")).toHaveText([
    "Today",
    "Yesterday",
    "1 week ago",
    "1 month ago",
    "6 months ago",
    "1 year ago",
  ]);
  await picks.getByRole("button", { name: "1 month ago" }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(saved(page)).toHaveText('{"onset":"2026-11-04","count":1}');

  await trigger(page).click();
  await expect(
    picks.getByRole("button", { name: "1 month ago" }),
  ).toHaveAttribute("aria-current", "date");
  await expect(
    picks.getByRole("button", { name: "Today" }),
  ).not.toHaveAttribute("aria-current");
  await expect(panel(page)).toContainText("Selected 4 Nov 2026 · 1 month ago");
});

test("a calendar day saves and closes; future days and months are blocked", async ({
  page,
}) => {
  await open(page);
  await expect(day(page, "2026-12-05").getByRole("button")).toBeDisabled();
  await expect(
    panel(page).getByRole("button", { name: "Next month" }),
  ).toBeDisabled();
  await day(page, "2026-12-02").getByRole("button").click();
  await expect(panel(page)).toHaveCount(0);
  await expect(saved(page)).toHaveText('{"onset":"2026-12-02","count":1}');
});

test("the year view runs from 1900 to this year", async ({ page }) => {
  await open(page);
  await panel(page).getByRole("button", { name: "Dec 2026" }).click();
  await expect(
    panel(page).getByRole("button", { name: "2027" }),
  ).toBeDisabled();
  await panel(page).getByRole("button", { name: "2026" }).click();
  await expect(panel(page).getByRole("button", { name: "Dec" })).toBeEnabled();
  await expect(panel(page).getByRole("button", { name: "Nov" })).toBeEnabled();
  await panel(page).getByRole("button", { name: "Nov" }).click();
  await panel(page).getByRole("button", { name: "Nov 2026" }).click();
  for (let page_ = 0; page_ < 12; page_++) {
    const previous = panel(page).getByRole("button", { name: /^Previous:/ });
    if (await previous.isDisabled()) break;
    await previous.click();
  }
  const year = (name: string) =>
    panel(page).getByRole("button", { name, exact: true });
  await expect(year("1900")).toBeEnabled();
  await expect(year("1899")).toBeDisabled();
});

test("Tab goes input, quick picks, calendar, then Clear", async ({ page }) => {
  await open(page, "value");
  await page.keyboard.press("Tab");
  await expect(
    panel(page).getByRole("button", { name: "Today" }).first(),
  ).toBeFocused();
  for (let index = 0; index < 5; index++) await page.keyboard.press("Tab");
  await expect(
    panel(page).getByRole("button", { name: "1 year ago" }),
  ).toBeFocused();
  // The calendar: its caption, Today, previous and next month, then the days.
  for (const name of ["Nov 2026", "Today", "Previous month", "Next month"]) {
    await page.keyboard.press("Tab");
    await expect(
      panel(page).getByRole("button", { name, exact: true }).last(),
    ).toBeFocused();
  }
  await page.keyboard.press("Tab");
  const focusedDay = page.locator("[data-day] button:focus");
  await expect(focusedDay).toHaveCount(1);
  // Arrow keys still move through the days.
  await page.keyboard.press("ArrowLeft");
  await expect(focusedDay).toHaveCount(1);
  await page.keyboard.press("Tab");
  await expect(
    panel(page).getByRole("button", { name: "Clear" }),
  ).toBeFocused();
});

test("Clear removes the onset and keeps the picker open", async ({ page }) => {
  await open(page, "value");
  await expect(panel(page)).toContainText("Selected 20 Nov 2026 · 2 weeks ago");
  await panel(page).getByRole("button", { name: "Clear" }).click();
  await expect(saved(page)).toHaveText('{"count":1}');
  await expect(panel(page)).toContainText("Future dates are blocked for onset");
  await expect(input(page)).toBeFocused();
});

test("matches the range picker's popover and control sizes, also on a phone", async ({
  page,
}) => {
  for (const [width, height] of [
    [375, 48],
    [1280, 40],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await open(page, "value");
    const box = await page
      .locator('[data-slot="popover-content"]')
      .boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    expect(box!.width).toBeLessThanOrEqual(320);
    // The range picker's input, buttons and calendar caption.
    await expect(panel(page).locator('[data-slot="input-group"]')).toHaveCSS(
      "height",
      `${height}px`,
    );
    for (const name of ["Clear", "Nov 2026"]) {
      await expect(
        panel(page).getByRole("button", { name, exact: true }),
      ).toHaveCSS("height", `${height}px`);
    }
    await expect(
      panel(page).getByRole("button", { name: "Next month", exact: true }),
    ).toHaveCSS("width", `${height}px`);
    // Quick picks are small, but no smaller than the calendar's days on a phone.
    await expect(
      panel(page).getByRole("button", { name: "Yesterday" }),
    ).toHaveCSS("height", width < 768 ? "40px" : "36px");
    await page.keyboard.press("Escape");
  }
});
