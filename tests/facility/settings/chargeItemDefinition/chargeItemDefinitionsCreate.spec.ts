import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  categoryUrl,
  createChargeItemCategory,
  definitionRow,
  findChargeItemDefinitions,
  getChargeItemDefinition,
  openCategory,
} from "tests/facility/settings/chargeItemDefinition/chargeItemDefinition";
import {
  applyChargeItemDefinitions,
  chargeItemRow,
  gotoAccountTab,
  openChargeItemMenu,
  seedPatientAccount,
} from "tests/helper/chargeItems";
import { getFieldErrorMessage } from "tests/helper/error";
import {
  expectToast,
  getCardByTitle,
  selectFromFilterSelect,
} from "tests/helper/ui";
import { expectedSlug } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/** A tax-rate radio is named by its formatted percentage (e.g. "9.00%"). */
function taxRateOption(rate: string) {
  return new RegExp(`^${rate}(?:\\.0+)?%$`);
}

const formatCurrency = (val: string | number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
  }).format(Number(val));

/**
 * An amount as the definition's page shows a price component: the currency
 * symbol and two decimals, with no digit grouping ("₹1000.00", not
 * "₹1,000.00").
 */
const detailAmount = (val: string | number) => `₹${Number(val).toFixed(2)}`;

test.describe("Charge Item Definition Creation", () => {
  let facilityId: string;
  let title: string;
  let slug: string;
  let basePrice: string;
  let mrp: string;
  let purchasePrice: string;
  let description: string;
  let purpose: string;
  let url: string;
  let categoryName: string;

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    const chargeItemName = faker.string.alphanumeric(10);
    title = chargeItemName;
    slug = expectedSlug(chargeItemName);
    // Separate ranges, so no two prices show the same text on the
    // definition's page.
    basePrice = faker.commerce.price({ min: 1, max: 999, dec: 0 });
    mrp = faker.commerce.price({ min: 1000, max: 1999, dec: 0 });
    purchasePrice = faker.commerce.price({ min: 2000, max: 2999, dec: 0 });
    description = faker.commerce.productDescription();
    purpose = faker.commerce.productAdjective();
    url = faker.internet.url();
    categoryName = "Medications";

    await page.goto(
      `/facility/${facilityId}/settings/charge_item_definitions/`,
    );
    await page.getByRole("textbox", { name: "Search" }).fill(categoryName);
    await page.getByRole("heading", { name: categoryName }).click();
  });

  test("validate required fields", async ({ page }) => {
    await page.getByRole("button", { name: /add definition/i }).click();
    await page.getByRole("button", { name: /create/i }).click();

    // Title required
    await expect(page.getByText(/title.*required/i)).toBeVisible();
    // Slug required/length
    await expect(page.getByText(/slug.*at least 5.*at most 50/i)).toBeVisible();
    // Base Price required/invalid
    await expect(page.getByText(/base price.*required/i)).toBeVisible();
  });

  test("rejects a whitespace-only title", async ({ page }) => {
    await page.getByRole("button", { name: /add definition/i }).click();
    // Title is only spaces; slug and base price are valid, so the title
    // validation is the only thing that can block creation.
    await page.getByRole("textbox", { name: /title/i }).fill("   ");
    await page.getByRole("textbox", { name: /slug/i }).fill(slug);
    await page.getByRole("textbox", { name: /base price/i }).fill(basePrice);
    await page.getByRole("button", { name: /create/i }).click();

    // A whitespace-only title must be treated as empty: required error, no creation.
    await expect(page.getByText(/title.*required/i)).toBeVisible();
    await expect(
      page.getByText(/charge item definition.*created successfully/i),
    ).toHaveCount(0);
  });

  test("keeps the form usable while a partial base price is typed", async ({
    page,
  }) => {
    await page.getByRole("button", { name: /add definition/i }).click();
    const basePriceInput = page.getByRole("textbox", { name: /base price/i });
    const summaryBasePrice = page
      .locator("div")
      .filter({ has: page.getByRole("heading", { name: /price summary/i }) })
      .last()
      .locator("div")
      .filter({ hasText: /^Base Price/ })
      .last();

    // Type one key at a time. Partial input ("-", ".", "-.") is not a number
    // yet, so the summary shows "-" and the page must not crash.
    const sequences: { keys: string; summaries: (number | null)[] }[] = [
      { keys: "-12.5", summaries: [null, -1, -12, -12, -12.5] },
      { keys: "-.5", summaries: [null, null, -0.5] },
      { keys: ".5", summaries: [null, 0.5] },
    ];
    for (const { keys, summaries } of sequences) {
      await basePriceInput.clear();
      for (const [index, key] of [...keys].entries()) {
        await basePriceInput.pressSequentially(key);
        await expect(basePriceInput).toHaveValue(keys.slice(0, index + 1));
        const amount = summaries[index];
        await expect(summaryBasePrice).toHaveText(
          `Base Price${amount === null ? "-" : formatCurrency(amount)}`,
        );
      }
    }

    // Submit with partial input: show the validation error, do not crash.
    await basePriceInput.clear();
    await basePriceInput.pressSequentially("-");
    await page.getByRole("button", { name: /create/i }).click();
    await expect(page.getByText(/base price.*required/i)).toBeVisible();
    await expect(basePriceInput).toHaveValue("-");
  });

  test("create charge item definition with a negative base price", async ({
    page,
  }) => {
    await page.getByRole("button", { name: /add definition/i }).click();
    await page.getByRole("textbox", { name: /title/i }).fill(title);
    await page.getByRole("textbox", { name: /slug/i }).fill(slug);
    await page
      .getByRole("textbox", { name: /base price/i })
      .pressSequentially("-25.5");

    await page.getByRole("button", { name: /create/i }).click();

    await expect(
      page.getByText(/charge item definition.*created successfully/i),
    ).toBeVisible();

    await expect(async () => {
      await page.getByRole("textbox", { name: /search/i }).clear();
      await page.getByRole("textbox", { name: /search/i }).fill(title);
      await expect(page.getByRole("table").getByText(title)).toBeVisible();
    }).toPass({ intervals: [2_000, 3_000, 5_000], timeout: 30_000 });

    await page.getByRole("link", { name: "View" }).click();
    await page.waitForURL("**/charge_item_definitions/**");
    await expect(page.getByRole("heading", { name: title })).toBeVisible();

    await page.getByRole("link", { name: "Edit" }).first().click();
    await expect(
      page.getByRole("textbox", { name: /base price/i }),
    ).toHaveValue("-25.50");
  });

  test("create charge item definition with required fields only", async ({
    page,
  }) => {
    await page.getByRole("button", { name: /add definition/i }).click();
    await page.getByRole("textbox", { name: /title/i }).fill(title);
    await page.getByRole("textbox", { name: /slug/i }).fill(slug);
    await page.getByRole("textbox", { name: /base price/i }).fill(basePrice);

    await page.getByRole("button", { name: /create/i }).click();

    await expect(
      page.getByText(/charge item definition.*created successfully/i),
    ).toBeVisible();

    // Verify in search results (retry to handle search indexing delay)
    await expect(async () => {
      await page.getByRole("textbox", { name: /search/i }).clear();
      await page.getByRole("textbox", { name: /search/i }).fill(title);
      await expect(page.getByRole("table").getByText(title)).toBeVisible();
    }).toPass({ intervals: [2_000, 3_000, 5_000], timeout: 30_000 });

    await page.getByRole("link", { name: "View" }).click();
    await page.waitForURL("**/charge_item_definitions/**");
    await expect(page.getByRole("heading", { name: title })).toBeVisible();

    await page.getByRole("link", { name: "Edit" }).first().click();
    await expect(page.getByRole("textbox", { name: /title/i })).toHaveValue(
      title,
    );
    await expect(page.getByRole("textbox", { name: /slug/i })).toHaveValue(
      slug.toLowerCase(),
    );
    await expect(
      page.getByRole("textbox", { name: /base price/i }),
    ).toHaveValue(Number(basePrice).toFixed(2));
  });

  test("create charge item definition with all fields", async ({ page }) => {
    const cgstRate = "9";
    const sgstRate = "6";
    await page.getByRole("button", { name: /add definition/i }).click();
    await page.getByRole("textbox", { name: /title/i }).fill(title);
    await page.getByRole("textbox", { name: /slug/i }).fill(slug);
    await page.getByRole("textbox", { name: /description/i }).fill(description);
    await page.getByRole("textbox", { name: /purpose/i }).fill(purpose);
    await page.getByRole("textbox", { name: /uri/i }).fill(url);
    await page.getByRole("textbox", { name: /base price/i }).fill(basePrice);
    await page.getByRole("textbox", { name: /mrp/i }).fill(mrp);
    await page
      .getByRole("textbox", { name: /purchase price/i })
      .fill(purchasePrice);

    await page
      .locator("div")
      .filter({ hasText: /^Add tax$/ })
      .first()
      .click();

    await page
      .getByRole("textbox", { name: "Search for tax code" })
      .fill(cgstRate);

    // Select 9% under CGST section - find exact "cgst" text, navigate to container, find radio button
    await page
      .getByText("cgst", { exact: true })
      .locator("../..")
      .getByRole("radio", { name: taxRateOption(cgstRate) })
      .click();

    await page
      .getByRole("textbox", { name: "Search for tax code" })
      .fill(sgstRate);

    // Select 6% under SGST section - find exact "sgst" text, navigate to container, find radio button
    await page
      .getByText("sgst", { exact: true })
      .locator("../..")
      .getByRole("radio", { name: taxRateOption(sgstRate) })
      .click();
    const doneButton = page.getByRole("button", { name: "Done" });
    await doneButton.scrollIntoViewIfNeeded();
    await doneButton.click();

    await page
      .locator("div")
      .filter({ hasText: /^Add Discount$/ })
      .first()
      .click();
    // Pick the first discount in the opened picker (not a form checkbox
    // behind its modal backdrop).
    await page.getByRole("dialog").getByRole("checkbox").first().click();
    await page.getByRole("button", { name: "Done" }).click();
    const switchElement = page.getByRole("switch", {
      name: "Use facility global value",
    });
    if (await switchElement.isChecked()) {
      await switchElement.click();
    }
    await page.getByRole("button", { name: "Add Condition" }).click();
    // To do: make this metric agnostic/otherwise might have to adjust everytime we add a new metric
    await page
      .getByRole("combobox")
      .filter({ hasText: /^Metric|Encounter/ })
      .click();
    await page.getByRole("option", { name: "Patient Age" }).click();
    await page.getByRole("combobox").filter({ hasText: "In range" }).click();
    await page.getByRole("option", { name: "In range" }).click();
    await page.getByPlaceholder("Min").fill("60");
    await page.getByPlaceholder("Max").fill("120");
    await page.getByRole("button", { name: "Add" }).click();

    await page.getByRole("button", { name: /create/i }).click();

    await expect(
      page.getByText(/charge item definition.*created successfully/i),
    ).toBeVisible();

    // Verify in search results (retry to handle search indexing delay)
    await expect(async () => {
      await page.getByRole("textbox", { name: /search/i }).clear();
      await page.getByRole("textbox", { name: /search/i }).fill(title);
      await expect(page.getByRole("table").getByText(title)).toBeVisible();
    }).toPass({ intervals: [2_000, 3_000, 5_000], timeout: 30_000 });

    await page.getByRole("link", { name: "View" }).click();
    await page.waitForURL("**/charge_item_definitions/**");
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.getByText(description)).toBeVisible();
    await expect(page.getByText(purpose).last()).toBeVisible();
    await expect(page.getByText(url)).toBeVisible();
    await expect(page.getByText(detailAmount(mrp))).toBeVisible();
    await expect(page.getByText(detailAmount(purchasePrice))).toBeVisible();
    await expect(page.getByText("9.00%")).toBeVisible();
    await expect(page.getByText("6.00%")).toBeVisible();
    await expect(
      page.getByText("Patient Age is in range 60 to 120 years"),
    ).toBeVisible();
  });
});

/**
 * Create specs that need a category of their own: the definitions they make
 * are the only ones in it, so the list shows exactly what they saved.
 * Docs: flows/definitions/charge-item-definition/create-charge-item-definition.mdx.
 */
test.describe("Charge Item Definition Creation in a new category", () => {
  const facilityId = getFacilityId();

  /** Opens the create form of a new category; returns the category. */
  async function openCreateForm(page: Page) {
    const category = await createChargeItemCategory(facilityId);
    await openCategory(page, facilityId, category.slug);
    await page.getByRole("button", { name: "Add Definition" }).click();
    await expect(page).toHaveURL(
      `${categoryUrl(facilityId, category.slug)}/new`,
    );
    return category;
  }

  async function fillRequired(
    page: Page,
    {
      title,
      slug,
      basePrice,
    }: { title: string; slug?: string; basePrice: string },
  ) {
    await page.getByRole("textbox", { name: /title/i }).fill(title);
    if (slug) await page.getByRole("textbox", { name: /slug/i }).fill(slug);
    await page.getByRole("textbox", { name: /base price/i }).fill(basePrice);
  }

  test("a Draft is hidden by default; a non-http URI and a duplicate slug are refused", async ({
    page,
  }) => {
    const title = `E2E Draft CID ${faker.string.alphanumeric(8)}`;
    const slug = expectedSlug(title);
    const category = await openCreateForm(page);

    await test.step("A URI without http(s) is refused", async () => {
      await fillRequired(page, { title, basePrice: "120" });
      await page.getByRole("combobox", { name: "Status" }).click();
      await page.getByRole("option", { name: "Draft", exact: true }).click();
      const uri = page.getByRole("textbox", { name: /uri/i });
      await uri.fill("ftp://example.com/fee");
      await page.getByRole("button", { name: /create/i }).click();
      await expect(getFieldErrorMessage(uri)).toHaveText(
        "Please enter a valid URL",
      );
      await expect(page).toHaveURL(/\/new$/);
      await uri.fill("https://example.com/fee");
      await page.getByRole("button", { name: /create/i }).click();
      await expectToast(page, "Charge item definition created successfully");
    });

    await test.step("The category's default list hides the Draft; Status = Draft shows it", async () => {
      await expect(page).toHaveURL(
        new RegExp(
          `/charge_item_definitions/categories/${category.slug}(\\?|$)`,
        ),
      );
      await expect(page.getByText("No charge items found")).toBeVisible();
      await selectFromFilterSelect(page, /status/i, "^draft$");
      const row = definitionRow(page, title);
      await expect(row).toBeVisible();
      await expect(row.getByText("Draft", { exact: true })).toBeVisible();
    });

    await test.step("The same slug is refused for another definition", async () => {
      const otherTitle = `E2E Duplicate CID ${faker.string.alphanumeric(8)}`;
      await page.getByRole("button", { name: "Add Definition" }).click();
      await fillRequired(page, { title: otherTitle, slug, basePrice: "50" });
      await page.getByRole("button", { name: /create/i }).click();
      await expectToast(
        page,
        "Charge Item Definition with this slug already exists.",
      );
      await expect(page).toHaveURL(/\/new$/);
      expect(await findChargeItemDefinitions(facilityId, otherTitle)).toEqual(
        [],
      );
      expect(await findChargeItemDefinitions(facilityId, title)).toHaveLength(
        1,
      );
    });
  });

  test("a single-rate tax is a checkbox, and switching a discount back to global drops its conditions", async ({
    page,
  }) => {
    const title = `E2E Taxed CID ${faker.string.alphanumeric(8)}`;
    await openCreateForm(page);
    await fillRequired(page, { title, basePrice: "100" });

    await test.step("GST @ 0 is picked with a checkbox", async () => {
      await page
        .locator("div")
        .filter({ hasText: /^Add tax$/ })
        .first()
        .click();
      const picker = page.getByRole("dialog");
      await picker
        .getByRole("textbox", { name: "Search for tax code" })
        .fill("GST @ 0");
      await expect(picker.getByRole("radio")).toHaveCount(0);
      await picker.getByRole("checkbox").click();
      await picker.getByRole("button", { name: "Done" }).click();
      await expect(page.getByText("GST @ 0.00%")).toBeVisible();
    });

    await test.step("A discount's conditions go when it is switched back to the global value", async () => {
      await page
        .locator("div")
        .filter({ hasText: /^Add Discount$/ })
        .first()
        .click();
      await page.getByRole("dialog").getByRole("checkbox").first().click();
      await page.getByRole("button", { name: "Done" }).click();
      const globalSwitch = page.getByRole("switch", {
        name: "Use facility global value",
      });
      await expect(globalSwitch).toBeChecked();
      await globalSwitch.click();
      await expect(page.getByText("Override with local value")).toBeVisible();
      await page.getByRole("button", { name: "Add Condition" }).click();
      await page
        .getByRole("combobox")
        .filter({ hasText: /^Metric|Encounter/ })
        .click();
      await page.getByRole("option", { name: "Patient Age" }).click();
      await page.getByRole("combobox").filter({ hasText: "In range" }).click();
      await page.getByRole("option", { name: "In range" }).click();
      await page.getByPlaceholder("Min").fill("60");
      await page.getByPlaceholder("Max").fill("120");
      await page.getByRole("button", { name: "Add", exact: true }).click();
      await expect(
        page.getByText("Patient Age is in range 60 to 120 years"),
      ).toBeVisible();

      await globalSwitch.click();
      await expect(globalSwitch).toBeChecked();
      await expect(
        page.getByText("Patient Age is in range 60 to 120 years"),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Add Condition" }),
      ).toHaveCount(0);
    });

    await test.step("The saved definition has the tax and the discount, without conditions", async () => {
      await page.getByRole("button", { name: /create/i }).click();
      await expectToast(page, "Charge item definition created successfully");
      await definitionRow(page, title)
        .getByRole("link", { name: "View" })
        .click();
      await expect(page.getByRole("heading", { name: title })).toBeVisible();
      const prices = getCardByTitle(page, "Price Components");
      await expect(prices.getByText("GST", { exact: true })).toBeVisible();
      await expect(prices.getByText("Old Age Discount")).toBeVisible();
      await expect(prices.getByText(/Patient Age/)).toHaveCount(0);

      const [saved] = await findChargeItemDefinitions(facilityId, title);
      const definition = await getChargeItemDefinition(facilityId, saved.slug);
      const discount = definition.price_components.find(
        (component) => component.monetary_component_type === "discount",
      ) as { conditions?: unknown[]; global_component?: boolean };
      expect(discount.global_component).toBe(true);
      expect(discount.conditions ?? []).toEqual([]);
      expect(
        definition.price_components.some(
          (component) =>
            component.monetary_component_type === "tax" &&
            component.code?.code === "gst",
        ),
      ).toBe(true);
    });
  });

  test("Can Edit Charge Item off is saved, shown, and locks the price of its charge items", async ({
    page,
  }) => {
    const title = `E2E Locked CID ${faker.string.alphanumeric(8)}`;
    await openCreateForm(page);
    await fillRequired(page, { title, basePrice: "80" });
    const canEdit = page.getByRole("checkbox", {
      name: "Can Edit Charge Item",
    });
    await expect(canEdit).toBeChecked();
    await canEdit.click();
    await expect(canEdit).not.toBeChecked();
    await page.getByRole("button", { name: /create/i }).click();
    await expectToast(page, "Charge item definition created successfully");

    await definitionRow(page, title)
      .getByRole("link", { name: "View" })
      .click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    const details = getCardByTitle(page, "Details");
    await expect(details.getByText("Can Edit Charge Item")).toBeVisible();
    await expect(details.getByText("No", { exact: true })).toBeVisible();

    const [saved] = await findChargeItemDefinitions(facilityId, title);
    expect(
      (await getChargeItemDefinition(facilityId, saved.slug))
        .can_edit_charge_item,
    ).toBe(false);
    const { patientId, account } = await seedPatientAccount(
      facilityId,
      "Locked CID",
    );
    await applyChargeItemDefinitions(facilityId, [
      { definitionSlug: saved.slug, accountId: account.id, patientId },
    ]);
    const panel = await gotoAccountTab(
      page,
      facilityId,
      account.id,
      "charge_items",
    );
    const menu = await openChargeItemMenu(page, chargeItemRow(panel, title));
    await menu.getByRole("menuitem", { name: "Edit", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Edit Charge Item" });
    await expect(dialog).toBeVisible();
    const row = chargeItemRow(dialog, title);
    await expect(row.getByRole("textbox")).toBeDisabled();
    await expect(row.getByRole("spinbutton")).toBeDisabled();
  });
});
