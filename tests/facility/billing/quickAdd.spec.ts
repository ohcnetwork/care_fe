import { faker } from "@faker-js/faker";
import {
  expect,
  test,
  type APIResponse,
  type Locator,
  type Page,
  type Response,
} from "@playwright/test";
import {
  createChargeItemDefinition,
  listChargeItems,
} from "tests/helper/billing";
import {
  chargeItemRow,
  expectRowCells,
  inr,
  setChargeItemDefinitionTags,
} from "tests/helper/chargeItems";
import { createTestPatient } from "tests/helper/patient";
import { expectToast } from "tests/helper/ui";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

async function read<T>(response: APIResponse): Promise<T> {
  expect(response.ok(), await response.text()).toBe(true);
  return response.json() as Promise<T>;
}

let patientId: string;
let packageName: string;
let definitionTitle: string;
let accountId: string;
let groupId: string;
let packageId: string;
let comboName: string;
let comboId: string;
let comboGroupId: string;
let comboOnlyTitle: string;

test.beforeAll(async ({ request }) => {
  const facilityId = getFacilityId();
  const headers = getApiHeaders();
  const api = getApiUrl();
  const stamp = faker.string.alphanumeric(10);
  const tag = {
    resource: "charge_item_definition",
    facility: facilityId,
    category: "admin",
    status: "active",
    description: "Quick Add keyboard regression",
    priority: -1000,
  };
  const group = await read<{ id: string }>(
    await request.post(`${api}/api/v1/tag_config/`, {
      headers,
      data: { ...tag, display: `Keyboard group ${stamp}` },
    }),
  );
  groupId = group.id;
  packageName = `Keyboard package ${stamp}`;
  const pack = await read<{ id: string }>(
    await request.post(`${api}/api/v1/tag_config/`, {
      headers,
      data: { ...tag, display: packageName, parent: group.id },
    }),
  );
  packageId = pack.id;
  definitionTitle = `Keyboard charge ${stamp}`;
  const definition = await read<{ slug: string }>(
    await request.post(
      `${api}/api/v1/facility/${facilityId}/charge_item_definition/`,
      {
        headers,
        data: {
          title: definitionTitle,
          slug_value: `keyboard-${stamp.toLowerCase()}`,
          status: "active",
          category: null,
          can_edit_charge_item: true,
          discount_configuration: null,
          price_components: [{ monetary_component_type: "base", amount: "12" }],
        },
      },
    ),
  );
  // A package of a second group holds the keyboard charge and a ₹30 charge,
  // so the two packages share one definition. (A definition can carry only
  // one package of each group.)
  const comboGroup = await read<{ id: string }>(
    await request.post(`${api}/api/v1/tag_config/`, {
      headers,
      data: { ...tag, display: `Combo group ${stamp}` },
    }),
  );
  comboGroupId = comboGroup.id;
  comboName = `Combo package ${stamp}`;
  const combo = await read<{ id: string }>(
    await request.post(`${api}/api/v1/tag_config/`, {
      headers,
      data: { ...tag, display: comboName, parent: comboGroup.id },
    }),
  );
  comboId = combo.id;
  comboOnlyTitle = `Combo charge ${stamp}`;
  const comboOnly = await createChargeItemDefinition(facilityId, {
    title: comboOnlyTitle,
    amount: "30",
  });
  await setChargeItemDefinitionTags(facilityId, definition.slug, [
    pack.id,
    combo.id,
  ]);
  await setChargeItemDefinitionTags(facilityId, comboOnly.slug, [combo.id]);
});

test.beforeEach(async ({ request }) => {
  patientId = await createTestPatient("Quick Add keyboard");
  const account = await read<{ id: string }>(
    await request.post(
      `${getApiUrl()}/api/v1/facility/${getFacilityId()}/account/`,
      {
        headers: getApiHeaders(),
        data: {
          name: `Keyboard account ${faker.string.alphanumeric(10)}`,
          patient: patientId,
          status: "active",
          billing_status: "open",
          service_period: { start: new Date().toISOString() },
        },
      },
    ),
  );
  accountId = account.id;
});

test.afterAll(async ({ request }) => {
  for (const id of [packageId, comboId, groupId, comboGroupId]) {
    if (!id) continue;
    const tag = await read<Record<string, unknown>>(
      await request.get(`${getApiUrl()}/api/v1/tag_config/${id}/`, {
        headers: getApiHeaders(),
      }),
    );
    // Other workers archive their own tags at the same time, and Postgres
    // can pick this update as a deadlock victim (500 "deadlock detected").
    // The update is rolled back then, so sending it again is safe.
    for (let attempt = 1; ; attempt++) {
      const response = await request.put(
        `${getApiUrl()}/api/v1/tag_config/${id}/`,
        {
          headers: getApiHeaders(),
          data: { ...tag, status: "archived" },
        },
      );
      if (
        attempt < 5 &&
        response.status() >= 500 &&
        (await response.text()).includes("deadlock detected")
      ) {
        await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
        continue;
      }
      await read(response);
      break;
    }
  }
});

async function openQuickAdd(page: Page, entry = "charge_items") {
  await page.goto(
    `/facility/${getFacilityId()}/billing/account/${accountId}/${entry}`,
  );
  if (entry === "invoices/create") {
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await page.getByRole("button", { name: "Quick Add", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Quick Add", exact: true });
  const pack = sheet.getByRole("button", { name: new RegExp(packageName) });
  await expect(pack).toBeEnabled();
  await pack.focus();
  await pack.press("Enter");
  await expect(sheet.getByRole("spinbutton")).toHaveValue("1");
  return sheet;
}

for (const entry of ["charge_items", "invoices/create"]) {
  const methods =
    entry === "charge_items"
      ? ["mouse", "button Enter", "Enter", "Shift+Enter"]
      : ["Enter", "Shift+Enter"];
  for (const method of methods) {
    test(`Quick Add from ${entry} submits once using ${method}`, async ({
      page,
      request,
    }, testInfo) => {
      const facilityId = getFacilityId();
      const responses: Response[] = [];
      const invoiceCreates: string[] = [];
      page.on("response", (response) => {
        if (
          response.request().method() === "POST" &&
          response.url().endsWith("/charge_item/apply_charge_item_defs/")
        )
          responses.push(response);
      });
      page.on("request", (sent) => {
        if (
          sent.method() === "POST" &&
          sent.url().endsWith(`/facility/${facilityId}/invoice/`)
        )
          invoiceCreates.push(sent.url());
      });
      const sheet = await openQuickAdd(page, entry);
      const quantity = sheet.getByRole("spinbutton");
      expect(responses).toHaveLength(0);
      await quantity.fill("2");
      const add = sheet.getByRole("button", { name: /^Add Items/ });
      await expect(add).toBeInViewport({ ratio: 1 });
      if (entry === "charge_items" && method === "Shift+Enter") {
        await sheet.screenshot({
          path: testInfo.outputPath("quick-add-keyboard-ready.png"),
        });
      }
      if (method === "mouse") await add.click();
      else if (method === "button Enter") {
        await add.focus();
        await add.press("Enter");
      } else await quantity.press(method);
      await expect.poll(() => responses.length).toBe(1);
      expect(responses[0].ok(), await responses[0].text()).toBe(true);
      await expect(sheet).toHaveCount(0);
      const saved = await read<{
        results: { title: string; quantity: string }[];
      }>(
        await request.get(
          `${getApiUrl()}/api/v1/facility/${facilityId}/charge_item/?account=${accountId}`,
          { headers: getApiHeaders() },
        ),
      );
      expect(saved.results).toHaveLength(1);
      expect(saved.results[0].title).toBe(definitionTitle);
      expect(Number(saved.results[0].quantity)).toBe(2);
      const savedRow = page
        .getByRole("row")
        .filter({ hasText: definitionTitle });
      await expect(savedRow).toBeVisible();
      if (entry === "charge_items" && method === "Shift+Enter") {
        await page.screenshot({
          path: testInfo.outputPath("quick-add-keyboard-saved.png"),
        });
      }
      expect(invoiceCreates).toHaveLength(0);
    });
  }
}

test("Quick Add blocks a fractional quantity, then accepts a valid quantity", async ({
  page,
}) => {
  let posts = 0;
  page.on("request", (sent) => {
    if (
      sent.method() === "POST" &&
      sent.url().endsWith("/charge_item/apply_charge_item_defs/")
    )
      posts++;
  });
  const sheet = await openQuickAdd(page);
  const quantity = sheet.getByRole("spinbutton");
  await quantity.fill("1.5");
  // The whole-number quantity input fails constraint validation, so the form
  // never submits. The final count of one POST, read after the valid submit
  // closes the sheet, also proves this attempt posted nothing.
  await sheet.getByRole("button", { name: /^Add Items/ }).click();
  expect(posts).toBe(0);
  await expect(sheet).toBeVisible();
  await quantity.fill("2");
  await quantity.press("Enter");
  await expect(sheet).toHaveCount(0);
  expect(posts).toBe(1);
});

test("Quick Add Escape discards its selection without posting", async ({
  page,
}) => {
  let posts = 0;
  page.on("request", (sent) => {
    if (
      sent.method() === "POST" &&
      sent.url().endsWith("/charge_item/apply_charge_item_defs/")
    )
      posts++;
  });
  const sheet = await openQuickAdd(page);
  await sheet.getByRole("spinbutton").press("Escape");
  await expect(sheet).toHaveCount(0);
  await page.getByRole("button", { name: "Quick Add", exact: true }).click();
  await expect(sheet.getByRole("spinbutton")).toHaveCount(0);
  await expect(
    sheet.getByRole("button", { name: /^Add Items/ }),
  ).toBeDisabled();
  expect(posts).toBe(0);
});

test.describe("Quick Add network recovery", () => {
  // Keep the synthetic failure at the page's network boundary. The PWA
  // service worker can otherwise forward the request outside page.route.
  test.use({ serviceWorkers: "block" });

  test("Quick Add preserves a failed submission and prevents duplicate retries while pending", async ({
    page,
    request,
  }) => {
    let attempts = 0;
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      "**/charge_item/apply_charge_item_defs/",
      async (route) => {
        attempts++;
        if (attempts === 1) {
          await route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({ detail: "Temporarily unavailable" }),
          });
        } else {
          await gate;
          await route.continue();
        }
      },
    );
    const sheet = await openQuickAdd(page);
    const quantity = sheet.getByRole("spinbutton");
    const add = sheet.getByRole("button", { name: /^Add Items/ });
    await quantity.fill("2");
    await add.click();
    await expect.poll(() => attempts).toBe(1);
    // The request reaching the route does not mean the sheet has finished
    // with it: until the error toast shows, the mutation can still be
    // pending, the button not yet relabelled "Adding", and a retry ignored.
    await expectToast(page, "Temporarily unavailable");
    await expect(add).toBeEnabled();
    await expect(quantity).toHaveValue("2");
    try {
      await quantity.press("Shift+Enter");
      await expect.poll(() => attempts).toBe(2);
      await expect(
        sheet.getByRole("button", { name: /^Adding/ }),
      ).toBeDisabled();
      await page.keyboard.press("Enter");
      await page.keyboard.press("Shift+Enter");
      expect(attempts).toBe(2);
    } finally {
      release();
    }
    await expect(sheet).toHaveCount(0);
    const saved = await read<{ results: { quantity: string }[] }>(
      await request.get(
        `${getApiUrl()}/api/v1/facility/${getFacilityId()}/charge_item/?account=${accountId}`,
        { headers: getApiHeaders() },
      ),
    );
    expect(saved.results).toHaveLength(1);
    expect(Number(saved.results[0].quantity)).toBe(2);
  });
});

test.describe("Quick Add packages", () => {
  async function openQuickAddSheet(page: Page) {
    await page.goto(
      `/facility/${getFacilityId()}/billing/account/${accountId}/charge_items`,
    );
    await page.getByRole("button", { name: "Quick Add", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Quick Add", exact: true });
    await expect(
      sheet.getByText("Select a package to add all items to the cart"),
    ).toBeVisible();
    return sheet;
  }

  const estimatedTotal = (sheet: Locator) =>
    sheet.getByText("Estimated Total", { exact: true }).locator("..");

  test("a package adds every tagged definition with an estimated total", async ({
    page,
  }) => {
    const sheet = await openQuickAddSheet(page);
    const combo = sheet.getByRole("button", { name: new RegExp(comboName) });
    const keyboard = sheet.getByRole("button", {
      name: new RegExp(packageName),
    });
    const quantities = sheet.getByRole("spinbutton", { name: "Quantity" });
    const add = sheet.getByRole("button", { name: /^Add Items/ });

    await test.step("The package lists its item count and price", async () => {
      await expect(combo).toBeEnabled();
      await expect(combo).toContainText("2 items");
      await expect(combo).toContainText(inr(42));
    });

    await test.step("Selecting the package adds both of its items", async () => {
      await combo.click();
      await expect(sheet.getByText("Items to Add")).toBeVisible();
      await expect(quantities).toHaveCount(2);
      await expect(
        sheet.getByText(definitionTitle, { exact: true }),
      ).toBeVisible();
      await expect(
        sheet.getByText(comboOnlyTitle, { exact: true }),
      ).toBeVisible();
      await expect(estimatedTotal(sheet)).toContainText(inr(42));
      await expect(add).toHaveText(/^Add Items \(2\)/);
    });

    await test.step("A second package with a shared item raises its quantity", async () => {
      await keyboard.click();
      await expect(quantities).toHaveCount(2);
      await expect(sheet.getByText(`${inr(12)} × 2`)).toBeVisible();
      await expect(sheet.getByText(`${inr(30)} × 1`)).toBeVisible();
      await expect(estimatedTotal(sheet)).toContainText(inr(54));
      await expect(add).toHaveText(/^Add Items \(2\)/);
    });

    await test.step("Add Items saves both items without a performer", async () => {
      await add.click();
      await expectToast(page, "Charge Items added successfully");
      await expect(sheet).toHaveCount(0);
      const panel = page.getByRole("tabpanel", { name: "Charge Items" });
      const table = panel.getByRole("table");
      await expectRowCells(table, chargeItemRow(panel, definitionTitle), {
        Quantity: "2.00",
        Total: inr(24),
        Performer: "-",
        Status: "Billable",
      });
      await expectRowCells(table, chargeItemRow(panel, comboOnlyTitle), {
        Quantity: "1.00",
        Total: inr(30),
        Performer: "-",
        Status: "Billable",
      });
      const saved = (await listChargeItems(getFacilityId(), accountId)) as {
        title: string;
        performer_actor?: unknown;
      }[];
      expect(saved.map((item) => item.title).sort()).toEqual(
        [comboOnlyTitle, definitionTitle].sort(),
      );
      expect(saved.every((item) => !item.performer_actor)).toBe(true);
    });
  });

  test("re-selecting a package removes its items and Clear all empties the list", async ({
    page,
  }) => {
    let posts = 0;
    page.on("request", (sent) => {
      if (
        sent.method() === "POST" &&
        sent.url().endsWith("/charge_item/apply_charge_item_defs/")
      )
        posts++;
    });
    const sheet = await openQuickAddSheet(page);
    const combo = sheet.getByRole("button", { name: new RegExp(comboName) });
    const quantities = sheet.getByRole("spinbutton", { name: "Quantity" });
    const add = sheet.getByRole("button", { name: /^Add Items/ });

    await test.step("Re-selecting the package removes its items", async () => {
      await combo.click();
      await expect(quantities).toHaveCount(2);
      await expect(sheet.getByText("(1 selected)")).toBeVisible();
      await combo.click();
      await expect(sheet.getByText("Items to Add")).toBeHidden();
      await expect(sheet.getByText("(1 selected)")).toBeHidden();
      await expect(add).toHaveText(/^Add Items \(0\)/);
      await expect(add).toBeDisabled();
    });

    await test.step("Clear all empties the list", async () => {
      await combo.click();
      await expect(quantities).toHaveCount(2);
      await sheet.getByRole("button", { name: "Clear all" }).click();
      await expect(quantities).toHaveCount(0);
      await expect(sheet.getByText("Estimated Total")).toBeHidden();
      await expect(sheet.getByText("(1 selected)")).toBeHidden();
      await expect(add).toBeDisabled();
    });

    await test.step("Cancel adds nothing", async () => {
      await sheet.getByRole("button", { name: "Cancel" }).click();
      await expect(sheet).toHaveCount(0);
      expect(posts).toBe(0);
      expect(await listChargeItems(getFacilityId(), accountId)).toHaveLength(0);
    });
  });
});
