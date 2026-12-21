import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { apiList, apiRequest } from "tests/helper/api";
import {
  createChargeItemDefinition,
  createResourceCategory,
} from "tests/helper/billing";
import { locationStock, setDeliveryOrderStatus } from "tests/helper/inventory";
import { getPharmacyLocation } from "tests/helper/pharmacy";
import {
  addPurchaseDeliveryItem,
  createDeliveryOrder,
  createProductKnowledge,
  deliveryItemsTable,
  deliveryOrderStatus,
  detailValue,
  locationPath,
  pickProductKnowledge,
  purchaseDeliveryUrl,
} from "tests/helper/supply";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Sale prices set on a purchase delivery's item, as a facility admin: a new
 * price for a batch already in stock makes a second product of the batch
 * (the stock already received keeps its price), and a tax-inclusive MRP sets
 * the base price of a new batch.
 */

test.use({ storageState: "tests/.auth/facilityAdmin.json" });

const facilityId = getFacilityId();

interface PriceComponentRead {
  monetary_component_type: string;
  amount?: string | null;
  factor?: string | null;
  code?: { code: string; system?: string; display?: string } | null;
}

interface ProductRead {
  id: string;
  batch?: { lot_number?: string } | null;
  standard_pack_size?: number | null;
  purchase_price?: string | null;
  charge_item_definition?: {
    slug: string;
    price_components: PriceComponentRead[];
  } | null;
}

function pendingChanges(page: Page) {
  return page.getByRole("form", { name: "Pending changes", exact: true });
}

function itemPrice(form: Locator) {
  return form.getByRole("spinbutton", { name: "Item Price", exact: true });
}

/** The products (batches) of a product knowledge, oldest first. */
function listProducts(productKnowledgeSlug: string) {
  return apiList<ProductRead>(
    `/api/v1/facility/${facilityId}/product/?product_knowledge=${productKnowledgeSlug}&ordering=created_date&limit=100`,
  );
}

function basePrice(product: ProductRead) {
  return Number(
    product.charge_item_definition?.price_components.find(
      ({ monetary_component_type }) => monetary_component_type === "base",
    )?.amount,
  );
}

/**
 * Puts `quantity` units of a new batch in stock at a store, received on a
 * completed purchase delivery. Its price (base `price`) is in a charge item
 * category, as a batch bought before always is: a batch whose price has no
 * category makes the delivery row ask for one.
 */
async function stockBatch(locationId: string, quantity: number, price: string) {
  const stamp = faker.string.alphanumeric(8).toUpperCase();
  const productKnowledge = await createProductKnowledge(
    `E2E Repriced item ${stamp}`,
  );
  const category = await createResourceCategory(facilityId, {
    title: `E2E Repriced pricing ${stamp}`,
    resourceType: "charge_item_definition",
  });
  const definition = await createChargeItemDefinition(facilityId, {
    title: `${productKnowledge.name} price`,
    amount: price,
    category: category.slug,
  });
  const expiry = new Date();
  expiry.setFullYear(expiry.getFullYear() + 2);
  const lotNumber = `E2E-${stamp}`;
  const product = await apiRequest<{ id: string }>(
    "POST",
    `/api/v1/facility/${facilityId}/product/`,
    {
      status: "active",
      product_knowledge: productKnowledge.slug,
      charge_item_definition: definition.slug,
      batch: { lot_number: lotNumber },
      expiration_date: expiry.toISOString(),
      extensions: {},
    },
  );
  const order = await createDeliveryOrder({ destination: locationId });
  const item = await addPurchaseDeliveryItem(order.id, {
    productId: product.id,
    quantity,
  });
  await setDeliveryOrderStatus(facilityId, order.id, "pending");
  await apiRequest("POST", `/api/v1/supply_delivery/upsert/`, {
    datapoints: [
      {
        id: item.id,
        status: "completed",
        supplied_item: product.id,
        supplied_item_quantity: String(quantity),
        supplied_item_condition: "normal",
        supplied_item_type: "product",
        extensions: {},
      },
    ],
  });
  await setDeliveryOrderStatus(facilityId, order.id, "completed");
  expect(await locationStock(product.id, locationId)).toBe(quantity);
  return {
    productKnowledge,
    productId: product.id,
    lotNumber,
    chargeItemDefinitionSlug: definition.slug,
  };
}

/** Approves the delivery, receives every item into stock and completes it. */
async function approveReceiveAndComplete(page: Page) {
  await page.getByRole("button", { name: /^Mark as Approved\b/ }).click();
  await expectAndDismissToast(page, "Order marked as approved successfully.");
  await expect(detailValue(page, "Status")).toHaveText("Pending");
  await page.getByRole("button", { name: /^Receive & Update Stock/ }).click();
  const dialog = page.getByRole("dialog", { name: "Receive & Update Stock" });
  await expect(dialog.getByRole("radio", { name: "Completed" })).toBeChecked();
  await dialog.getByRole("button", { name: /^Confirm/ }).click();
  await expectAndDismissToast(page, "Supply deliveries updated successfully");
  await page.getByRole("button", { name: /^Mark as Completed/ }).click();
  await expectToast(page, "Order successfully marked as Completed");
  await expect(detailValue(page, "Status")).toHaveText("Completed");
}

test.describe("Purchase delivery pricing", () => {
  test("a new price for a batch in stock makes a second product; the stock received earlier keeps its price", async ({
    page,
  }) => {
    test.slow();
    const pharmacy = await getPharmacyLocation(facilityId);
    const stock = await stockBatch(pharmacy.id, 10, "10");
    const order = await createDeliveryOrder({ destination: pharmacy.id });
    const form = pendingChanges(page);
    let newProduct: ProductRead | undefined;

    await test.step("Select Batch offers the batch in stock under Existing Batches", async () => {
      await page.goto(purchaseDeliveryUrl(pharmacy.id, order.id));
      await expect(
        page.getByRole("heading", { name: order.name, exact: true }),
      ).toBeVisible();
      await page.getByRole("button", { name: /^Add Item\b/ }).click();
      await pickProductKnowledge(page, stock.productKnowledge.name);
      await form.getByRole("button", { name: "Select Batch" }).click();
      const batches = page.getByRole("group", { name: /Existing Batches/ });
      await expect(batches).toBeVisible();
      // The badge counts what the store holds of it.
      await expect(
        batches
          .getByRole("option")
          .filter({ hasText: `#${stock.lotNumber}` })
          .getByText(/^10(?:\.00)? count$/),
      ).toBeVisible();
      await batches
        .getByRole("option")
        .filter({ hasText: `#${stock.lotNumber}` })
        .click();
      await expect(form.getByPlaceholder("Batch #")).toHaveValue(
        stock.lotNumber,
      );
      await expect(itemPrice(form)).toHaveValue(/^10(?:\.0+)?$/);
    });

    await test.step("A new Item Price and TPR are saved as a second product of the same lot", async () => {
      await form
        .getByRole("spinbutton", { name: "Pack Size", exact: true })
        .fill("5");
      await form
        .getByRole("spinbutton", { name: "Pack Qty", exact: true })
        .fill("2");
      await itemPrice(form).fill("15");
      // A new price makes a new product of the batch.
      await expect(form.getByText("New", { exact: true })).toBeVisible();
      await form
        .getByRole("spinbutton", { name: "TPR", exact: true })
        .fill("40");
      await form.getByRole("button", { name: /^Save Changes\b/ }).click();
      await expectAndDismissToast(page, "1 item created successfully");
      await expect(form).toBeHidden();

      const products = await listProducts(stock.productKnowledge.slug);
      expect(products).toHaveLength(2);
      expect(products[0].id).toBe(stock.productId);
      newProduct = products[1];
      expect(newProduct.batch?.lot_number).toBe(stock.lotNumber);
      expect(basePrice(products[0])).toBe(10);
      expect(basePrice(newProduct)).toBe(15);
      expect(newProduct.charge_item_definition?.slug).not.toBe(
        stock.chargeItemDefinitionSlug,
      );
      expect(Number(newProduct.purchase_price)).toBe(8);
    });

    await test.step("Approving, receiving and completing puts the new product in stock", async () => {
      await approveReceiveAndComplete(page);
      await expect(
        deliveryItemsTable(page)
          .getByRole("row")
          .filter({ hasText: stock.productKnowledge.name }),
      ).toContainText("Completed");
      expect(await locationStock(newProduct!.id, pharmacy.id)).toBe(10);
      expect(await locationStock(stock.productId, pharmacy.id)).toBe(10);
    });

    await test.step("Settings > Products lists both products of the lot with their own prices", async () => {
      await page.goto(
        `/facility/${facilityId}/settings/product?product_knowledge_slug=${stock.productKnowledge.slug}`,
      );
      const rows = page
        .getByRole("table")
        .locator("tbody tr")
        .filter({ hasText: stock.productKnowledge.name });
      await expect(rows).toHaveCount(2);
      // Columns: Name, Status, Lot Number, Pack Size, Expires, Base Price
      for (const row of await rows.all()) {
        await expect(row.getByRole("cell").nth(2)).toHaveText(stock.lotNumber);
      }
      await expect(
        rows.filter({ has: page.getByRole("cell", { name: "₹10.00" }) }),
      ).toHaveCount(1);
      await expect(
        rows.filter({ has: page.getByRole("cell", { name: "₹15.00" }) }),
      ).toHaveCount(1);
    });

    await test.step("Inventory > Items keeps the earlier stock at its old Base Price", async () => {
      await page.goto(
        `${locationPath(pharmacy.id)}/inventory/summary?product_knowledge_id=${stock.productKnowledge.id}`,
      );
      const rows = page
        .getByRole("row")
        .filter({ hasText: stock.productKnowledge.name });
      await expect(rows).toHaveCount(2);
      // Columns: Product, Net Content, Status, Expiration Date, Batch, Base Price
      const oldStock = rows.filter({
        has: page.getByRole("cell", { name: "₹10.00", exact: true }),
      });
      const newStock = rows.filter({
        has: page.getByRole("cell", { name: "₹15.00", exact: true }),
      });
      await expect(oldStock.getByRole("cell").nth(1)).toHaveText(
        /^10\.00\s*count$/,
      );
      await expect(oldStock.getByRole("cell").nth(4)).toHaveText(
        stock.lotNumber,
      );
      await expect(newStock.getByRole("cell").nth(1)).toHaveText(
        /^10\.00\s*count$/,
      );
      await expect(newStock.getByRole("cell").nth(4)).toHaveText(
        stock.lotNumber,
      );
    });
  });

  test("a tax-inclusive MRP sets and locks the Item Price of a new batch, and the price keeps tax, discount and MRP", async ({
    page,
  }) => {
    test.slow();
    const pharmacy = await getPharmacyLocation(facilityId);
    const stamp = faker.string.alphanumeric(8).toUpperCase();
    const productKnowledge = await createProductKnowledge(
      `E2E MRP item ${stamp}`,
    );
    const category = await createResourceCategory(facilityId, {
      title: `E2E MRP pricing ${stamp}`,
      resourceType: "charge_item_definition",
    });
    const order = await createDeliveryOrder({ destination: pharmacy.id });
    const batch = `MRP-${stamp}`;
    const form = pendingChanges(page);

    await page.goto(purchaseDeliveryUrl(pharmacy.id, order.id));
    await expect(
      page.getByRole("heading", { name: order.name, exact: true }),
    ).toBeVisible();

    await test.step("Fill a new batch with Pack Size 10 and MRP 112", async () => {
      await page.getByRole("button", { name: /^Add Item\b/ }).click();
      await pickProductKnowledge(page, productKnowledge.name);
      await form.getByPlaceholder("Batch #").fill(batch);
      await page
        .getByRole("option", { name: `Create batch: ${batch}`, exact: true })
        .click();
      await expect(form.getByText("New", { exact: true })).toBeVisible();
      await form.locator('input[type="date"]').fill("2031-06-30");
      // The category comes first: choosing one replaces the taxes with its own.
      await form
        .getByRole("combobox")
        .filter({ hasText: "Select a category" })
        .click();
      await page.getByPlaceholder("Search categories...").fill(category.title);
      await page
        .getByRole("option")
        .filter({ hasText: category.title })
        .click();
      await form
        .getByRole("spinbutton", { name: "Pack Size", exact: true })
        .fill("10");
      await form
        .getByRole("spinbutton", { name: "Pack Qty", exact: true })
        .fill("2");
      // The MRP column (the instance's informational price) follows Item Price.
      await itemPrice(form)
        .locator("xpath=ancestor::td[1]/following-sibling::td[1]//input")
        .fill("112");
      await form
        .getByRole("spinbutton", { name: "TPR", exact: true })
        .fill("80");
    });

    await test.step("Add tax 12% and Add discount", async () => {
      await form.getByRole("button", { name: /Add tax/ }).click();
      const taxes = page.getByRole("dialog").filter({
        has: page.getByPlaceholder("Search for tax code"),
      });
      await taxes.getByPlaceholder("Search for tax code").fill("igst");
      await taxes.getByRole("radio", { name: /^12(?:\.00)?%$/ }).click();
      await taxes.getByRole("button", { name: "Done" }).click();
      await expect(taxes).toBeHidden();
      await expect(
        form.getByRole("button", { name: /IGST @ 12(?:\.00)?%/ }),
      ).toBeVisible();

      await form
        .getByRole("button", { name: "Select discount components" })
        .click();
      const discounts = page.getByRole("dialog").filter({
        has: page.getByPlaceholder("Search for discount code"),
      });
      // The checkbox has no name: it is the one in the discount's row.
      await discounts
        .getByText("Old Age Discount", { exact: true })
        .locator("xpath=ancestor::div[.//*[@role='checkbox']][1]")
        .getByRole("checkbox")
        .check();
      await discounts.getByRole("button", { name: "Done" }).click();
      await expect(discounts).toBeHidden();
      await expect(
        form.getByRole("button", { name: "Select discount components" }),
      ).toContainText(/Discount: 10(?:\.00)?%/);
    });

    await test.step("Tax Inclusive makes the Item Price 112 / 1.12 / 10 = 10.00 and locks it", async () => {
      await expect(itemPrice(form)).toBeEnabled();
      await form
        .getByRole("checkbox", { name: "Tax Inclusive", exact: true })
        .check();
      await expect(itemPrice(form)).toHaveValue("10.00");
      await expect(itemPrice(form)).toBeDisabled();
    });

    await test.step("Saving gives the new product base price 10, the tax, the discount and MRP 112", async () => {
      await form.getByRole("button", { name: /^Save Changes\b/ }).click();
      await expectToast(page, "1 item created successfully");
      await expect(form).toBeHidden();
      expect(await deliveryOrderStatus(order.id)).toBe("draft");
      const [product] = await listProducts(productKnowledge.slug);
      expect(product.batch?.lot_number).toBe(batch);
      expect(product.standard_pack_size).toBe(10);
      const components = product.charge_item_definition!.price_components;
      const ofType = (type: string) =>
        components.filter(
          ({ monetary_component_type }) => monetary_component_type === type,
        );
      expect(ofType("base").map(({ amount }) => Number(amount))).toEqual([10]);
      expect(
        ofType("tax").map(({ code, factor }) => [code?.code, Number(factor)]),
      ).toEqual([["igst", 12]]);
      expect(
        ofType("discount").map(({ code, factor }) => [
          code?.code,
          Number(factor),
        ]),
      ).toEqual([["oldage", 10]]);
      expect(
        ofType("informational").map(({ code, amount }) => [
          code?.code,
          Number(amount),
        ]),
      ).toEqual([["mrp", 112]]);
    });
  });
});
