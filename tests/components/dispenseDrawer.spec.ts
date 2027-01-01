import path from "node:path";
import { expect, type Page, test } from "tests/test";

const BASE = "/__dispense-drawer-test/";
const RECENTS_KEY = "care:dispense-location:f1";

const assets = new Map<
  string,
  { body: string | Buffer; contentType: string }
>();

test.use({ viewport: { width: 1280, height: 800 } });

test.beforeAll(async () => {
  const { build } = await import("vite");
  const { default: react } = await import("@vitejs/plugin-react");
  const { default: tailwindcss } = await import("@tailwindcss/vite");
  const result = await build({
    configFile: false,
    root: path.resolve("tests/fixtures/dispense-drawer"),
    base: BASE,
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
      assets.set(`${BASE}${file.fileName}`, {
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

const product = {
  id: "pk1",
  slug: "paracetamol-500",
  name: "Paracetamol 500mg",
  names: [],
  status: "active",
  product_type: "medication",
  base_unit: { code: "tab", display: "tablets", system: "" },
};

const lot = {
  id: "lot1",
  status: "active",
  net_content: "20",
  product: {
    id: "prod1",
    batch: { lot_number: "B123" },
    expiration_date: "2028-06-30",
    product_knowledge: product,
    charge_item_definition: null,
  },
};

const page = (results: unknown[]) => ({ count: results.length, results });

/** Answers the API; a dispense waits for `holdDispense` when given. */
async function serve(browser: Page, holdDispense?: Promise<void>) {
  const counts = { batchRequests: 0 };
  await browser.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (pathname.endsWith("/batch_requests/")) {
      counts.batchRequests++;
      await holdDispense;
      return route.fulfill({
        json: {
          results: [
            {
              reference_id: "dispense",
              status_code: 201,
              data: { order: { id: "order1", status: "draft" } },
            },
          ],
        },
      });
    }
    if (pathname.includes("/location/loc1/product/")) {
      return route.fulfill({ json: page([lot]) });
    }
    if (pathname.endsWith("/product_knowledge/")) {
      return route.fulfill({ json: page([product]) });
    }
    if (request.method() !== "GET") return route.fulfill({ json: {} });
    return route.fulfill({ json: page([]) });
  });
  await browser.route(`**${BASE}**`, (route) => {
    const asset = assets.get(new URL(route.request().url()).pathname);
    if (!asset) return route.abort();
    return route.fulfill(asset);
  });

  return counts;
}

test("a dispense completes once when the recent location can't be saved", async ({
  page: browser,
}) => {
  // Storage is full: saving the recent location throws.
  await browser.addInitScript((key) => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name: string, value: string) {
      if (name === key) {
        throw new DOMException("Storage is full", "QuotaExceededError");
      }
      return setItem.call(this, name, value);
    };
  }, RECENTS_KEY);

  const pageErrors: Error[] = [];
  browser.on("pageerror", (error) => pageErrors.push(error));

  const counts = await serve(browser);

  await browser.goto(`http://localhost${BASE}index.html`);

  await browser
    .getByRole("option", { name: /Paracetamol 500mg/ })
    .first()
    .click();
  const dispense = browser.getByRole("button", { name: "Dispense 1 item" });
  await expect(dispense).toBeEnabled();
  await dispense.click();

  // The summary replaces the draft: nothing is left to submit again.
  await expect(browser.getByRole("button", { name: "Done" })).toBeVisible();
  await expect(dispense).toHaveCount(0);
  await expect(
    browser.getByRole("button", { name: /^Dispense \d+ items?$/ }),
  ).toHaveCount(0);
  expect(counts.batchRequests).toBe(1);
  expect(pageErrors).toEqual([]);
});

test("the draft can't change while its dispense is in flight", async ({
  page: browser,
}) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await serve(browser, held);
  await browser.goto(`http://localhost${BASE}index.html`);

  await browser
    .getByRole("option", { name: /Paracetamol 500mg/ })
    .first()
    .click();
  const quantity = browser.getByRole("spinbutton", { name: "Quantity" });
  await expect(quantity).toHaveValue("1");
  await browser.getByRole("button", { name: "Dispense 1 item" }).click();
  await expect(
    browser.getByRole("button", { name: "Dispense 1 item" }),
  ).toBeDisabled();

  // The submitted rows take no input, and the location stays.
  await quantity.focus();
  await browser.keyboard.type("5");
  await expect(quantity).toHaveValue("1");
  await browser.getByRole("button", { name: /^From:/ }).click();
  await expect(browser.getByPlaceholder("Search locations")).toHaveCount(0);

  release();
  await expect(browser.getByRole("button", { name: "Done" })).toBeVisible();
  await expect(browser.getByRole("status")).toContainText(
    "1 item · Main Pharmacy",
  );
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("only an explicitly opened search drawer takes focus", async ({
    page: browser,
  }) => {
    await serve(browser);
    await browser.goto(`http://localhost${BASE}index.html`);

    // The empty drawer shows the search inline, without opening the keyboard.
    const inlineSearch = browser.getByPlaceholder("Search items");
    await expect(inlineSearch).toBeVisible();
    await expect(inlineSearch).not.toBeFocused();

    await browser
      .getByRole("option", { name: /Paracetamol 500mg/ })
      .first()
      .click();
    await browser.getByRole("combobox", { name: "Add Item" }).click();
    await expect(browser.getByPlaceholder("Search items")).toBeFocused();
  });
});
