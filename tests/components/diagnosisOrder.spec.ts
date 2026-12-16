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
    root: path.resolve("tests/fixtures/diagnosis-order"),
    base: "/__diagnosis-order-test/",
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
      assets.set(`/__diagnosis-order-test/${file.fileName}`, {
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
  // Wednesday, 16 Dec 2026.
  await page.clock.install({ time: new Date(2026, 11, 16, 12) });
  await page.route("**/__diagnosis-order-test/**", (route) => {
    const asset = assets.get(new URL(route.request().url()).pathname);
    if (!asset) return route.abort();
    return route.fulfill(asset);
  });
});

/** The diagnoses, top to bottom, by name. */
const rows = (page: Page) => page.locator("tbody[data-row-key]");
const row = (page: Page, name: string) => rows(page).filter({ hasText: name });

async function setOnset(page: Page, name: string, date: string) {
  await row(page, name)
    .getByRole("button", { name: /^Onset/ })
    .click();
  const input = page.getByRole("textbox", {
    name: "Type a date or how long ago",
  });
  await input.fill(date);
  await input.press("Enter");
}

test("changing a new diagnosis's onset leaves it where it is", async ({
  page,
}) => {
  await page.goto("/__diagnosis-order-test/index.html?draft");
  await expect(rows(page)).toHaveText([/Asthma/, /Migraine/]);

  // Asthma's onset now after Migraine's: it stays first while being edited.
  await setOnset(page, "Asthma", "8/12/2026");
  await expect(
    row(page, "Asthma").getByRole("button", { name: /^Onset/ }),
  ).toHaveAccessibleName(/8 Dec 2026/);
  await expect(rows(page)).toHaveText([/Asthma/, /Migraine/]);
});

test("changing a new symptom's onset leaves it where it is", async ({
  page,
}) => {
  await page.goto("/__diagnosis-order-test/index.html?symptom");
  await expect(rows(page)).toHaveText([/Asthma/, /Migraine/]);

  await setOnset(page, "Asthma", "8/12/2026");
  await expect(
    row(page, "Asthma").getByRole("button", { name: /^Onset/ }),
  ).toHaveAccessibleName(/8 Dec 2026/);
  await expect(rows(page)).toHaveText([/Asthma/, /Migraine/]);
});

test("saved diagnoses load in onset order", async ({ page }) => {
  await page.goto("/__diagnosis-order-test/index.html");
  // Served newest first; listed oldest onset first, as after a save.
  await expect(rows(page)).toHaveText([/Diabetes/, /Hypertension/]);
});
