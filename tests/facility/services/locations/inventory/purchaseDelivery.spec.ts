import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { apiList, apiRequest } from "tests/helper/api";
import { createResourceCategory, createTagConfig } from "tests/helper/billing";
import { createFacility } from "tests/helper/facilitySeed";
import {
  createPurchaseOrder,
  createSupplier,
  locationStock,
  seedStock,
  setDeliveryOrderStatus,
} from "tests/helper/inventory";
import { createLocation } from "tests/helper/locations";
import { getPharmacyLocation } from "tests/helper/pharmacy";
import {
  addInternalDeliveryItem,
  addPurchaseDeliveryItem,
  chooseAutocompleteOption,
  createDeliveryOrder,
  createProduct,
  createProductKnowledge,
  deliveryItemsTable,
  deliveryOrderStatus,
  detailValue,
  getLocationByName,
  inventoryItemId,
  listDeliveryItems,
  locationPath,
  orderRow,
  pickProductKnowledge,
  purchaseDeliveryUrl,
  purchaseOrderUrl,
} from "tests/helper/supply";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

interface ProductRead {
  id: string;
  status: string;
  batch?: { lot_number?: string } | null;
  standard_pack_size?: number | null;
  purchase_price?: string | null;
  charge_item_definition?: {
    title: string;
    category?: { slug: string } | null;
    price_components: { monetary_component_type: string; amount?: string }[];
  } | null;
}

function pendingChanges(page: Page) {
  return page.getByRole("form", { name: "Pending changes", exact: true });
}

/** The saved item row of a product knowledge on a delivery page. */
function itemRow(page: Page, productName: string) {
  return deliveryItemsTable(page)
    .getByRole("row")
    .filter({
      has: page.getByRole("link", { name: productName, exact: true }),
    });
}

/** The ⋮ menu beside Receive & Update Stock (it has no accessible name). */
function receiveMenu(page: Page) {
  return page
    .getByRole("button", { name: /^Receive & Update Stock/ })
    .locator("xpath=following-sibling::button[1]");
}

test.describe("Purchase deliveries", () => {
  test("a new batch is created from the delivery row and appears as an Active product", async ({
    page,
  }) => {
    test.slow();
    const pharmacy = await getPharmacyLocation(facilityId);
    const stamp = faker.string.alphanumeric(8).toUpperCase();
    const productKnowledge = await createProductKnowledge(
      `E2E New batch item ${stamp}`,
    );
    const category = await createResourceCategory(facilityId, {
      title: `E2E Supply pricing ${stamp}`,
      resourceType: "charge_item_definition",
    });
    const order = await createDeliveryOrder({ destination: pharmacy.id });
    const batch = `NB-${stamp}`;
    const form = pendingChanges(page);
    const save = form.getByRole("button", { name: /^Save Changes\b/ });

    await page.goto(purchaseDeliveryUrl(pharmacy.id, order.id));
    await expect(
      page.getByRole("heading", { name: order.name, exact: true }),
    ).toBeVisible();

    await test.step("A product with no earlier batch needs every batch detail", async () => {
      await page.getByRole("button", { name: /^Add Item\b/ }).click();
      await pickProductKnowledge(page, productKnowledge.name);
      await expect(form.getByPlaceholder("Batch #")).toHaveValue("");
      await form
        .getByRole("spinbutton", { name: "Pack Size", exact: true })
        .fill("5");
      await form
        .getByRole("spinbutton", { name: "Pack Qty", exact: true })
        .fill("2");
      await expect(
        form.getByRole("spinbutton", { name: "Qty", exact: true }),
      ).toHaveValue(/^10(?:\.0+)?$/);
      await save.click();
      await expectToast(page, "Batch number is required at row 1");
    });

    await test.step("Typing a batch number offers Create batch and marks the row New", async () => {
      await form.getByPlaceholder("Batch #").fill(batch);
      await page
        .getByRole("option", { name: `Create batch: ${batch}`, exact: true })
        .click();
      await expect(form.getByText("New", { exact: true })).toBeVisible();
      await save.click();
      await expectToast(page, "Expiry date is required at row 1");

      await form.locator('input[type="date"]').fill("2031-06-30");
      await save.click();
      await expectToast(page, "Category is required at row 1");

      await form
        .getByRole("combobox")
        .filter({ hasText: "Select a category" })
        .click();
      await page.getByPlaceholder("Search categories...").fill(category.title);
      await page
        .getByRole("option")
        .filter({ hasText: category.title })
        .click();
      await expect(
        form.getByRole("combobox").filter({ hasText: category.title }),
      ).toBeVisible();
    });

    await test.step("Saving creates the batch and an In Progress item", async () => {
      await form
        .getByRole("spinbutton", { name: "Item Price", exact: true })
        .fill("12");
      await form
        .getByRole("spinbutton", { name: "TPR", exact: true })
        .fill("40");
      await save.click();
      await expectToast(page, "1 item created successfully");
      await expect(form).toBeHidden();
      await expect(
        page.getByText("Items to Receive", { exact: true }),
      ).toBeVisible();
      const row = itemRow(page, productKnowledge.name);
      await expect(row).toHaveCount(1);
      await expect(row).toContainText("In Progress");
      await expect(row).toContainText("Normal");
      await expect(row).toContainText("30/06/2031");
    });

    const [product] = await apiList<ProductRead>(
      `/api/v1/facility/${facilityId}/product/?product_knowledge=${productKnowledge.slug}&limit=10`,
    );

    await test.step("The new batch has its own price and nothing is in stock yet", async () => {
      expect(product.status).toBe("active");
      expect(product.batch?.lot_number).toBe(batch);
      expect(product.standard_pack_size).toBe(5);
      expect(Number(product.purchase_price)).toBe(8);
      expect(product.charge_item_definition?.title).toBe(
        `${productKnowledge.name} - ${batch}`,
      );
      expect(product.charge_item_definition?.category?.slug).toBe(
        category.slug,
      );
      expect(
        Number(
          product.charge_item_definition?.price_components.find(
            (component) => component.monetary_component_type === "base",
          )?.amount,
        ),
      ).toBe(12);
      expect(await locationStock(product.id, pharmacy.id)).toBe(0);
    });

    await test.step("The item opens the new product in Settings", async () => {
      await itemRow(page, productKnowledge.name)
        .getByRole("link", { name: productKnowledge.name, exact: true })
        .click();
      await expect(page).toHaveURL(
        new RegExp(`/settings/product/${product.id}$`),
      );
      const details = page
        .locator('[data-slot="card"]')
        .filter({ hasText: "Product Details" });
      await expect(details).toContainText("Active");
      await expect(details).toContainText(batch);
      await expect(details).toContainText("June 30th, 2031");
      await expect(
        page.getByText(`${productKnowledge.name} - ${batch}`),
      ).toBeVisible();

      await page.goto(
        `/facility/${facilityId}/settings/product?product_knowledge_slug=${productKnowledge.slug}`,
      );
      const productRow = page.getByRole("row").filter({ hasText: batch });
      await expect(productRow).toHaveCount(1);
      await expect(productRow).toContainText(productKnowledge.name);
      await expect(productRow).toContainText("Active");
      await expect(productRow).toContainText("June 30th, 2031");
    });
  });

  // Expected: an emptied Item Price is refused with the row toast "Unit price
  // is required at row 1" (doc add-product-instance step). Actual: clearing
  // the field stores "" (DeliveryMonetaryInput.tsx:41), which fails the zod
  // rule in AddSupplyDeliveryForm.tsx:121-130 before the row checks run
  // (:692), so Care shows the generic "Please fix the errors in the
  // highlighted fields…" with no field highlighted.
  test.fixme("an emptied Item Price is refused with a row message", async ({
    page,
  }) => {
    const pharmacy = await getPharmacyLocation(facilityId);
    const stamp = faker.string.alphanumeric(8).toUpperCase();
    const productKnowledge = await createProductKnowledge(
      `E2E Price item ${stamp}`,
    );
    const category = await createResourceCategory(facilityId, {
      title: `E2E Supply pricing ${stamp}`,
      resourceType: "charge_item_definition",
    });
    const order = await createDeliveryOrder({ destination: pharmacy.id });
    const form = pendingChanges(page);

    await page.goto(purchaseDeliveryUrl(pharmacy.id, order.id));
    await page.getByRole("button", { name: /^Add Item\b/ }).click();
    await pickProductKnowledge(page, productKnowledge.name);
    await form.getByPlaceholder("Batch #").fill(`NB-${stamp}`);
    await page
      .getByRole("option", { name: `Create batch: NB-${stamp}`, exact: true })
      .click();
    await form.locator('input[type="date"]').fill("2031-06-30");
    await form
      .getByRole("combobox")
      .filter({ hasText: "Select a category" })
      .click();
    await page.getByPlaceholder("Search categories...").fill(category.title);
    await page.getByRole("option").filter({ hasText: category.title }).click();
    await form
      .getByRole("spinbutton", { name: "Pack Qty", exact: true })
      .fill("1");
    await form
      .getByRole("spinbutton", { name: "Item Price", exact: true })
      .clear();
    await form.getByRole("button", { name: /^Save Changes\b/ }).click();
    await expectToast(page, "Unit price is required at row 1");
    expect(await listDeliveryItems(order.id)).toHaveLength(0);
  });

  // Expected: Create without a Vendor/Distributor shows "Supplier is
  // required" under the field (doc create-purchase-delivery). Actual: the
  // field starts undefined (DeliveryOrderForm.tsx:111), so zod reports its
  // generic "Required" instead of the schema's message (:42).
  test.fixme("a purchase delivery needs a supplier", async ({ page }) => {
    const pharmacy = await getPharmacyLocation(facilityId);
    const deliveriesPath = `${locationPath(pharmacy.id)}/inventory/external/deliveries/incoming`;
    await page.goto(`${deliveriesPath}/new`);
    await page
      .getByRole("textbox", { name: "Name" })
      .fill(`E2E No supplier ${faker.string.alphanumeric(8)}`);
    await page.getByRole("button", { name: /^Create\b/ }).click();
    await expect(page.getByText("Supplier is required")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${deliveriesPath}/new$`));
  });

  // Expected: Create Delivery Order fills Vendor/Distributor with the
  // purchase order's supplier (doc create-purchase-delivery). Actual: the
  // field lists only the first page of suppliers (14, oldest first;
  // DeliveryOrderRoutingField.tsx:40-47), so a newer supplier is saved but
  // the field shows "Select Vendor/Distributor".
  test.fixme("Create Delivery Order shows the order's supplier", async ({
    page,
  }) => {
    const pharmacy = await getPharmacyLocation(facilityId);
    // More suppliers than the field's first page, all older than the order's
    for (let i = 0; i < 14; i++) await createSupplier();
    const purchaseOrder = await createPurchaseOrder({
      status: "pending",
      items: [
        {
          productKnowledgeId: (await createProductKnowledge()).id,
          quantity: 1,
        },
      ],
    });
    const supplier = await apiRequest<{ name: string }>(
      "GET",
      `/api/v1/organization/${purchaseOrder.supplierId}/`,
    );
    await page.goto(purchaseOrderUrl(pharmacy.id, purchaseOrder.id));
    await page.getByRole("link", { name: /^Create Delivery Order/ }).click();
    await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue(
      purchaseOrder.name,
    );
    await expect(
      page.getByRole("combobox", { name: "Vendor/Distributor" }),
    ).toContainText(supplier.name);
  });

  test("creates a draft delivery from a pending purchase order and edits its name and note", async ({
    page,
  }) => {
    test.slow();
    const pharmacy = await getPharmacyLocation(facilityId);
    const stamp = faker.string.alphanumeric(8);
    const productKnowledge = await createProductKnowledge();
    const purchaseOrder = await createPurchaseOrder({
      status: "pending",
      name: `E2E PO ${stamp}`,
      note: `Deliver by Friday ${stamp}`,
      items: [{ productKnowledgeId: productKnowledge.id, quantity: 6 }],
    });
    const supplier = await apiRequest<{ name: string }>(
      "GET",
      `/api/v1/organization/${purchaseOrder.supplierId}/`,
    );
    const otherSupplier = await createSupplier();
    const deliveriesPath = `${locationPath(pharmacy.id)}/inventory/external/deliveries/incoming`;

    await test.step("Create Delivery Order fills the delivery from the order", async () => {
      await page.goto(purchaseOrderUrl(pharmacy.id, purchaseOrder.id));
      await page.getByRole("link", { name: /^Create Delivery Order/ }).click();
      await expect(page).toHaveURL(/supplyOrder=/);
      await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue(
        purchaseOrder.name,
      );
      await expect(page.getByRole("textbox", { name: /^Note/ })).toHaveValue(
        `Deliver by Friday ${stamp}`,
      );
      // The vendor comes from the order too: the new delivery's Supplier
      // below. (The field may not show it; see the fixme test above.)
      await page.getByRole("button", { name: /^Create\b/ }).click();
      await expectToast(page, "Order created successfully");
      await expect(
        page.getByRole("heading", { name: purchaseOrder.name, exact: true }),
      ).toBeVisible();
      await expect(detailValue(page, "Status")).toHaveText("Draft");
      await expect(detailValue(page, "Deliver To")).toHaveText("Pharmacy");
      await expect(detailValue(page, "Supplier")).toHaveText(supplier.name);
      await expect(detailValue(page, "Note")).toHaveText(
        `Deliver by Friday ${stamp}`,
      );
      await expect(
        page.getByRole("button", { name: /^Load from order \(1 items\)/i }),
      ).toBeVisible();
      // Nothing to approve until an item is saved.
      await expect(
        page.getByRole("button", { name: /^Mark as Approved\b/ }),
      ).toBeDisabled();
    });

    const deliveryId = new URL(page.url()).pathname.split("/").at(-1)!;

    await test.step("The new delivery is listed under Created", async () => {
      await page.goto(deliveriesPath);
      await expect(page.getByRole("tab", { name: "Created" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await chooseAutocompleteOption(
        page,
        page.getByRole("combobox").filter({ hasText: "Search by supplier" }),
        "Search vendor",
        supplier.name,
      );
      const row = orderRow(page, purchaseOrder.name);
      await expect(row).toContainText(supplier.name);
      await expect(row).toContainText("Pharmacy");
      await expect(row).toContainText("Draft");
    });

    const newName = `E2E Delivery renamed ${stamp}`;

    await test.step("Edit Order saves the name and note but not a new supplier", async () => {
      await page.goto(purchaseDeliveryUrl(pharmacy.id, deliveryId));
      await page.getByRole("link", { name: /^Edit Order/ }).click();
      await expect(
        page.getByRole("heading", { name: "Edit Delivery" }),
      ).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue(
        purchaseOrder.name,
      );
      await page.getByRole("textbox", { name: "Name" }).fill(newName);
      await page
        .getByRole("textbox", { name: /^Note/ })
        .fill(`Second note ${stamp}`);
      await chooseAutocompleteOption(
        page,
        page.getByRole("combobox", { name: "Vendor/Distributor" }),
        "Search vendor",
        otherSupplier.name,
      );
      await page.getByRole("button", { name: /^Save\b/ }).click();
      await expectToast(page, "Order updated successfully");
      await expect(
        page.getByRole("heading", { name: newName, exact: true }),
      ).toBeVisible();
      await expect(detailValue(page, "Note")).toHaveText(
        `Second note ${stamp}`,
      );
      await expect(detailValue(page, "Supplier")).toHaveText(supplier.name);
      await expect(detailValue(page, "Status")).toHaveText("Draft");
    });

    await test.step("Edit Order waits while an item is unsaved", async () => {
      await page.getByRole("button", { name: /^Add Item\b/ }).click();
      await page.keyboard.press("Escape");
      await expect(pendingChanges(page)).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Edit Order", exact: true }),
      ).toBeDisabled();
      await expect(
        page.getByText(
          "Save or discard your item changes before updating this order.",
        ),
      ).toBeVisible();
      await pendingChanges(page)
        .getByRole("button", { name: "Discard Changes" })
        .click();
      await expect(
        page.getByRole("link", { name: /^Edit Order/ }),
      ).toBeVisible();
    });

    await test.step("Once approved the delivery can no longer be edited", async () => {
      await addPurchaseDeliveryItem(deliveryId, {
        productId: await createProduct({ productKnowledge }),
        quantity: 6,
      });
      await page.reload();
      await expect(itemRow(page, productKnowledge.name)).toHaveCount(1);
      await page.getByRole("button", { name: /^Mark as Approved\b/ }).click();
      await expectToast(page, "Order marked as approved successfully.");
      await expect(detailValue(page, "Status")).toHaveText("Pending");
      await expect(page.getByRole("link", { name: /^Edit Order/ })).toHaveCount(
        0,
      );
      await expect(
        page.getByRole("button", { name: /^Add Item\b/ }),
      ).toHaveCount(0);
      expect(await deliveryOrderStatus(deliveryId)).toBe("pending");
    });
  });

  test("receives Damaged and Abandoned items and completes the delivery", async ({
    page,
  }) => {
    test.slow();
    const pharmacy = await getPharmacyLocation(facilityId);
    const [damaged, abandoned, normal] = await Promise.all(
      ["Damaged", "Abandoned", "Normal"].map((kind) =>
        createProductKnowledge(
          `E2E Receive ${kind} ${faker.string.alphanumeric(8)}`,
        ),
      ),
    );
    const supplier = await createSupplier();
    const order = await createDeliveryOrder({
      destination: pharmacy.id,
      supplier: supplier.id,
    });
    const products: Record<string, string> = {};
    for (const [knowledge, quantity] of [
      [damaged, 4],
      [abandoned, 6],
      [normal, 8],
    ] as const) {
      products[knowledge.name] = await createProduct({
        productKnowledge: knowledge,
      });
      await addPurchaseDeliveryItem(order.id, {
        productId: products[knowledge.name],
        quantity,
      });
    }
    const checkbox = (name: string) =>
      itemRow(page, name).getByRole("checkbox");
    const receive = page.getByRole("button", {
      name: /^Receive & Update Stock/,
    });
    const complete = page.getByRole("button", { name: /^Mark as Completed/ });

    await page.goto(purchaseDeliveryUrl(pharmacy.id, order.id));

    await test.step("Approving the delivery lets the store receive it", async () => {
      await page.getByRole("button", { name: /^Mark as Approved\b/ }).click();
      await expectToast(page, "Order marked as approved successfully.");
      await expect(detailValue(page, "Status")).toHaveText("Pending");
      // Every item to receive starts selected.
      for (const knowledge of [damaged, abandoned, normal]) {
        await expect(checkbox(knowledge.name)).toBeChecked();
      }
    });

    await test.step("Nothing can be received with no item selected", async () => {
      await deliveryItemsTable(page)
        .getByRole("row")
        .first()
        .getByRole("checkbox")
        .uncheck();
      await expect(receive).toBeDisabled();
      await receiveMenu(page).click();
      await expect(
        page.getByRole("menuitem", { name: "Mark as Damaged" }),
      ).toBeDisabled();
      await expect(
        page.getByRole("menuitem", { name: "Mark as Abandoned" }),
      ).toBeDisabled();
      await page.keyboard.press("Escape");
    });

    await test.step("Mark as Damaged receives an item as Completed and Damaged", async () => {
      await checkbox(damaged.name).check();
      await receiveMenu(page).click();
      await page.getByRole("menuitem", { name: "Mark as Damaged" }).click();
      await expectAndDismissToast(
        page,
        "Supply deliveries updated successfully",
      );
      await expect(itemRow(page, damaged.name)).toContainText("Completed");
      await expect(itemRow(page, damaged.name)).toContainText("Damaged");
      await expect(checkbox(damaged.name)).toHaveCount(0);
    });

    await test.step("A receipt marked Abandoned hides the condition and leaves the list", async () => {
      await checkbox(abandoned.name).check();
      await receive.click();
      const dialog = page.getByRole("dialog", {
        name: "Receive & Update Stock",
      });
      await expect(dialog).toContainText(
        "Apply the following updates to 1 selected items.",
      );
      await expect(dialog.getByText("Item Condition?")).toBeVisible();
      await dialog.getByRole("radio", { name: "Abandoned" }).click();
      await expect(dialog.getByText("Item Condition?")).toBeHidden();
      await dialog.getByRole("button", { name: /^Confirm/ }).click();
      await expectAndDismissToast(
        page,
        "Supply deliveries updated successfully",
      );
      await expect(itemRow(page, abandoned.name)).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Show cancelled items (1)" }),
      ).toBeVisible();
      await expect(complete).toBeDisabled();
    });

    await test.step("Receiving the last item lets the delivery complete", async () => {
      await checkbox(normal.name).check();
      await receive.click();
      const dialog = page.getByRole("dialog", {
        name: "Receive & Update Stock",
      });
      await expect(
        dialog.getByRole("radio", { name: "Completed" }),
      ).toBeChecked();
      await expect(dialog.getByRole("radio", { name: "Normal" })).toBeChecked();
      await dialog.getByRole("button", { name: /^Confirm/ }).click();
      await expectToast(page, "Supply deliveries updated successfully");
      await expect(itemRow(page, normal.name)).toContainText("Completed");
      await expect(itemRow(page, normal.name)).toContainText("Normal");

      await complete.click();
      await expectToast(page, "Order successfully marked as Completed");
      await expect(detailValue(page, "Status")).toHaveText("Completed");
      await expect(
        page.getByText("Items updated to stock", { exact: true }),
      ).toBeVisible();
      await expect(deliveryItemsTable(page).getByRole("checkbox")).toHaveCount(
        0,
      );
      await expect(receive).toHaveCount(0);
    });

    await test.step("The delivery is listed as Completed", async () => {
      await page.goto(
        `${locationPath(pharmacy.id)}/inventory/external/deliveries/incoming`,
      );
      await page.getByRole("tab", { name: "Completed" }).click();
      // Other specs complete deliveries to the Pharmacy all the time.
      await chooseAutocompleteOption(
        page,
        page.getByRole("combobox").filter({ hasText: "Search by supplier" }),
        "Search vendor",
        supplier.name,
      );
      await expect(orderRow(page, order.name)).toContainText("Completed");
    });

    await test.step("Damaged items count in stock and abandoned ones do not", async () => {
      for (const [knowledge, quantity] of [
        [damaged, 4],
        [abandoned, 0],
        [normal, 8],
      ] as const) {
        expect(
          await locationStock(products[knowledge.name], pharmacy.id),
          knowledge.name,
        ).toBe(quantity);
      }
      await page.goto(
        `${locationPath(pharmacy.id)}/inventory/summary?product_knowledge_id=${damaged.id}`,
      );
      // Net Content shows the units with the base unit.
      await expect(
        page
          .getByRole("row")
          .filter({ hasText: damaged.name })
          .getByRole("cell")
          .nth(1),
      ).toHaveText(/^4\.00\s*count$/);
      await page.goto(
        `${locationPath(pharmacy.id)}/inventory/summary?product_knowledge_id=${abandoned.id}`,
      );
      // The abandoned receipt added nothing to the batch's stock.
      await expect(
        page
          .getByRole("row")
          .filter({ hasText: abandoned.name })
          .getByRole("cell")
          .nth(1),
      ).toHaveText(/^0\.00\s*count$/);
    });
  });

  test("a pending delivery returns to Draft for changes", async ({ page }) => {
    const pharmacy = await getPharmacyLocation(facilityId);
    const productKnowledge = await createProductKnowledge();
    const order = await createDeliveryOrder({ destination: pharmacy.id });
    await addPurchaseDeliveryItem(order.id, {
      productId: await createProduct({ productKnowledge }),
      quantity: 3,
    });
    await setDeliveryOrderStatus(facilityId, order.id, "pending");

    await test.step("A Pending delivery takes no new items", async () => {
      await page.goto(purchaseDeliveryUrl(pharmacy.id, order.id));
      await expect(detailValue(page, "Status")).toHaveText("Pending");
      await expect(
        page.getByRole("button", { name: /^Add Item\b/ }),
      ).toHaveCount(0);
    });

    await test.step("Mark as Draft asks for confirmation and returns it to Draft", async () => {
      await page.getByRole("button", { name: "Actions", exact: true }).click();
      await expect(page.getByRole("menuitem")).toHaveText([
        "Mark as Draft",
        "Mark as entered in error",
        "Mark as Abandoned",
      ]);
      await page.getByRole("menuitem", { name: "Mark as Draft" }).click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toContainText(
        "Are you sure you want to mark this delivery order as draft?",
      );
      await dialog.getByRole("button", { name: "Confirm" }).click();
      await expectToast(page, "Order successfully marked as Draft");
    });

    await test.step("The Draft delivery can be changed and approved again", async () => {
      await expect(detailValue(page, "Status")).toHaveText("Draft");
      await expect(
        page.getByRole("button", { name: /^Add Item\b/ }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: /^Edit Order/ }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: /^Mark as Approved\b/ }),
      ).toBeEnabled();
      expect(await deliveryOrderStatus(order.id)).toBe("draft");
    });
  });

  test("cancelling a delivery whose stock was moved on is refused", async ({
    page,
  }) => {
    test.slow();
    const pharmacy = await getPharmacyLocation(facilityId);
    const lab = await getLocationByName("Bio-Chemistry Lab", facilityId);
    const stock = await seedStock({ quantity: 10, locationId: pharmacy.id });
    const transfer = await createDeliveryOrder({
      origin: pharmacy.id,
      destination: lab.id,
    });
    const transferItem = await addInternalDeliveryItem(transfer.id, {
      inventoryItemId: await inventoryItemId(stock.productId, pharmacy.id),
      quantity: 10,
    });
    expect(await locationStock(stock.productId, pharmacy.id)).toBe(0);

    const abandonDelivery = async () => {
      await page.getByRole("button", { name: "Actions", exact: true }).click();
      await page.getByRole("menuitem", { name: "Mark as Abandoned" }).click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toContainText(
        "Cancellation will fail if there is insufficient available stock.",
      );
      await dialog.getByRole("button", { name: "Confirm" }).click();
    };

    await page.goto(purchaseDeliveryUrl(pharmacy.id, stock.deliveryOrderId));
    await expect(detailValue(page, "Status")).toHaveText("Completed");

    await test.step("Care refuses to cancel stock that has left the store", async () => {
      await abandonDelivery();
      await expectToast(page, "Inventory item does not have enough stock");
      await page.reload();
      await expect(detailValue(page, "Status")).toHaveText("Completed");
      await expect(itemRow(page, stock.productKnowledge.name)).toContainText(
        "Completed",
      );
      expect(await deliveryOrderStatus(stock.deliveryOrderId)).toBe(
        "completed",
      );
      expect(await locationStock(stock.productId, pharmacy.id)).toBe(0);
    });

    await test.step("With the stock back, cancelling removes it and leaves only Print", async () => {
      await apiRequest("PUT", `/api/v1/supply_delivery/${transferItem.id}/`, {
        status: "abandoned",
        extensions: {},
      });
      expect(await locationStock(stock.productId, pharmacy.id)).toBe(10);
      await page.reload();
      await abandonDelivery();
      await expectToast(page, "Order successfully marked as Abandoned");
      await expect(detailValue(page, "Status")).toHaveText("Abandoned");
      await expect(
        page.getByText(
          "There are no active delivery items. Show cancelled items to view abandoned entries and entries marked in error.",
        ),
      ).toBeVisible();
      await expect(page.getByRole("link", { name: /^Print/ })).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Actions", exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: /^Mark as (Approved|Completed)/ }),
      ).toHaveCount(0);
      expect(await locationStock(stock.productId, pharmacy.id)).toBe(0);
    });
  });

  test("finds a delivery by supplier and reads its details and tags", async ({
    page,
    request,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    // A store of its own facility: the unfiltered list then holds only these
    // two deliveries, however many other specs add to the shared Pharmacy.
    const storeFacilityId = (await createFacility(request)).id;
    const store = await createLocation(request, storeFacilityId, {
      name: `E2E Store ${stamp}`,
      inventoryUsage: "store",
    });
    const [supplier, otherSupplier] = await Promise.all([
      createSupplier(),
      createSupplier(),
    ]);
    const order = await createDeliveryOrder({
      facilityId: storeFacilityId,
      destination: store.id,
      supplier: supplier.id,
      name: `E2E Find delivery ${stamp}`,
      note: `Invoice INV-${stamp}`,
    });
    const otherOrder = await createDeliveryOrder({
      facilityId: storeFacilityId,
      destination: store.id,
      supplier: otherSupplier.id,
      name: `E2E Other delivery ${stamp}`,
    });
    const productKnowledge = await createProductKnowledge(
      undefined,
      storeFacilityId,
    );
    await addPurchaseDeliveryItem(order.id, {
      productId: await createProduct({
        productKnowledge,
        facilityId: storeFacilityId,
      }),
      quantity: 2,
    });
    const tag = await createTagConfig(storeFacilityId, {
      resource: "supply_delivery_order",
      display: `E2E Delivery tag ${stamp}`,
    });

    await test.step("Search by supplier leaves only that supplier's deliveries", async () => {
      await page.goto(
        `${locationPath(store.id, storeFacilityId)}/inventory/external/deliveries/incoming`,
      );
      await expect(orderRow(page, otherOrder.name)).toBeVisible();
      await chooseAutocompleteOption(
        page,
        page.getByRole("combobox").filter({ hasText: "Search by supplier" }),
        "Search vendor",
        supplier.name,
      );
      await expect(orderRow(page, otherOrder.name)).toHaveCount(0);
      await expect(page.getByRole("table").getByRole("row")).toHaveCount(2);
      const row = orderRow(page, order.name);
      await expect(row).toContainText(supplier.name);
      await expect(row).toContainText(store.name);
      await expect(row).toContainText("Draft");
      await expect(row).toContainText("Admin User");
      await row.getByRole("link", { name: "View Details" }).click();
    });

    await test.step("The delivery shows its details and item columns", async () => {
      await expect(
        page.getByRole("heading", { name: order.name, exact: true }),
      ).toBeVisible();
      await expect(detailValue(page, "Deliver To")).toHaveText(store.name);
      await expect(detailValue(page, "Supplier")).toHaveText(supplier.name);
      await expect(detailValue(page, "Status")).toHaveText("Draft");
      await expect(detailValue(page, "Note")).toHaveText(
        `Invoice INV-${stamp}`,
      );
      await expect(detailValue(page, "Created By")).toContainText("Admin User");
      const table = deliveryItemsTable(page);
      for (const column of [
        "Requested Qty.",
        "Pack Size",
        "Pack Qty",
        "Dispatched Qty",
        "Sale",
        "Purchase",
      ]) {
        await expect(
          table.getByRole("columnheader", { name: column, exact: true }),
        ).toBeVisible();
      }
      // A purchase delivery item has no stock request behind it.
      await expect(itemRow(page, productKnowledge.name)).toBeVisible();
    });

    await test.step("A tag added to the delivery shows on its card", async () => {
      await page.getByRole("button", { name: "Add Tags", exact: true }).click();
      await page.getByText(tag.display, { exact: true }).click();
      await expectToast(page, "Tags updated successfully");
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toBeHidden();
      const tags = detailValue(page, "Tags");
      await expect(
        tags.getByRole("button", { name: "Tags", exact: true }),
      ).toBeVisible();
      await expect(tags).toContainText(tag.display);
      await page.reload();
      await expect(detailValue(page, "Tags")).toContainText(tag.display);
    });
  });
});
