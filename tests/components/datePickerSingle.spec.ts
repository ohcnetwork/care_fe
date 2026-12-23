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
const hint = (page: Page) => panel(page).locator('[id$="-hint"]');
const rows = (page: Page) =>
  panel(page).getByRole("menu", { name: "Quick picks" }).getByRole("menuitem");
const row = (page: Page, name: string) =>
  panel(page).getByRole("menuitem", { name: new RegExp(`^${name}`) });
const day = (page: Page, date: string) => page.locator(`[data-day="${date}"]`);
const saved = (page: Page) => page.getByLabel("Saved onset");

async function open(page: Page, query = "") {
  await page.goto(`/__date-single-test/index.html?${query}`);
  await trigger(page).click();
  await expect(input(page)).toBeFocused();
}

async function openCalendar(page: Page, query = "") {
  await open(page, query);
  await row(page, "Custom Date").click();
  await expect(panel(page).getByRole("button", { name: "Back" })).toBeVisible();
}

test("opens on the input, then preset rows with their dates and Custom Date", async ({
  page,
}) => {
  await open(page);
  // Care UI's field label: the body text size and colour, not a muted caption.
  const label = panel(page).locator('[data-slot="field-label"]');
  await expect(label).toHaveText("Type a date or how long ago");
  await expect(label).toHaveCSS("font-size", "14px");
  await expect(input(page)).toHaveAttribute(
    "placeholder",
    "14/11/2026 or 3 weeks ago",
  );
  await expect(hint(page)).toHaveText(
    "Also 14/11, 12 Mar 2025, 2w or yesterday",
  );
  await expect(rows(page)).toHaveText([
    "Today4 Dec 2026",
    "Yesterday3 Dec 2026",
    "1 week ago27 Nov 2026",
    "1 month ago4 Nov 2026",
    "6 months ago4 Jun 2026",
    "1 year ago4 Dec 2025",
    "Custom Date",
  ]);
  // Onset is required: no Clear.
  await expect(panel(page).getByRole("button", { name: "Clear" })).toHaveCount(
    0,
  );
});

test("a typed duration saves on Enter, and previews on the calendar", async ({
  page,
}) => {
  await open(page);
  await input(page).fill("3w");
  await expect(hint(page)).toContainText("Fri, 13 Nov, 2026 · 3 weeks ago");
  await expect(input(page)).toHaveAttribute("aria-invalid", "false");
  await row(page, "Custom Date").click();
  await expect(panel(page)).toContainText("Nov 2026");
  await expect(day(page, "2026-11-13")).toHaveClass(/bg-primary\/10/);
  // A preview isn't saved.
  await expect(saved(page)).toHaveText('{"count":0}');

  await panel(page).getByRole("button", { name: "Back" }).click();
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
    // Care UI's field error, and the field's label turns red with it.
    await expect(hint(page).locator('[data-slot="field-error"]')).toBeVisible();
    await expect(
      panel(page).locator('[data-slot="field"][data-invalid="true"]'),
    ).toBeVisible();
    await expect(input(page)).toHaveAttribute("aria-invalid", "true");
    // Enter does nothing with an invalid date.
    await input(page).press("Enter");
    await expect(panel(page)).toBeVisible();
  }
  // Part of a date is not an error yet.
  await input(page).fill("14/11/");
  await expect(input(page)).toHaveAttribute("aria-invalid", "false");
  await expect(
    hint(page).locator('[data-slot="field-description"]'),
  ).toBeVisible();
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

test("a preset saves and closes, and is checked when it is the onset", async ({
  page,
}) => {
  await open(page);
  await row(page, "1 month ago").click();
  await expect(panel(page)).toHaveCount(0);
  await expect(saved(page)).toHaveText('{"onset":"2026-11-04","count":1}');

  await trigger(page).click();
  await expect(row(page, "1 month ago")).toHaveAttribute(
    "aria-current",
    "date",
  );
  await expect(row(page, "Today")).not.toHaveAttribute("aria-current");
  await expect(row(page, "Custom Date")).not.toHaveAttribute("aria-current");
});

test("an onset that isn't a preset checks Custom Date and shows its date", async ({
  page,
}) => {
  await open(page, "value");
  await expect(row(page, "Custom Date")).toHaveAttribute(
    "aria-current",
    "date",
  );
  await expect(row(page, "Custom Date")).toContainText("20 Nov 2026");
});

test("a calendar day saves and closes; future days and months are blocked", async ({
  page,
}) => {
  await openCalendar(page);
  await expect(panel(page)).toContainText("Future dates are blocked for onset");
  await expect(day(page, "2026-12-05").getByRole("button")).toBeDisabled();
  await expect(
    panel(page).getByRole("button", { name: "Next month" }),
  ).toBeDisabled();
  await day(page, "2026-12-02").getByRole("button").click();
  await expect(panel(page)).toHaveCount(0);
  await expect(saved(page)).toHaveText('{"onset":"2026-12-02","count":1}');
});

test("the year view runs from 1900 to this year", async ({ page }) => {
  await openCalendar(page);
  await panel(page).getByRole("button", { name: "Dec 2026" }).click();
  await expect(
    panel(page).getByRole("button", { name: "2027" }),
  ).toBeDisabled();
  await panel(page).getByRole("button", { name: "2026" }).click();
  await panel(page).getByRole("button", { name: "Nov" }).click();
  await panel(page).getByRole("button", { name: "Nov 2026" }).click();
  for (let index = 0; index < 12; index++) {
    const previous = panel(page).getByRole("button", { name: /^Previous:/ });
    if (await previous.isDisabled()) break;
    await previous.click();
  }
  const year = (name: string) =>
    panel(page).getByRole("button", { name, exact: true });
  await expect(year("1900")).toBeEnabled();
  await expect(year("1899")).toBeDisabled();
});

test("arrow keys move from the input through the rows; Custom Date and Back keep focus", async ({
  page,
}) => {
  await open(page, "value");
  await page.keyboard.press("ArrowDown");
  await expect(row(page, "Today")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(row(page, "Yesterday")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(input(page)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await expect(row(page, "Custom Date")).toBeFocused();

  // Enter opens the calendar on the onset's day; arrows move through days.
  await page.keyboard.press("Enter");
  await expect(day(page, "2026-11-20").getByRole("button")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(day(page, "2026-11-19").getByRole("button")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(saved(page)).toHaveText('{"onset":"2026-11-19","count":1}');

  await trigger(page).click();
  await expect(input(page)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await panel(page).getByRole("button", { name: "Back" }).click();
  await expect(row(page, "Custom Date")).toBeFocused();
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await expect(saved(page)).toHaveText('{"onset":"2026-12-04","count":2}');
});

test("Tab in the calendar goes Back, caption, Today, months, then the days", async ({
  page,
}) => {
  await openCalendar(page, "value");
  await panel(page).getByRole("button", { name: "Back" }).focus();
  for (const name of ["Nov 2026", "Today", "Previous month", "Next month"]) {
    await page.keyboard.press("Tab");
    await expect(
      panel(page).getByRole("button", { name, exact: true }),
    ).toBeFocused();
  }
  await page.keyboard.press("Tab");
  await expect(day(page, "2026-11-20").getByRole("button")).toBeFocused();
});

test("a clearable picker clears and stays open", async ({ page }) => {
  await open(page, "value&generic");
  await expect(panel(page)).toContainText("Selected 20 Nov 2026 · 2 weeks ago");
  await panel(page).getByRole("button", { name: "Clear" }).click();
  await expect(saved(page)).toHaveText('{"count":1}');
  await expect(panel(page)).toContainText("No date selected");
  await expect(
    panel(page).getByRole("button", { name: "Clear" }),
  ).toBeDisabled();
  await expect(input(page)).toBeFocused();
});

test("matches the range filter's rows and the range picker's controls, also on a phone", async ({
  page,
}) => {
  for (const [width, height, rowHeight] of [
    [375, 48, 44],
    [1280, 40, 40],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await open(page, "value&generic");
    const box = await page
      .locator('[data-slot="popover-content"]')
      .boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    expect(box!.width).toBeLessThanOrEqual(320);
    await expect(panel(page).locator('[data-slot="input-group"]')).toHaveCSS(
      "height",
      `${height}px`,
    );
    await expect(panel(page).getByRole("button", { name: "Clear" })).toHaveCSS(
      "height",
      `${height}px`,
    );
    for (const name of ["Today", "Custom Date"]) {
      // Layout height: the popover may still be scaling in.
      expect(await row(page, name).evaluate((el) => el.offsetHeight)).toBe(
        rowHeight,
      );
    }
    await row(page, "Custom Date").click();
    await expect(
      panel(page).getByRole("button", { name: "Nov 2026", exact: true }),
    ).toHaveCSS("height", `${height}px`);
    await expect(
      panel(page).getByRole("button", { name: "Next month", exact: true }),
    ).toHaveCSS("width", `${height}px`);
    await page.keyboard.press("Escape");
  }
});

test("rows highlight under the pointer, as menu rows do", async ({ page }) => {
  await open(page);
  const background = (name: string) =>
    row(page, name).evaluate((el) => getComputedStyle(el).backgroundColor);
  const resting = await background("Yesterday");
  await row(page, "Yesterday").hover();
  await expect.poll(() => background("Yesterday")).not.toBe(resting);
  // The input keeps focus, so typing still works while pointing at a row.
  await expect(input(page)).toBeFocused();
  await row(page, "Custom Date").hover();
  await expect.poll(() => background("Yesterday")).toBe(resting);
  await page.screenshot({
    path: process.env.SHOT ?? "test-results/date-single-hover.png",
  });
});
