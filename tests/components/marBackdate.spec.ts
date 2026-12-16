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
    root: path.resolve("tests/fixtures/mar-backdate"),
    base: "/__mar-backdate-test/",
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
      assets.set(`/__mar-backdate-test/${file.fileName}`, {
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
  // Wednesday, 16 Dec 2026, 4 pm: the taper is on its second step.
  await page.clock.install({ time: new Date(2026, 11, 16, 16) });
  await page.route("**/__mar-backdate-test/**", (route) => {
    const asset = assets.get(new URL(route.request().url()).pathname);
    if (!asset) return route.abort();
    return route.fulfill(asset);
  });
});

const request = async (page: Page) =>
  JSON.parse(
    (await page.getByRole("status", { name: "Request" }).textContent()) ?? "{}",
  );
const startTime = (page: Page) => page.locator('input[type="time"]').first();
const stepRadio = (page: Page, n: number) => page.getByRole("radio").nth(n - 1);

async function open(page: Page) {
  await page.goto("/__mar-backdate-test/index.html");
  await expect(startTime(page)).toHaveValue("16:00");
}

test("a new record opens on the step in effect now", async ({ page }) => {
  await open(page);
  expect(await request(page)).toEqual({ dose: "20", route: "Oral" });
  await expect(stepRadio(page, 2)).toBeChecked();
});

test("backdated into the first step, it takes that step's dose and route", async ({
  page,
}) => {
  await open(page);
  await startTime(page).fill("10:00");
  await expect
    .poll(() => request(page))
    .toEqual({
      dose: "40",
      route: "Intravenous",
    });
  await expect(stepRadio(page, 1)).toBeChecked();

  // And back to now, the second step again.
  await startTime(page).fill("16:00");
  await expect.poll(() => request(page)).toEqual({ dose: "20", route: "Oral" });
});

test("a step the clinician chose stays when the time changes", async ({
  page,
}) => {
  await open(page);
  // Not the step in effect at 4 pm: chosen on purpose.
  await stepRadio(page, 1).click();
  await expect
    .poll(() => request(page))
    .toEqual({
      dose: "40",
      route: "Intravenous",
    });
  await startTime(page).fill("15:00");
  await expect(startTime(page)).toHaveValue("15:00");
  expect(await request(page)).toEqual({ dose: "40", route: "Intravenous" });
  await expect(stepRadio(page, 1)).toBeChecked();
});
