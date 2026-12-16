import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { apiList, apiRequest } from "tests/helper/api";
import { FACILITY_TIME_ZONE } from "tests/helper/appointments";
import {
  createChargeItemDefinition,
  createResourceCategory,
} from "tests/helper/billing";
import { getPharmacyLocation } from "tests/helper/pharmacy";
import {
  createDeliveryOrder,
  createProductKnowledge,
  pickProductKnowledge,
  purchaseDeliveryUrl,
} from "tests/helper/supply";
import { expectToast, getCardByTitle } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

const facilityId = getFacilityId();

// The backend stores a date-only expiry at midnight in the facility's time
// zone; CI runs in UTC, where that shows as the day before.
test.use({ timezoneId: FACILITY_TIME_ZONE });

interface ProductRead {
  status: string;
  batch?: { lot_number?: string } | null;
  expiration_date?: string | null;
  standard_pack_size?: number | null;
  purchase_price?: string | null;
  charge_item_definition?: { title: string; slug: string } | null;
}

/**
 * Creates an Active product (batch) of a product knowledge with a lot
 * number, an expiry two years ahead, a standard pack size (5 by default;
 * null for none) and its own charge item definition with a base price of
 * 10. Returns its id.
 */
async function seedProduct(opts: {
  productKnowledge: { slug: string; name: string };
  lotNumber: string;
  packSize?: number | null;
}): Promise<string> {
  const definition = await createChargeItemDefinition(facilityId, {
    title: `${opts.productKnowledge.name} ${faker.string.alphanumeric(6)}`,
    amount: "10",
  });
  const expiry = new Date();
  expiry.setFullYear(expiry.getFullYear() + 2);
  const product = await apiRequest<{ id: string }>(
    "POST",
    `/api/v1/facility/${facilityId}/product/`,
    {
      status: "active",
      product_knowledge: opts.productKnowledge.slug,
      charge_item_definition: definition.slug,
      batch: { lot_number: opts.lotNumber },
      expiration_date: expiry.toISOString(),
      standard_pack_size: opts.packSize === undefined ? 5 : opts.packSize,
      extensions: {},
    },
  );
  return product.id;
}

function productPath(productId: string) {
  return `/facility/${facilityId}/settings/product/${productId}`;
}

function getProduct(productId: string) {
  return apiRequest<ProductRead>(
    "GET",
    `/api/v1/facility/${facilityId}/product/${productId}/`,
  );
}

/** The value under a label in the Product Details card of a product page. */
function productDetail(page: Page, label: string) {
  return getCardByTitle(page, "Product Details")
    .getByText(label, { exact: true })
    .locator("xpath=following-sibling::*[1]");
}

/** The heading of a product page: "Product: <id>". */
function productHeading(page: Page, productId: string) {
  return page.getByRole("heading", { name: `Product: ${productId}` });
}

/** The rows of the Products list, without the header. */
function productRows(page: Page) {
  return page.getByRole("table").locator("tbody tr");
}

/**
 * In the Edit Product form, opens Create New beside the charge item
 * definition picker and creates an Active definition with a base price of
 * 40 in `category`. Returns the sheet.
 */
async function createDefinitionFromProductForm(
  page: Page,
  definition: { title: string; category: string },
) {
  await expect(
    page.getByRole("heading", { name: "Edit Product" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Create New", exact: true }).click();
  const sheet = page.getByRole("dialog", {
    name: "Create Charge Item Definition",
  });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("textbox", { name: /^Title/ }).fill(definition.title);
  await sheet
    .getByRole("combobox")
    .filter({ hasText: "Select a category" })
    .click();
  await page.getByPlaceholder("Search categories...").fill(definition.category);
  await page
    .getByRole("option")
    .filter({ hasText: definition.category })
    .click();
  await sheet.getByLabel(/^Base Price/).fill("40");
  await sheet.getByRole("button", { name: "Create", exact: true }).click();
  return sheet;
}

function lotNumberField(page: Page) {
  return page.getByRole("textbox", { name: /^Lot Number/ });
}

test.describe("Product edit", () => {
  test.use({ storageState: "tests/.auth/user.json" });

  test("edits the batch details and shows them on the product page", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8).toUpperCase();
    const productKnowledge = await createProductKnowledge();
    const lotNumber = `E2E-LOT-${stamp}`;
    const newLotNumber = `E2E-NEW-${stamp}`;
    const productId = await seedProduct({ productKnowledge, lotNumber });
    const update = page.getByRole("button", { name: "Update", exact: true });

    await test.step("The product page shows the batch", async () => {
      await page.goto(productPath(productId));
      await expect(productHeading(page, productId)).toBeVisible();
      await expect(productDetail(page, "Status")).toHaveText("Active");
      await expect(productDetail(page, "Lot Number")).toHaveText(lotNumber);
      await expect(
        getCardByTitle(page, "Product Knowledge").getByRole("heading", {
          name: productKnowledge.name,
        }),
      ).toBeVisible();
    });

    await test.step("Cancel leaves the form without saving", async () => {
      await page.getByRole("link", { name: "Edit" }).click();
      await expect(
        page.getByRole("heading", { name: "Edit Product" }),
      ).toBeVisible();
      await expect(lotNumberField(page)).toHaveValue(lotNumber);
      await expect(update).toBeDisabled();
      await lotNumberField(page).fill(newLotNumber);
      await expect(update).toBeEnabled();
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(page).toHaveURL(productPath(productId));
      await expect(productDetail(page, "Lot Number")).toHaveText(lotNumber);
      expect((await getProduct(productId)).batch?.lot_number).toBe(lotNumber);
    });

    await test.step("Update saves the new lot, expiry, pack size and purchase price", async () => {
      await page.getByRole("link", { name: "Edit" }).click();
      await expect(lotNumberField(page)).toHaveValue(lotNumber);
      await expect(update).toBeDisabled();
      await lotNumberField(page).fill(newLotNumber);
      await page.getByLabel(/^Expiration Date/).fill("2031-06-30");
      await page
        .getByRole("spinbutton", { name: "Standard Pack Size" })
        .fill("10");
      await page.getByLabel(/^Purchase Price/).fill("12.5");
      await update.click();
      await expectToast(page, "Product updated successfully");
      await expect(page).toHaveURL(productPath(productId));
    });

    await test.step("The Product Details card shows the new details, also after a reload", async () => {
      for (const attempt of ["saved", "reloaded"]) {
        if (attempt === "reloaded") await page.reload();
        await expect(productDetail(page, "Lot Number")).toHaveText(
          newLotNumber,
        );
        await expect(productDetail(page, "Expiration Date")).toHaveText(
          "June 30th, 2031",
        );
        await expect(productDetail(page, "Standard Pack Size")).toHaveText(
          "10",
        );
        await expect(productDetail(page, "Purchase Price")).toHaveText(
          "₹12.50",
        );
        await expect(
          page.getByText(`Lot Number: ${newLotNumber}`),
        ).toBeVisible();
      }
      const product = await getProduct(productId);
      expect(product).toMatchObject({
        status: "active",
        batch: { lot_number: newLotNumber },
        standard_pack_size: 10,
      });
      expect(Number(product.purchase_price)).toBe(12.5);
    });
  });

  test("replaces the charge item definition from the picker", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const productKnowledge = await createProductKnowledge();
    const productId = await seedProduct({
      productKnowledge,
      lotNumber: `E2E-CID-${stamp.toUpperCase()}`,
    });
    const original = (await getProduct(productId)).charge_item_definition!;
    const replacement = await createChargeItemDefinition(facilityId, {
      title: `E2E Replacement price ${stamp}`,
      amount: "25",
    });
    const definitionCard = getCardByTitle(page, "Charge Item Definition");

    await test.step("The product page shows its charge item definition", async () => {
      await page.goto(productPath(productId));
      await expect(
        definitionCard.getByRole("heading", { name: original.title }),
      ).toBeVisible();
    });

    await test.step("Picking another definition replaces it", async () => {
      await page.getByRole("link", { name: "Edit" }).click();
      const picker = page
        .getByRole("combobox")
        .filter({ hasText: original.title });
      await expect(picker).toBeVisible();
      await picker.click();
      await page
        .getByPlaceholder("Search charge item definitions")
        .fill(replacement.title);
      await page
        .getByRole("option")
        .filter({ hasText: replacement.title })
        .click();
      await expect(
        page.getByRole("combobox").filter({ hasText: replacement.title }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Update", exact: true }).click();
      await expectToast(page, "Product updated successfully");
      await expect(page).toHaveURL(productPath(productId));
      await expect(
        definitionCard.getByRole("heading", { name: replacement.title }),
      ).toBeVisible();
      expect((await getProduct(productId)).charge_item_definition?.slug).toBe(
        replacement.slug,
      );
    });
  });

  test("Create New beside the charge item definition picker creates a definition", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const productKnowledge = await createProductKnowledge();
    const productId = await seedProduct({
      productKnowledge,
      lotNumber: `E2E-NEW-CID-${stamp.toUpperCase()}`,
    });
    const category = await createResourceCategory(facilityId, {
      title: `E2E Product pricing ${stamp}`,
      resourceType: "charge_item_definition",
    });
    const createdTitle = `E2E Created price ${stamp}`;

    await test.step("Create a definition from the product form", async () => {
      await page.goto(`${productPath(productId)}/edit`);
      const sheet = await createDefinitionFromProductForm(page, {
        title: createdTitle,
        category: category.title,
      });
      await expect(sheet).toBeHidden();
    });

    await test.step("The category holds the new active definition", async () => {
      const created = await apiList<{ title: string; status: string }>(
        `/api/v1/facility/${facilityId}/charge_item_definition/?category=${category.slug}&limit=10`,
      );
      expect(created.map(({ title, status }) => ({ title, status }))).toEqual([
        { title: createdTitle, status: "active" },
      ]);
    });
  });

  // Expected: after Create New, the picker shows the new definition and
  // Update saves it to the product (doc concepts/supply/product: Create New
  // "selects the new definition"). Actual: the sheet's onSuccess
  // (ProductForm.tsx:533-543) only calls form.setValue without shouldDirty
  // and never updates the picker's selected definition, so the picker keeps
  // the old title and Update stays unavailable.
  test.fixme("Create New selects the new definition, and Update saves it to the product", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const productKnowledge = await createProductKnowledge();
    const productId = await seedProduct({
      productKnowledge,
      lotNumber: `E2E-NEW-CID-${stamp.toUpperCase()}`,
    });
    const category = await createResourceCategory(facilityId, {
      title: `E2E Product pricing ${stamp}`,
      resourceType: "charge_item_definition",
    });
    const createdTitle = `E2E Created price ${stamp}`;

    await page.goto(`${productPath(productId)}/edit`);
    await createDefinitionFromProductForm(page, {
      title: createdTitle,
      category: category.title,
    });
    await expect(
      page.getByRole("combobox").filter({ hasText: createdTitle }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Update", exact: true }).click();
    await expectToast(page, "Product updated successfully");
    await expect(page).toHaveURL(productPath(productId));
    await expect(
      getCardByTitle(page, "Charge Item Definition").getByRole("heading", {
        name: createdTitle,
      }),
    ).toBeVisible();
  });

  test("an Inactive product leaves the Active list and the delivery's Existing Batches", async ({
    page,
  }) => {
    test.slow();
    const stamp = faker.string.alphanumeric(8).toUpperCase();
    const productKnowledge = await createProductKnowledge();
    const retiredLot = `E2E-OFF-${stamp}`;
    const activeLot = `E2E-ON-${stamp}`;
    const retiredId = await seedProduct({
      productKnowledge,
      lotNumber: retiredLot,
    });
    await seedProduct({ productKnowledge, lotNumber: activeLot, packSize: 20 });
    const listPath = `/facility/${facilityId}/settings/product?product_knowledge_slug=${productKnowledge.slug}`;
    const row = (lot: string) =>
      productRows(page).filter({
        has: page.getByRole("cell", { name: lot, exact: true }),
      });

    await test.step("The list shows both batches with their status, pack size and base price", async () => {
      await page.goto(listPath);
      await expect(page.getByRole("columnheader")).toHaveText([
        "Name",
        "Status",
        "Lot Number",
        "Pack Size",
        "Expires",
        "Base Price",
        "Actions",
      ]);
      await expect(productRows(page)).toHaveCount(2);
      // The newest product comes first.
      await expect(productRows(page).first()).toContainText(activeLot);
      for (const [lot, packSize] of [
        [activeLot, "20"],
        [retiredLot, "5"],
      ]) {
        const cells = row(lot).getByRole("cell");
        await expect(cells.nth(0)).toHaveText(productKnowledge.name);
        await expect(cells.nth(1)).toHaveText("Active");
        await expect(cells.nth(3)).toHaveText(packSize);
        await expect(cells.nth(5)).toHaveText("₹10.00");
      }
    });

    await test.step("Setting one batch Inactive saves it", async () => {
      await row(retiredLot).getByRole("link", { name: "Edit" }).click();
      await expect(lotNumberField(page)).toHaveValue(retiredLot);
      await page.getByRole("combobox", { name: "Status" }).click();
      await page.getByRole("option", { name: "Inactive", exact: true }).click();
      await page.getByRole("button", { name: "Update", exact: true }).click();
      await expectToast(page, "Product updated successfully");
      await expect(page).toHaveURL(productPath(retiredId));
      await expect(productDetail(page, "Status")).toHaveText("Inactive");
    });

    await test.step("The default list hides it; the Inactive filter shows it", async () => {
      await page.goto(listPath);
      await expect(productRows(page)).toHaveCount(1);
      await expect(row(activeLot)).toBeVisible();
      await page
        .locator('[data-slot="filter-select"]')
        .getByRole("button")
        .filter({ hasText: "Status" })
        .click();
      await page
        .getByRole("menuitemradio", { name: "Inactive", exact: true })
        .click();
      await expect(row(activeLot)).toHaveCount(0);
      await expect(productRows(page)).toHaveCount(1);
      await expect(row(retiredLot).getByRole("cell").nth(1)).toHaveText(
        "Inactive",
      );
    });

    await test.step("A purchase delivery offers only the Active batch", async () => {
      const pharmacy = await getPharmacyLocation(facilityId);
      const order = await createDeliveryOrder({ destination: pharmacy.id });
      await page.goto(purchaseDeliveryUrl(pharmacy.id, order.id));
      await expect(
        page.getByRole("heading", { name: order.name, exact: true }),
      ).toBeVisible();
      await page.getByRole("button", { name: /^Add Item\b/ }).click();
      await pickProductKnowledge(page, productKnowledge.name);
      await page.getByRole("button", { name: "Select Batch" }).click();
      const batches = page.getByRole("group", { name: "Existing Batches" });
      await expect(
        batches.getByRole("option").filter({ hasText: `#${activeLot}` }),
      ).toBeVisible();
      await expect(batches.getByRole("option")).toHaveCount(1);
      await expect(page.getByText(`#${retiredLot}`)).toHaveCount(0);
    });
  });

  test("a product without an expiration date cannot be saved until one is entered", async ({
    page,
  }) => {
    const productKnowledge = await createProductKnowledge();
    const lotNumber = `E2E-NOEXP-${faker.string.alphanumeric(8).toUpperCase()}`;
    const product = await apiRequest<{ id: string }>(
      "POST",
      `/api/v1/facility/${facilityId}/product/`,
      {
        status: "active",
        product_knowledge: productKnowledge.slug,
        batch: { lot_number: lotNumber },
        standard_pack_size: 5,
        extensions: {},
      },
    );
    const expiry = page.getByLabel(/^Expiration Date/);

    await test.step("Update is refused without an expiration date", async () => {
      await page.goto(`${productPath(product.id)}/edit`);
      await expect(lotNumberField(page)).toHaveValue(lotNumber);
      await expect(expiry).toHaveValue("");
      await page
        .getByRole("spinbutton", { name: "Standard Pack Size" })
        .fill("4");
      await page.getByRole("button", { name: "Update", exact: true }).click();
      await expect(
        expiry.locator("..").locator('[data-slot="form-message"]'),
      ).toHaveText("Required");
      await expect(page).toHaveURL(`${productPath(product.id)}/edit`);
      expect((await getProduct(product.id)).standard_pack_size).toBe(5);
    });

    await test.step("Update saves once an expiration date is entered", async () => {
      await expiry.fill("2032-01-31");
      await page.getByRole("button", { name: "Update", exact: true }).click();
      await expectToast(page, "Product updated successfully");
      await expect(page).toHaveURL(productPath(product.id));
      await expect(productDetail(page, "Expiration Date")).toHaveText(
        "January 31st, 2032",
      );
      await expect(productDetail(page, "Standard Pack Size")).toHaveText("4");
    });
  });

  // Expected: a product saved without a standard pack size (it is optional)
  // saves a change to another field. Actual: the form loads the API's null
  // pack size (ProductForm.tsx:235), which the schema
  // `z.number().min(0).optional()` (ProductForm.tsx:80) rejects, so Update
  // stops at "Invalid input: expected number, received null" under Standard
  // Pack Size until the user enters a pack size.
  test.fixme("a product without a pack size saves a change to its lot number", async ({
    page,
  }) => {
    const productKnowledge = await createProductKnowledge();
    const lotNumber = `E2E-NOPACK-${faker.string.alphanumeric(8).toUpperCase()}`;
    const productId = await seedProduct({
      productKnowledge,
      lotNumber,
      packSize: null,
    });

    await page.goto(`${productPath(productId)}/edit`);
    await expect(lotNumberField(page)).toHaveValue(lotNumber);
    await lotNumberField(page).fill(`${lotNumber}-B`);
    await page.getByRole("button", { name: "Update", exact: true }).click();
    await expectToast(page, "Product updated successfully");
    await expect(productDetail(page, "Lot Number")).toHaveText(
      `${lotNumber}-B`,
    );
  });
});

test.describe("Product edit as a nurse", () => {
  // care-nurse holds Nurse in the facility's root department: Nurse can read
  // products but only Facility Admin and Admin can save them.
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("a nurse sees Edit, but Care does not save the product", async ({
    page,
  }) => {
    const productKnowledge = await createProductKnowledge();
    const lotNumber = `E2E-NURSE-${faker.string.alphanumeric(8).toUpperCase()}`;
    const productId = await seedProduct({ productKnowledge, lotNumber });

    await test.step("Open Edit and change the lot number", async () => {
      await page.goto(productPath(productId));
      await expect(productDetail(page, "Lot Number")).toHaveText(lotNumber);
      await page.getByRole("link", { name: "Edit" }).click();
      await expect(lotNumberField(page)).toHaveValue(lotNumber);
      await lotNumberField(page).fill(`${lotNumber}-X`);
    });

    await test.step("Update is refused and the lot number is unchanged", async () => {
      const save = page.waitForResponse(
        (res) =>
          res.request().method() === "PUT" &&
          new URL(res.url()).pathname.endsWith(`/product/${productId}/`),
      );
      await page.getByRole("button", { name: "Update", exact: true }).click();
      expect((await save).status()).toBe(403);
      await expectToast(page, "Cannot write product");
      await expect(page).toHaveURL(`${productPath(productId)}/edit`);
      expect((await getProduct(productId)).batch?.lot_number).toBe(lotNumber);
    });
  });
});
