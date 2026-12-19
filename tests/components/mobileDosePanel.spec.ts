import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const assets = new Map<
  string,
  { body: string | Buffer; contentType: string }
>();

test.use({ viewport: { width: 375, height: 812 } });
test.describe.configure({ mode: "default" });

test.beforeAll(async () => {
  const { build } = await import("vite");
  const { default: react } = await import("@vitejs/plugin-react");
  const { default: tailwindcss } = await import("@tailwindcss/vite");
  const result = await build({
    configFile: false,
    root: path.resolve("tests/fixtures/mobile-dose-panel"),
    base: "/__mobile-dose-test/",
    plugins: [react(), tailwindcss()],
    resolve: { alias: { "@": path.resolve("src") } },
    logLevel: "error",
    build: { write: false, target: "esnext" },
  });
  for (const bundle of Array.isArray(result) ? result : [result]) {
    if (!("output" in bundle))
      throw new Error("Expected an in-memory Vite build");
    for (const file of bundle.output) {
      assets.set(`/__mobile-dose-test/${file.fileName}`, {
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
  await page.route("**/__mobile-dose-test/**", (route) => {
    const asset = assets.get(new URL(route.request().url()).pathname);
    if (!asset) return route.abort();
    return route.fulfill(asset);
  });
});

const dosage = (page: Page) => page.getByRole("dialog", { name: "Dosage" });
const next = (page: Page) => dosage(page).getByRole("button", { name: "Next" });
const tab = (page: Page, name: "Single dose" | "Dose range") =>
  dosage(page).getByRole("tab", { name });

interface SavedDose {
  dose: {
    dose_quantity?: { value: string };
    dose_range?: { low: { value: string }; high: { value: string } };
  };
  done: number;
}

/** What the form holds; the output sits behind the modal drawer. */
async function saved(page: Page): Promise<SavedDose> {
  return JSON.parse((await page.locator("output").textContent()) ?? "{}");
}

async function open(page: Page, query = "") {
  await page.goto(`/__mobile-dose-test/index.html?${query}`);
  await expect(dosage(page)).toBeVisible();
}

async function typeDose(page: Page, field: string, value: string) {
  await dosage(page).getByRole("combobox", { name: field }).fill(value);
  await page
    .getByRole("option", { name: `${value} tablets`, exact: true })
    .click();
}

test("opening Dose range and pressing Next keeps the single dose", async ({
  page,
}) => {
  await open(page);
  await tab(page, "Dose range").click();
  await expect(
    dosage(page).getByRole("combobox", { name: "Maximum dose" }),
  ).toHaveValue("");
  expect((await saved(page)).dose.dose_range).toBeUndefined();

  await expect(next(page)).toBeEnabled();
  await next(page).click();
  const { dose, done } = await saved(page);
  expect(done).toBe(1);
  expect(dose.dose_quantity?.value).toBe("1");
  expect(dose.dose_range).toBeUndefined();
});

test("a range is written once its maximum is typed", async ({ page }) => {
  await open(page);
  await tab(page, "Dose range").click();
  await typeDose(page, "Maximum dose", "2");
  const { dose } = await saved(page);
  expect(dose.dose_range?.low.value).toBe("1");
  expect(dose.dose_range?.high.value).toBe("2");
  expect(dose.dose_quantity).toBeUndefined();
});

test("a new minimum without a maximum can't be saved as the old dose", async ({
  page,
}) => {
  await open(page);
  await tab(page, "Dose range").click();
  await typeDose(page, "Minimum dose", "3");
  await expect(next(page)).toBeDisabled();
  expect((await saved(page)).dose.dose_quantity?.value).toBe("1");
});

test("a saved range comes back after Single dose and Dose range", async ({
  page,
}) => {
  await open(page, "range");
  await expect(tab(page, "Dose range")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await tab(page, "Single dose").click();
  expect((await saved(page)).dose.dose_quantity?.value).toBe("1");
  await tab(page, "Dose range").click();
  const { dose } = await saved(page);
  expect(dose.dose_range?.low.value).toBe("1");
  expect(dose.dose_range?.high.value).toBe("2");
});
