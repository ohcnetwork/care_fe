import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const assets = new Map<
  string,
  { body: string | Buffer; contentType: string }
>();

test.use({ viewport: { width: 1280, height: 800 } });
test.describe.configure({ mode: "default" });

test.beforeAll(async () => {
  const { build } = await import("vite");
  const { default: react } = await import("@vitejs/plugin-react");
  const { default: tailwindcss } = await import("@tailwindcss/vite");
  const result = await build({
    configFile: false,
    root: path.resolve("tests/fixtures/history-focus"),
    base: "/__history-focus-test/",
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@careConfig": path.resolve("care.config.ts"),
        "@": path.resolve("src"),
      },
    },
    logLevel: "error",
    build: { write: false, target: "esnext" },
  });
  for (const bundle of Array.isArray(result) ? result : [result]) {
    if (!("output" in bundle))
      throw new Error("Expected an in-memory Vite build");
    for (const file of bundle.output) {
      assets.set(`/__history-focus-test/${file.fileName}`, {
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
  await page.route("**/__history-focus-test/**", (route) => {
    const asset = assets.get(new URL(route.request().url()).pathname);
    if (!asset) return route.abort();
    return route.fulfill(asset);
  });
});

const historyButton = (page: Page) =>
  page.getByRole("button", { name: "Medication history" });
const sheet = (page: Page) =>
  page.getByRole("dialog", { name: "Medication history" });

/** Ticks both past prescriptions (one date group) and adds them. */
async function addFromHistory(page: Page, query = "") {
  await page.goto(`/__history-focus-test/index.html${query}`);
  await historyButton(page).click();
  await expect(sheet(page).getByText("Amoxicillin")).toBeVisible();
  await sheet(page).getByRole("checkbox").first().click();
  await sheet(page).getByRole("button", { name: "Add Selected" }).click();
  await expect(sheet(page)).toBeHidden();
}

/** The id of the focused field: `…-med-<row>-<step>-dose` for a dose. */
const focusedId = (page: Page) =>
  page.evaluate(() => document.activeElement?.id ?? "");

test("adding from history focuses the latest added row's dose", async ({
  page,
}) => {
  await addFromHistory(page);
  // The sheet hands focus back as it unmounts, after its close animation:
  // check once it is gone.
  await expect(sheet(page)).toHaveCount(0);
  await expect.poll(() => focusedId(page)).toMatch(/-med-2-0-dose$/);
});

test("showing the table again doesn't jump back to the added row", async ({
  page,
}) => {
  await addFromHistory(page);
  await expect.poll(() => focusedId(page)).toMatch(/-med-2-0-dose$/);
  // As a phone width and back would: the table goes and comes again.
  await page.getByRole("button", { name: "Hide table" }).click();
  await expect(page.locator('[id$="-med-2-0-dose"]')).toHaveCount(0);
  const show = page.getByRole("button", { name: "Show table" });
  await show.click();
  await expect(page.locator('[id$="-med-2-0-dose"]')).toBeVisible();
  // The toggle keeps the focus: the old request isn't taken again.
  await expect(page.getByRole("button", { name: "Hide table" })).toBeFocused();
});

test("without the hand-off the focus goes back to History", async ({
  page,
}) => {
  await addFromHistory(page, "?nofocus");
  await expect(historyButton(page)).toBeFocused();
});

test("Cancel still gives the focus back to the History button", async ({
  page,
}) => {
  await page.goto("/__history-focus-test/index.html");
  await historyButton(page).click();
  await sheet(page).getByRole("button", { name: "Cancel" }).click();
  await expect(sheet(page)).toBeHidden();
  await expect(historyButton(page)).toBeFocused();
});
