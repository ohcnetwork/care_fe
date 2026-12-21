import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  createStockRequest,
  locationStock,
  seedStock,
} from "tests/helper/inventory";
import { getPharmacyLocation } from "tests/helper/pharmacy";
import {
  deliveryItemsTable,
  detailValue,
  getLocationByName,
  internalDeliveryUrl,
  locationPath,
  orderRow,
  requestOrderStatus,
  stockRequestUrl,
  type SupplyLocation,
} from "tests/helper/supply";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * A facility admin fills a ward's stock request of 10 units in two
 * deliveries from the store: 6 now and the other 4 later. The request stays
 * Pending until it is closed.
 */

test.use({ storageState: "tests/.auth/facilityAdmin.json" });

const facilityId = getFacilityId();

function pendingChanges(page: Page) {
  return page.getByRole("form", { name: "Pending changes", exact: true });
}

/**
 * The received quantity's column. At the receiver it should read "Received
 * Qty.", but the delivery page does not tell the items table which side it
 * is on, so it reads "Dispatched Qty" there too (reported, QA-425 INV-091).
 */
const RECEIVED_QTY = /^(?:Received Qty\.|Dispatched Qty)$/;

/** A cell of a row, found by its column's header in the items table. */
async function cellUnder(page: Page, row: Locator, column: string | RegExp) {
  const headers = await deliveryItemsTable(page)
    .locator("thead tr")
    .first()
    .getByRole("columnheader")
    .allTextContents();
  const index = headers.findIndex((header) =>
    typeof column === "string"
      ? header.trim() === column
      : column.test(header.trim()),
  );
  expect(index, `${column} in ${headers.join(", ")}`).toBeGreaterThan(-1);
  return row.getByRole("cell").nth(index);
}

/**
 * From the store's view of the stock request, creates a delivery with Load
 * from order, sends `quantity` from the lot and approves it. Returns the
 * delivery's id.
 */
async function sendFromRequest(
  page: Page,
  opts: {
    store: SupplyLocation;
    requestId: string;
    lotNumber: string;
    quantity: number;
  },
) {
  await page.goto(stockRequestUrl(opts.store.id, opts.requestId, "dispatch"));
  await page.getByRole("link", { name: /^Create Delivery Order/ }).click();
  await page.getByRole("button", { name: /^Create\b/ }).click();
  await expectAndDismissToast(page, "Order created successfully");
  await expect(detailValue(page, "Status")).toHaveText("Draft");
  const deliveryId = new URL(page.url()).pathname.split("/").at(-1)!;

  await page
    .getByRole("button", { name: /^Load from order \(1 items\)/i })
    .click();
  const dialog = page.getByRole("dialog", { name: "Select items to add" });
  await expect(
    dialog.getByRole("checkbox", { name: "Select all" }),
  ).toBeChecked();
  await dialog.getByRole("button", { name: /^Done/ }).click();
  const form = pendingChanges(page);
  const quantity = form.getByRole("spinbutton");
  // The row asks for the whole requested quantity.
  await expect(quantity).toHaveValue(/^10(?:\.0+)?$/);
  await form
    .getByRole("button", { name: /^Select stock$/ })
    .last()
    .click();
  await page
    .getByRole("dialog")
    .locator("label")
    .filter({ hasText: opts.lotNumber })
    .getByRole("checkbox")
    .check();
  await page.keyboard.press("Escape");
  await quantity.fill(String(opts.quantity));
  await form.getByRole("button", { name: /^Save Changes\b/ }).click();
  await expectAndDismissToast(page, "1 item created successfully");
  await expect(form).toBeHidden();
  await page.getByRole("button", { name: /^Mark as Approved\b/ }).click();
  await expectAndDismissToast(page, "Order marked as approved successfully.");
  await expect(detailValue(page, "Status")).toHaveText("Pending");
  return deliveryId;
}

/** At the ward, receives every item of a delivery and completes it. */
async function receiveAtWard(
  page: Page,
  ward: SupplyLocation,
  deliveryId: string,
) {
  await page.goto(internalDeliveryUrl(ward.id, deliveryId, "receive"));
  await expect(
    page.getByText("Items to Receive", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: /^Receive & Update Stock/ }).click();
  const dialog = page.getByRole("dialog", { name: "Receive & Update Stock" });
  await dialog.getByRole("button", { name: /^Confirm/ }).click();
  await expectAndDismissToast(page, "Supply deliveries updated successfully");
  await page.getByRole("button", { name: /^Mark as Completed/ }).click();
  await expectToast(page, "Order successfully marked as Completed");
  await expect(detailValue(page, "Status")).toHaveText("Completed");
}

test("a request of 10 is filled by a delivery of 6 and a second one of 4, and stays Pending", async ({
  page,
}) => {
  test.slow();
  const store = await getPharmacyLocation(facilityId);
  const ward = await getLocationByName("Bio-Chemistry Lab", facilityId);
  const stock = await seedStock({ quantity: 20, locationId: store.id });
  const request = await createStockRequest({
    origin: store.id,
    destination: ward.id,
    status: "pending",
    items: [{ productKnowledgeId: stock.productKnowledge.id, quantity: 10 }],
  });
  const itemRow = deliveryItemsTable(page)
    .locator("tbody tr")
    .filter({ hasText: stock.lotNumber });

  const firstDelivery =
    await test.step("The store sends 6 of the 10 with Load from order", async () =>
      sendFromRequest(page, {
        store,
        requestId: request.id,
        lotNumber: stock.lotNumber,
        quantity: 6,
      }));

  await test.step("The ward sees Requested Qty. 10 and a received quantity of 6", async () => {
    await receiveAtWard(page, ward, firstDelivery);
    await expect(itemRow).toHaveCount(1);
    await expect(itemRow).toContainText("Completed");
    await expect(
      await cellUnder(page, itemRow, "Requested Qty."),
    ).toContainText(/^10(?:\.00)?/);
    await expect(await cellUnder(page, itemRow, RECEIVED_QTY)).toContainText(
      /^6(?:\.00)?/,
    );
    expect(await locationStock(stock.productId, ward.id)).toBe(6);
  });

  await test.step("The request stays Pending under the store's Requests to Dispatch", async () => {
    expect(await requestOrderStatus(request.id)).toBe("pending");
    await page.goto(
      `${locationPath(store.id)}/inventory/internal/dispatch/orders`,
    );
    await expect(orderRow(page, request.name)).toContainText("Pending");
  });

  const secondDelivery =
    await test.step("A second delivery from the request sends the other 4", async () =>
      sendFromRequest(page, {
        store,
        requestId: request.id,
        lotNumber: stock.lotNumber,
        quantity: 4,
      }));

  await test.step("Receiving it brings the ward's Items to 10", async () => {
    await receiveAtWard(page, ward, secondDelivery);
    await expect(await cellUnder(page, itemRow, RECEIVED_QTY)).toContainText(
      /^4(?:\.00)?/,
    );
    expect(await locationStock(stock.productId, ward.id)).toBe(10);
    expect(await locationStock(stock.productId, store.id)).toBe(10);
    await page.goto(
      `${locationPath(ward.id)}/inventory/summary?product_knowledge_id=${stock.productKnowledge.id}`,
    );
    await expect(
      page
        .getByRole("row")
        .filter({ hasText: stock.productKnowledge.name })
        .getByRole("cell")
        .nth(1),
    ).toHaveText(/^10\.00\s*count$/);
  });
});
