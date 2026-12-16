import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import {
  createStockRequest,
  locationStock,
  seedStock,
} from "tests/helper/inventory";
import { createLocation } from "tests/helper/locations";
import { getPharmacyLocation } from "tests/helper/pharmacy";
import {
  addInternalDeliveryItem,
  chooseAutocompleteOption,
  createDeliveryOrder,
  createProductKnowledge,
  deliveryItemsTable,
  deliveryOrderStatus,
  detailValue,
  getLocationByName,
  internalDeliveryUrl,
  inventoryItemId,
  listDeliveryItems,
  locationPath,
  orderActionsMenu,
  orderRow,
  pickProductKnowledge,
  stockRequestUrl,
  type SupplyLocation,
  waitForOrderList,
} from "tests/helper/supply";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

let pharmacy: SupplyLocation;
let lab: SupplyLocation;

test.beforeAll(async () => {
  pharmacy = await getPharmacyLocation(facilityId);
  lab = await getLocationByName("Bio-Chemistry Lab", facilityId);
});

function pendingChanges(page: Page) {
  return page.getByRole("form", { name: "Pending changes", exact: true });
}

/** The saved item rows of a product on a delivery page, oldest first. */
function itemRows(page: Page, productName: string) {
  return deliveryItemsTable(page)
    .locator("tbody tr")
    .filter({
      has: page.getByRole("link", { name: productName, exact: true }),
    });
}

/** The Net Content cell of a product's lot on a location's Inventory page. */
async function inventoryNetContent(
  page: Page,
  locationId: string,
  productKnowledge: { id: string; name: string },
) {
  await page.goto(
    `${locationPath(locationId)}/inventory/summary?product_knowledge_id=${productKnowledge.id}`,
  );
  return page
    .getByRole("row")
    .filter({ hasText: productKnowledge.name })
    .getByRole("cell")
    .nth(1);
}

/** Picks the lot of the row's product in the Select stock popover. */
async function selectLot(page: Page, lotNumber: string) {
  await pendingChanges(page)
    .getByRole("button", { name: /^Select stock$/ })
    .last()
    .click();
  await page
    .getByRole("dialog")
    .locator("label")
    .filter({ hasText: lotNumber })
    .getByRole("checkbox")
    .check();
  await page.keyboard.press("Escape");
  // The picker button now shows the chosen lot and its stock.
  await expect(
    pendingChanges(page)
      .getByRole("button", { name: new RegExp(`^${lotNumber}`) })
      .last(),
  ).toBeVisible();
}

/** Opens the outgoing or incoming delivery list of a location on a status tab. */
async function openDeliveries(
  page: Page,
  side: "dispatch" | "receive",
  tab: "Created" | "In Transit" | "Completed",
) {
  const location = side === "dispatch" ? pharmacy : lab;
  const filter =
    side === "dispatch"
      ? { origin: location.id }
      : { destination: location.id };
  const firstStatus = side === "dispatch" ? "draft,pending" : "pending";
  const status =
    tab === "Completed"
      ? side === "dispatch"
        ? "completed,abandoned,entered_in_error"
        : "completed"
      : firstStatus;
  const firstList = waitForOrderList(page, "delivery", {
    ...filter,
    status: firstStatus,
  });
  await page.goto(
    `${locationPath(location.id)}/inventory/internal/${side}/deliveries`,
  );
  await firstList;
  if (status !== firstStatus) {
    const list = waitForOrderList(page, "delivery", { ...filter, status });
    await page.getByRole("tab", { name: tab, exact: true }).click();
    await list;
  }
  await expect(
    page.getByRole("tab", { name: tab, exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  // The loading skeleton is a table too, but without column names.
  await expect(
    page
      .getByRole("columnheader", { name: "Status", exact: true })
      .or(page.getByText("No orders found", { exact: true })),
  ).toBeVisible();
}

test.describe("Internal deliveries", () => {
  test("creates a standalone draft delivery that the receiver sees only after approval", async ({
    page,
  }) => {
    const name = `E2E Standalone delivery ${faker.string.alphanumeric(8)}`;

    await test.step("A delivery needs a name and a destination", async () => {
      await openDeliveries(page, "dispatch", "Created");
      await page.getByRole("link", { name: /^Create Delivery/ }).click();
      await expect(
        page.getByRole("heading", { name: /^Create Delivery/ }),
      ).toBeVisible();
      await page.getByRole("button", { name: /^Create\b/ }).click();
      await expect(page.getByText("Name is required")).toBeVisible();
      await expect(page.getByText("Destination is required")).toBeVisible();
    });

    await test.step("Create saves a Draft delivery from the Pharmacy", async () => {
      await page.getByRole("textbox", { name: "Name" }).fill(name);
      await chooseAutocompleteOption(
        page,
        page.getByRole("combobox").filter({ hasText: "Select Location" }),
        "Search location",
        lab.name,
      );
      await page.getByRole("button", { name: /^Create\b/ }).click();
      await expectToast(page, "Order created successfully");
      await expect(
        page.getByRole("heading", { name, exact: true }),
      ).toBeVisible();
      await expect(detailValue(page, "Status")).toHaveText("Draft");
      await expect(detailValue(page, "Origin")).toHaveText("Pharmacy");
      await expect(detailValue(page, "Deliver To")).toHaveText(lab.name);
      await expect(
        page.getByText("Supply Deliveries", { exact: true }),
      ).toBeVisible();
    });

    await test.step("The sender lists it as Created; the receiver does not see it yet", async () => {
      await openDeliveries(page, "dispatch", "Created");
      const row = orderRow(page, name);
      await expect(row).toContainText("Pharmacy");
      await expect(row).toContainText(lab.name);
      await expect(row).toContainText("Draft");
      await openDeliveries(page, "receive", "In Transit");
      await expect(orderRow(page, name)).toHaveCount(0);
    });
  });

  test("a delivery from a stock request is prefilled and locks Deliver To", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const productKnowledge = await createProductKnowledge();
    const stockRequest = await createStockRequest({
      origin: pharmacy.id,
      destination: lab.id,
      status: "pending",
      name: `E2E Prefill request ${stamp}`,
      note: `Needed for the morning run ${stamp}`,
      items: [{ productKnowledgeId: productKnowledge.id, quantity: 2 }],
    });

    await test.step("Create Delivery Order on the request opens the delivery form", async () => {
      await page.goto(
        stockRequestUrl(pharmacy.id, stockRequest.id, "dispatch"),
      );
      await page.getByRole("link", { name: /^Create Delivery Order/ }).click();
      await expect(page).toHaveURL(
        new RegExp(`/deliveries/new\\?supplyOrder=${stockRequest.id}$`),
      );
    });

    await test.step("The form takes the request's name and note", async () => {
      await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue(
        stockRequest.name,
      );
      await expect(page.getByRole("textbox", { name: /^Note/ })).toHaveValue(
        `Needed for the morning run ${stamp}`,
      );
    });

    await test.step("Deliver To is the requester and cannot be changed", async () => {
      const deliverTo = page.getByRole("combobox", { name: "Deliver To" });
      await expect(deliverTo).toContainText(lab.name);
      await expect(deliverTo).toBeDisabled();
    });
  });

  test("saving a delivered item takes it from the sender's stock and cancelling gives it back", async ({
    page,
  }) => {
    test.slow();
    const stock = await seedStock({ quantity: 10, locationId: pharmacy.id });
    const delivery = await createDeliveryOrder({
      origin: pharmacy.id,
      destination: lab.id,
    });
    const rows = itemRows(page, stock.productKnowledge.name);

    await page.goto(internalDeliveryUrl(pharmacy.id, delivery.id, "dispatch"));
    await expect(
      page.getByRole("heading", { name: delivery.name, exact: true }),
    ).toBeVisible();

    await test.step("Saving an item creates it In Progress", async () => {
      await page.getByRole("button", { name: /^Add Item\b/ }).click();
      await pickProductKnowledge(page, stock.productKnowledge.name);
      await selectLot(page, stock.lotNumber);
      await pendingChanges(page).getByRole("spinbutton").fill("3");
      await pendingChanges(page)
        .getByRole("button", { name: /^Save Changes\b/ })
        .click();
      await expectToast(page, "1 item created successfully");
      await expect(pendingChanges(page)).toBeHidden();
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText("In Progress");
      await expect(rows).toContainText(stock.lotNumber);
    });

    await test.step("The sender's stock drops by the delivered quantity at once", async () => {
      expect(await locationStock(stock.productId, pharmacy.id)).toBe(7);
      await expect(
        await inventoryNetContent(page, pharmacy.id, stock.productKnowledge),
      ).toHaveText(/^7\.00\s*count$/);
    });

    await test.step("Mark as Abandoned on the item returns the stock", async () => {
      await page.goto(
        internalDeliveryUrl(pharmacy.id, delivery.id, "dispatch"),
      );
      await rows.getByRole("button", { name: "Actions", exact: true }).click();
      await page.getByRole("menuitem", { name: "Mark as Abandoned" }).click();
      await expectToast(page, "Status updated successfully");
      await expect(rows).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Show cancelled items (1)" }),
      ).toBeVisible();
      expect(await locationStock(stock.productId, pharmacy.id)).toBe(10);
      await expect(
        await inventoryNetContent(page, pharmacy.id, stock.productKnowledge),
      ).toHaveText(/^10\.00\s*count$/);
    });
  });

  test("refuses rows without stock and quantities above it", async ({
    page,
  }) => {
    const stock = await seedStock({ quantity: 10, locationId: pharmacy.id });
    const noStock = await createProductKnowledge();
    const delivery = await createDeliveryOrder({
      origin: pharmacy.id,
      destination: lab.id,
    });
    const form = pendingChanges(page);
    const save = form.getByRole("button", { name: /^Save Changes\b/ });

    await page.goto(internalDeliveryUrl(pharmacy.id, delivery.id, "dispatch"));
    await page.getByRole("button", { name: /^Add Item\b/ }).click();
    await pickProductKnowledge(page, stock.productKnowledge.name);

    await test.step("A row needs a lot from the sender's stock", async () => {
      await save.click();
      await expectAndDismissToast(page, "Please select a stock item at row 1");
    });

    await test.step("A quantity above the lot's stock is not saved and stays to fix", async () => {
      await selectLot(page, stock.lotNumber);
      await form.getByRole("spinbutton").fill("11");
      await save.click();
      await expect(form.getByRole("alert")).toHaveText(
        "This item could not be saved. Your changes are still here; try saving again.",
      );
      await expect(form.getByRole("spinbutton")).toHaveValue("11");
      expect(await listDeliveryItems(delivery.id)).toHaveLength(0);
      expect(await locationStock(stock.productId, pharmacy.id)).toBe(10);
    });

    await test.step("A product with no stock at the sender has no lots", async () => {
      await form
        .getByRole("combobox")
        .filter({ hasText: stock.productKnowledge.name })
        .click();
      await pickProductKnowledge(page, noStock.name);
      await form
        .getByRole("button", { name: /^Select stock$/ })
        .last()
        .click();
      await expect(
        page.getByRole("dialog").getByText("No lots found"),
      ).toBeVisible();
    });
  });

  // Expected: Save on a row with no product shows "Please select a product
  // at row 1" (doc add-items-supply-delivery). Actual: the zod rule "Item is
  // required" (AddSupplyDeliveryForm.tsx:116-120) fails first, so Care shows
  // the generic "Please fix the errors in the highlighted fields…" and the
  // row check at :653 never runs.
  test.fixme("a row needs a product", async ({ page }) => {
    const delivery = await createDeliveryOrder({
      origin: pharmacy.id,
      destination: lab.id,
    });
    await page.goto(internalDeliveryUrl(pharmacy.id, delivery.id, "dispatch"));
    await page.getByRole("button", { name: /^Add Item\b/ }).click();
    await page.keyboard.press("Escape");
    await pendingChanges(page)
      .getByRole("button", { name: /^Save Changes\b/ })
      .click();
    await expectToast(page, "Please select a product at row 1");
  });

  test("edits the name and note but keeps the original destination", async ({
    page,
    request,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const otherWard = await createLocation(request, facilityId, {
      name: `E2E Ward store ${stamp}`,
      inventoryUsage: "consumption",
    });
    const delivery = await createDeliveryOrder({
      origin: pharmacy.id,
      destination: lab.id,
      name: `E2E Edit delivery ${stamp}`,
      note: "First note",
    });
    const newName = `E2E Edited delivery ${stamp}`;
    const name = page.getByRole("textbox", { name: "Name" });

    await test.step("Edit Order opens the form with the saved name", async () => {
      await page.goto(
        internalDeliveryUrl(pharmacy.id, delivery.id, "dispatch"),
      );
      await page.getByRole("link", { name: /^Edit Order/ }).click();
      await expect(
        page.getByRole("heading", { name: /^Edit Delivery/ }),
      ).toBeVisible();
      await expect(name).toHaveValue(delivery.name);
    });

    await test.step("The name cannot be cleared", async () => {
      await name.clear();
      await page.getByRole("button", { name: /^Save\b/ }).click();
      await expect(page.getByText("Name is required")).toBeVisible();
    });

    await test.step("Saving a new name, note and destination updates the name and note", async () => {
      await name.fill(newName);
      await page
        .getByRole("textbox", { name: /^Note/ })
        .fill(`Second note ${stamp}`);
      await chooseAutocompleteOption(
        page,
        page.getByRole("combobox", { name: "Deliver To" }),
        "Search location",
        otherWard.name,
      );
      await page.getByRole("button", { name: /^Save\b/ }).click();
      await expectToast(page, "Order updated successfully");
      await expect(
        page.getByRole("heading", { name: newName, exact: true }),
      ).toBeVisible();
      await expect(detailValue(page, "Note")).toHaveText(
        `Second note ${stamp}`,
      );
    });

    await test.step("The destination and the status stay as they were", async () => {
      await expect(detailValue(page, "Deliver To")).toHaveText(lab.name);
      await expect(detailValue(page, "Status")).toHaveText("Draft");
    });
  });

  test("receiving moves stock to the receiver and abandoning gives it back", async ({
    page,
  }) => {
    test.slow();
    const stock = await seedStock({ quantity: 10, locationId: pharmacy.id });
    const stockRequest = await createStockRequest({
      origin: pharmacy.id,
      destination: lab.id,
      status: "pending",
      items: [{ productKnowledgeId: stock.productKnowledge.id, quantity: 7 }],
    });
    const delivery = await createDeliveryOrder({
      origin: pharmacy.id,
      destination: lab.id,
    });
    const lot = await inventoryItemId(stock.productId, pharmacy.id);
    await addInternalDeliveryItem(delivery.id, {
      inventoryItemId: lot,
      quantity: 4,
      supplyRequestId: stockRequest.items[0].id,
    });
    await addInternalDeliveryItem(delivery.id, {
      inventoryItemId: lot,
      quantity: 3,
    });
    expect(await locationStock(stock.productId, pharmacy.id)).toBe(3);
    const rows = itemRows(page, stock.productKnowledge.name);

    await test.step("Once the sender approves, it can only print or open the request", async () => {
      await page.goto(
        internalDeliveryUrl(pharmacy.id, delivery.id, "dispatch"),
      );
      await expect(
        page.getByText("Supply Deliveries", { exact: true }),
      ).toBeVisible();
      await expect(
        deliveryItemsTable(page).getByRole("columnheader", {
          name: "Pack Size",
        }),
      ).toHaveCount(0);
      await page.getByRole("button", { name: /^Mark as Approved\b/ }).click();
      await expectToast(page, "Order marked as approved successfully.");
      await expect(detailValue(page, "Status")).toHaveText("Pending");
      await expect(page.getByRole("link", { name: /^Print/ })).toBeVisible();
      await expect(page.getByRole("link", { name: /^Edit Order/ })).toHaveCount(
        0,
      );
      await expect(
        page.getByRole("button", { name: "Actions", exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: /^Mark as Completed/ }),
      ).toHaveCount(0);
      await expect(deliveryItemsTable(page).getByRole("checkbox")).toHaveCount(
        0,
      );
      await page.getByRole("link", { name: /^View Dispatch Request/ }).click();
      await expect(
        page.getByRole("heading", { name: stockRequest.name, exact: true }),
      ).toBeVisible();
      await expect(page).toHaveURL(
        stockRequestUrl(pharmacy.id, stockRequest.id, "dispatch"),
      );
    });

    await test.step("The receiver receives one item Damaged and abandons the other", async () => {
      await openDeliveries(page, "receive", "In Transit");
      await orderRow(page, delivery.name)
        .getByRole("link", { name: "View Details" })
        .click();
      await expect(
        page.getByText("Items to Receive", { exact: true }),
      ).toBeVisible();
      await expect(rows).toHaveCount(2);
      // Requested Qty. of the item sent against the request
      await expect(rows.first()).toContainText("7.00");
      await deliveryItemsTable(page)
        .getByRole("row")
        .first()
        .getByRole("checkbox")
        .uncheck();

      const receive = page.getByRole("button", {
        name: /^Receive & Update Stock/,
      });
      const dialog = page.getByRole("dialog", {
        name: "Receive & Update Stock",
      });
      await rows.first().getByRole("checkbox").check();
      await receive.click();
      await dialog.getByRole("radio", { name: "Damaged" }).click();
      await dialog.getByRole("button", { name: /^Confirm/ }).click();
      await expectAndDismissToast(
        page,
        "Supply deliveries updated successfully",
      );
      await expect(rows.first()).toContainText("Completed");
      await expect(rows.first()).toContainText("Damaged");

      await rows.nth(1).getByRole("checkbox").check();
      await receive.click();
      await dialog.getByRole("radio", { name: "Abandoned" }).click();
      await dialog.getByRole("button", { name: /^Confirm/ }).click();
      await expectToast(page, "Supply deliveries updated successfully");
      await expect(rows).toHaveCount(1);
      await expect(
        page.getByRole("button", { name: "Show cancelled items (1)" }),
      ).toBeVisible();
    });

    await test.step("Damaged items reach the receiver; abandoned ones go back to the sender", async () => {
      expect(await locationStock(stock.productId, lab.id)).toBe(4);
      expect(await locationStock(stock.productId, pharmacy.id)).toBe(6);
    });

    await test.step("Only the receiver completes the delivery", async () => {
      await page.getByRole("button", { name: /^Mark as Completed/ }).click();
      await expectToast(page, "Order successfully marked as Completed");
      await expect(detailValue(page, "Status")).toHaveText("Completed");
      await expect(
        page.getByText("Items updated to stock", { exact: true }),
      ).toBeVisible();
      expect(await deliveryOrderStatus(delivery.id)).toBe("completed");
      await page.getByRole("link", { name: /^View Stock Request/ }).click();
      await expect(
        page.getByRole("heading", { name: stockRequest.name, exact: true }),
      ).toBeVisible();
      await expect(page).toHaveURL(
        stockRequestUrl(lab.id, stockRequest.id, "receive"),
      );
    });

    await test.step("Both locations list it as completed and show the stock", async () => {
      await openDeliveries(page, "receive", "Completed");
      await expect(orderRow(page, delivery.name)).toContainText("Completed");
      await openDeliveries(page, "dispatch", "Completed");
      await expect(orderRow(page, delivery.name)).toContainText("Completed");
      await expect(
        await inventoryNetContent(page, lab.id, stock.productKnowledge),
      ).toHaveText(/^4\.00\s*count$/);
      await expect(
        await inventoryNetContent(page, pharmacy.id, stock.productKnowledge),
      ).toHaveText(/^6\.00\s*count$/);
    });
  });

  test("cancelling a draft delivery returns its stock", async ({ page }) => {
    const stock = await seedStock({ quantity: 10, locationId: pharmacy.id });
    const delivery = await createDeliveryOrder({
      origin: pharmacy.id,
      destination: lab.id,
    });
    await addInternalDeliveryItem(delivery.id, {
      inventoryItemId: await inventoryItemId(stock.productId, pharmacy.id),
      quantity: 5,
    });
    expect(await locationStock(stock.productId, pharmacy.id)).toBe(5);

    await test.step("Mark as entered in error asks for confirmation and cancels the delivery", async () => {
      await page.goto(
        internalDeliveryUrl(pharmacy.id, delivery.id, "dispatch"),
      );
      await orderActionsMenu(page).click();
      await expect(page.getByRole("menuitem")).toHaveText([
        "Mark as entered in error",
        "Mark as Abandoned",
      ]);
      await page
        .getByRole("menuitem", { name: "Mark as entered in error" })
        .click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toContainText(
        "Are you sure you want to mark this delivery order as entered in error?",
      );
      await dialog.getByRole("button", { name: "Confirm" }).click();
      await expectToast(page, "Order successfully marked as Entered in Error");
      await expect(detailValue(page, "Status")).toHaveText("Entered in Error");
    });

    await test.step("The cancelled delivery can only be printed", async () => {
      await expect(
        page.getByText(
          "There are no active delivery items. Show cancelled items to view abandoned entries and entries marked in error.",
        ),
      ).toBeVisible();
      await expect(page.getByRole("link", { name: /^Print/ })).toBeVisible();
      for (const control of [/^Edit Order/, /^Mark as Approved/, /^Actions$/]) {
        await expect(page.getByRole("button", { name: control })).toHaveCount(
          0,
        );
      }
      await expect(page.getByRole("link", { name: /^Edit Order/ })).toHaveCount(
        0,
      );
    });

    await test.step("The item is cancelled and its stock is back at the sender", async () => {
      await page
        .getByRole("button", { name: "Show cancelled items (1)" })
        .click();
      await expect(itemRows(page, stock.productKnowledge.name)).toContainText(
        "Entered in Error",
      );
      expect(await locationStock(stock.productId, pharmacy.id)).toBe(10);
    });

    await test.step("The sender lists it as completed", async () => {
      await openDeliveries(page, "dispatch", "Completed");
      await expect(orderRow(page, delivery.name)).toContainText(
        "Entered in Error",
      );
    });
  });
});
