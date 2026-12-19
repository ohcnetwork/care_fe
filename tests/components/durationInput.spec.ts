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
    root: path.resolve("tests/fixtures/duration-input"),
    base: "/__duration-test/",
    plugins: [react(), tailwindcss()],
    resolve: { alias: { "@": path.resolve("src") } },
    logLevel: "error",
    build: { write: false, target: "esnext" },
  });
  for (const bundle of Array.isArray(result) ? result : [result]) {
    if (!("output" in bundle))
      throw new Error("Expected an in-memory Vite build");
    for (const file of bundle.output) {
      assets.set(`/__duration-test/${file.fileName}`, {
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
  // Wednesday, 9 Dec 2026.
  await page.clock.install({ time: new Date(2026, 11, 9, 12) });
  await page.route("**/__duration-test/**", (route) => {
    const asset = assets.get(new URL(route.request().url()).pathname);
    if (!asset) return route.abort();
    return route.fulfill(asset);
  });
});

const dose = (page: Page, n: number) =>
  page.getByRole("region", { name: `Dose ${n}` });
const field = (page: Page, n: number) =>
  dose(page, n).getByRole("combobox", { name: "Duration" });
const popover = (page: Page) => page.locator('[data-slot="popover-content"]');
const fromDay = (page: Page) =>
  popover(page).getByRole("textbox", { name: "From day" });
const toDay = (page: Page) =>
  popover(page).getByRole("textbox", { name: "To day" });

async function open(page: Page, query = "", n = 2) {
  await page.goto(`/__duration-test/index.html?${query}`);
  await expect(field(page, 1)).toBeVisible();
  await field(page, n).click();
}

test("after a day range, the next dose continues it", async ({ page }) => {
  await open(page);
  await expect(field(page, 1)).toHaveValue("Day 1–3");
  await expect(fromDay(page)).toHaveValue("4");
  await expect(toDay(page)).toBeFocused();
  await expect(popover(page)).toContainText("The dose before runs Day 1–3.");
  await toDay(page).fill("6");
  await expect(
    popover(page).getByRole("button", { name: "Set Day 4–6" }),
  ).toBeEnabled();
  await toDay(page).press("Enter");
  await expect(popover(page)).toBeHidden();
  await expect(field(page, 2)).toHaveValue("Day 4–6");

  // Reopened, it shows the same days.
  await field(page, 2).click();
  await expect(fromDay(page)).toHaveValue("4");
  await expect(toDay(page)).toHaveValue("6");
});

test("a range ending before it starts can't be set", async ({ page }) => {
  await open(page);
  await toDay(page).fill("2");
  await expect(
    popover(page).getByRole("button", { name: "Set range" }),
  ).toBeDisabled();
  await expect(popover(page).getByRole("alert")).toHaveText(
    "To day must be 4 or more.",
  );
  await expect(toDay(page)).toHaveAttribute("aria-invalid", "true");
  await toDay(page).fill("5");
  await expect(popover(page).getByRole("alert")).toHaveCount(0);
});

test("the first dose opens on the list; its range starts empty", async ({
  page,
}) => {
  await open(page, "duration", 1);
  await popover(page)
    .getByRole("option", { name: "Set a range of days" })
    .click();
  await expect(fromDay(page)).toHaveValue("");
  await expect(fromDay(page)).toBeFocused();
});

test("after fixed dates, dates open from the next day", async ({ page }) => {
  await open(page, "period");
  await expect(
    page.getByRole("textbox", { name: /^start date$/i }),
  ).toHaveValue("17/12/2026");
  await expect(
    page.getByRole("textbox", { name: /^end date$/i }),
  ).toBeFocused();
});

test("after a plain duration, the list opens", async ({ page }) => {
  await open(page, "duration");
  await expect(
    popover(page).getByRole("option", { name: "Set a range of days" }),
  ).toBeVisible();
  await expect(fromDay(page)).toHaveCount(0);
});

test("typing a number offers hours", async ({ page }) => {
  await open(page, "duration");
  await field(page, 2).fill("12");
  await popover(page).getByRole("option", { name: "12 hours" }).click();
  await expect(field(page, 2)).toHaveValue("12 hours");
});

test("a range can be in weeks, and the next dose continues in weeks", async ({
  page,
}) => {
  await open(page, "duration", 1);
  await popover(page)
    .getByRole("option", { name: "Set a range of days" })
    .click();
  await popover(page).getByRole("combobox", { name: "Unit" }).click();
  await page.getByRole("option", { name: "weeks" }).click();
  await popover(page).getByRole("textbox", { name: "From week" }).fill("1");
  await popover(page).getByRole("textbox", { name: "To week" }).fill("2");
  await popover(page).getByRole("button", { name: "Set Week 1–2" }).click();
  await expect(field(page, 1)).toHaveValue("Week 1–2");
  // Closed, so only the next dose's popover is on the page.
  await expect(popover(page)).toBeHidden();

  await field(page, 2).click();
  await expect(
    popover(page).getByRole("textbox", { name: "From week" }),
  ).toHaveValue("3");
  await expect(
    popover(page).getByRole("textbox", { name: "To week" }),
  ).toBeFocused();
});

test("hours are a range unit", async ({ page }) => {
  await open(page, "duration", 1);
  await popover(page)
    .getByRole("option", { name: "Set a range of days" })
    .click();
  await popover(page).getByRole("combobox", { name: "Unit" }).click();
  await expect(page.getByRole("option", { name: "hours" })).toBeVisible();
});

test("arrow keys step the range, never below 1", async ({ page }) => {
  await open(page);
  // To starts at From.
  await toDay(page).press("ArrowUp");
  await expect(toDay(page)).toHaveValue("4");
  await toDay(page).press("ArrowUp");
  await expect(toDay(page)).toHaveValue("5");
  await toDay(page).press("ArrowDown");
  await expect(toDay(page)).toHaveValue("4");
  await fromDay(page).fill("1");
  await fromDay(page).press("ArrowDown");
  await expect(fromDay(page)).toHaveValue("1");
});

test("the list shows every suggestion without scrolling", async ({ page }) => {
  await open(page, "duration");
  const list = popover(page).locator(".overflow-y-auto").first();
  const fits = await list.evaluate((el) => el.scrollHeight <= el.clientHeight);
  expect(fits).toBe(true);
  await expect(
    popover(page).getByRole("option", { name: "1 month" }),
  ).toBeInViewport({ ratio: 1 });
});

test("after picking a frequency by search, reopening lists them all", async ({
  page,
}) => {
  await page.goto("/__duration-test/index.html");
  const trigger = page
    .getByRole("region", { name: "Frequency" })
    .getByRole("combobox");
  await trigger.click();
  await page.keyboard.type("sos");
  await page.getByRole("option", { name: "SOS (As needed)" }).click();
  await expect(trigger).toHaveText(/SOS/);
  await trigger.click();
  await expect(
    page.getByRole("option", { name: "1-0-1 (Twice a day)" }),
  ).toBeVisible();
});

test("typing a frequency and pressing Enter picks the first match", async ({
  page,
}) => {
  await page.goto("/__duration-test/index.html");
  const trigger = page
    .getByRole("region", { name: "Frequency" })
    .getByRole("combobox");
  const search = page.getByPlaceholder("Type eg. 1-0-1, SOS, Q6H");
  await trigger.click();
  await expect(search).toBeFocused();
  await page.keyboard.type("sos");
  await page.keyboard.press("Enter");
  await expect(trigger).toHaveText(/^SOS/);

  await trigger.click();
  await expect(search).toBeFocused();
  await page.keyboard.type("1-0-1");
  await page.keyboard.press("Enter");
  await expect(trigger).toHaveText(/^1-0-1/);
});

test("typing fast on the closed frequency field keeps every key", async ({
  page,
}) => {
  await page.goto("/__duration-test/index.html");
  const trigger = page
    .getByRole("region", { name: "Frequency" })
    .getByRole("combobox");
  const search = page.getByPlaceholder("Type eg. 1-0-1, SOS, Q6H");
  await trigger.focus();
  // No delay: the keys after the first arrive while the list opens.
  await page.keyboard.type("1-0-1");
  await expect(search).toHaveValue("1-0-1");
  await expect(search).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(trigger).toHaveText(/^1-0-1/);
});

test("left to its default, as the pharmacy's sheet, a range is how long", async ({
  page,
}) => {
  await open(page, "saved", 1);
  await expect(field(page, 1)).toHaveValue("1–3 days");
  await field(page, 1).fill("2-4");
  await expect(
    popover(page).getByRole("option", { name: "2–4 days" }),
  ).toBeVisible();
});
