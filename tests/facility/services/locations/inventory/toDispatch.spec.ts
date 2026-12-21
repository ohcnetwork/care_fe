import { faker } from "@faker-js/faker";
import { expect, Page, test } from "@playwright/test";
import { createFacility } from "tests/helper/facilitySeed";
import {
  createStockRequest,
  seedStock,
  waitForOrderUpdate,
} from "tests/helper/inventory";
import { createLocation } from "tests/helper/locations";

// Use the authenticated state
test.use({ storageState: "tests/.auth/user.json" });

test.describe("Facility To-Dispatch Orders Inventory Flow", () => {
  let orderName: string;
  let productName: string;
  let storePath: string;
  let labPath: string;

  async function addRequestedStock(page: Page) {
    await page.getByRole("button", { name: /^Load from order\b/ }).click();
    const requestPicker = page.getByRole("dialog", {
      name: "Select Items to Add",
      exact: true,
    });
    await requestPicker
      .getByRole("checkbox", { name: "Select All", exact: true })
      .uncheck();
    await requestPicker.getByRole("checkbox", { name: productName }).check();
    await requestPicker.getByRole("button", { name: /^Done\b/ }).click();
    await expect(requestPicker).toBeHidden();
    const form = page.getByRole("form", {
      name: "Pending changes",
      exact: true,
    });
    await expect(form.getByRole("spinbutton")).toHaveValue(/^5(?:\.0+)?$/);
    await form
      .getByRole("button", { name: /^Select stock$/i })
      .last()
      .click();
    await page
      .getByRole("dialog")
      .getByRole("checkbox", { disabled: false })
      .first()
      .check();
    await page.keyboard.press("Escape");
    await form.getByRole("button", { name: /^Save Changes\b/ }).click();
    await expect(form).toBeHidden();
  }

  // Each test gets its own facility: a store holding a new product and a lab
  // whose approved request for 5 units of it waits in the store's To
  // Dispatch list, so no other test's requests, deliveries or stock show up.
  test.beforeEach(async ({ page, request }) => {
    const stamp = faker.string.alphanumeric(8);
    const facility = await createFacility(request);
    const store = await createLocation(request, facility.id, {
      name: `E2E Store ${stamp}`,
      inventoryUsage: "store",
    });
    const lab = await createLocation(request, facility.id, {
      name: `E2E Lab ${stamp}`,
      inventoryUsage: "consumption",
    });
    const stock = await seedStock({
      facilityId: facility.id,
      locationId: store.id,
      quantity: 10,
    });
    productName = stock.productKnowledge.name;
    orderName = `E2E To dispatch ${stamp}`;
    await createStockRequest({
      facilityId: facility.id,
      origin: store.id,
      destination: lab.id,
      status: "pending",
      priority: "urgent",
      name: orderName,
      items: [{ productKnowledgeId: stock.productKnowledge.id, quantity: 5 }],
    });
    storePath = `/facility/${facility.id}/locations/${store.id}`;
    labPath = `/facility/${facility.id}/locations/${lab.id}`;
    // Navigate to the To-Dispatch Orders Inventory page before each test
    await page.goto(storePath + "/inventory/internal/dispatch");
  });

  test("switch location and create delivery order", async ({ page }) => {
    // Order and delivery round trips (plus setup on a fresh worker) can
    // outlast 60s on a busy backend.
    test.slow();
    const orderRow = page
      .locator("table tbody tr")
      .filter({ hasText: orderName });
    await expect(orderRow.first()).toBeVisible();
    await orderRow.first().getByRole("link", { name: "See Details" }).click();
    let tableRow1 = page.locator("table tbody tr").nth(0);
    await expect(tableRow1).toContainText(productName);
    await expect(tableRow1).toContainText("5");
    await page.getByRole("link", { name: "Create Delivery Order" }).click();
    await page.getByRole("button", { name: "Create" }).click();
    await expect(
      page.getByRole("button", { name: "Load from order" }),
    ).toBeVisible();
    await addRequestedStock(page);
    await waitForOrderUpdate(page, "pending", () =>
      page.getByRole("button", { name: "Mark as Approved" }).click(),
    );
    await page.goto(storePath + "/inventory/internal/dispatch");
    await page.getByRole("tab", { name: "Outgoing Deliveries" }).click();
    const deliveryRow = page
      .locator("table tbody tr")
      .filter({ hasText: orderName });
    await expect(deliveryRow.first()).toBeVisible();
  });

  test("approve incoming delivery order", async ({ page }) => {
    // Creates, approves, receives and completes a delivery: the longest
    // journey here, and it overran 60s on a busy backend.
    test.slow();
    const orderRow = page
      .locator("table tbody tr")
      .filter({ hasText: orderName });
    await expect(orderRow.first()).toBeVisible();
    await orderRow.first().getByRole("link", { name: "See Details" }).click();
    let tableRow1 = page.locator("table tbody tr").nth(0);
    await expect(tableRow1).toContainText(productName);
    await expect(tableRow1).toContainText("5");
    await page.getByRole("link", { name: "Create Delivery Order" }).click();
    await page.getByRole("button", { name: "Create" }).click();
    await expect(
      page.getByRole("button", { name: "Load from order" }),
    ).toBeVisible();
    await addRequestedStock(page);
    await waitForOrderUpdate(page, "pending", () =>
      page.getByRole("button", { name: "Mark as Approved" }).click(),
    );
    await expect(
      page
        .locator("li[data-sonner-toast]")
        .filter({ hasText: "Order marked as approved successfully." }),
    ).toBeVisible();
    // Only the receiving location can complete the delivery.
    await expect(
      page.getByRole("button", { name: /^Mark as Completed/ }),
    ).toHaveCount(0);
    await page.goto(storePath + "/inventory/internal/dispatch");
    await page.getByRole("tab", { name: "Outgoing Deliveries" }).click();
    const deliveryRow = page
      .locator("table tbody tr")
      .filter({ hasText: orderName });
    await expect(deliveryRow.first()).toBeVisible();

    await page.goto(labPath + "/inventory/internal/receive");
    await page.getByRole("tab", { name: "Incoming Deliveries" }).click();
    const incomingDeliveryRow = page
      .locator("table tbody tr")
      .filter({ hasText: orderName });
    await expect(incomingDeliveryRow.first()).toBeVisible();
    await incomingDeliveryRow
      .first()
      .getByRole("link", { name: "View Details" })
      .click();
    const itemRow = page
      .locator("table tbody tr")
      .filter({ hasText: productName });
    await expect(
      page.getByText("Items to Receive", { exact: true }),
    ).toBeVisible();
    await expect(itemRow).toContainText("In Progress");
    // The item to receive is selected when the page opens.
    await expect(itemRow.getByRole("checkbox")).toBeChecked();
    const receiveButton = page.getByRole("button", {
      name: "Receive & Update Stock",
    });
    await expect(receiveButton).toBeEnabled();
    await receiveButton.click();
    await page.getByRole("button", { name: "Confirm" }).click();
    await expect(
      page
        .locator("li[data-sonner-toast]")
        .filter({ hasText: "Supply deliveries updated successfully" }),
    ).toBeVisible();
    await expect(itemRow).toContainText("Completed");
    await expect(itemRow).toContainText("Normal");
    const markAsCompletedButton = page.getByRole("button", {
      name: "Mark as Completed",
    });
    await expect(markAsCompletedButton).toBeEnabled();
    await waitForOrderUpdate(page, "completed", () =>
      markAsCompletedButton.click(),
    );
    await expect(
      page.getByText("Items updated to stock", { exact: true }),
    ).toBeVisible();

    await page.goto(labPath + "/inventory/internal/receive");
    await page.getByRole("tab", { name: "Incoming Deliveries" }).click();
    await page.getByRole("tab", { name: "Completed" }).click();
    const completedDeliveryRow = page
      .locator("table tbody tr")
      .filter({ hasText: orderName });
    await expect(completedDeliveryRow.first()).toBeVisible();
  });
});
