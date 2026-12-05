import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import {
  createPurchaseOrder,
  createStockRequest,
  seedStock,
} from "tests/helper/inventory";
import { getPharmacyLocation } from "tests/helper/pharmacy";
import {
  printCalls,
  readPrintedText,
  stubWindowPrint,
} from "tests/helper/printPdf";
import {
  addInternalDeliveryItem,
  addPurchaseDeliveryItem,
  createDeliveryOrder,
  createProduct,
  createProductKnowledge,
  deliveryOrderStatus,
  getLocationByName,
  internalDeliveryUrl,
  inventoryItemId,
  purchaseDeliveryUrl,
  purchaseOrderUrl,
  requestOrderStatus,
  stockRequestUrl,
} from "tests/helper/supply";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

/**
 * Opens an order's print preview with its Print link, checks the printed
 * document, prints it and goes Back to the order. Returns the printed text.
 */
async function printOrder(
  page: Page,
  orderUrl: string,
  orderName: string,
): Promise<string> {
  await page.goto(orderUrl);
  await expect(
    page.getByRole("heading", { name: orderName, exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: /^Print/ }).click();
  await expect(page).toHaveURL(`${orderUrl}/print`);
  const print = page.getByRole("button", { name: /^Print/ });
  await expect(print).toBeEnabled();
  await expect(page.getByText("PDF generation failed")).toHaveCount(0);
  const text = await readPrintedText(page);
  const callsBefore = (await printCalls(page)).length;
  await print.click();
  await expect
    .poll(async () => (await printCalls(page)).length)
    .toBe(callsBefore + 1);
  await page.getByRole("button", { name: /^Back/ }).click();
  await expect(page).toHaveURL(orderUrl);
  await expect(
    page.getByRole("heading", { name: orderName, exact: true }),
  ).toBeVisible();
  return text;
}

test.describe("Print supply orders and deliveries", () => {
  test("prints a purchase order, stock request, purchase delivery and internal delivery", async ({
    page,
  }) => {
    test.slow();
    const stamp = faker.string.alphanumeric(8);
    const pharmacy = await getPharmacyLocation(facilityId);
    const lab = await getLocationByName("Bio-Chemistry Lab", facilityId);
    const productKnowledge = await createProductKnowledge(
      `E2E Print item ${stamp}`,
    );
    const cancelledKnowledge = await createProductKnowledge(
      `E2E Print cancelled ${stamp}`,
    );
    await stubWindowPrint(page, { canShare: false });

    await test.step("A purchase order prints as a Request Order with its items", async () => {
      const order = await createPurchaseOrder({
        status: "pending",
        name: `E2E Print PO ${stamp}`,
        note: `PO note ${stamp}`,
        items: [{ productKnowledgeId: productKnowledge.id, quantity: 6 }],
      });
      const text = await printOrder(
        page,
        purchaseOrderUrl(pharmacy.id, order.id),
        order.name,
      );
      expect(text).toMatch(/request order/i);
      expect(text).toContain(order.name);
      expect(text).toContain(`PO note ${stamp}`);
      expect(text).toContain("Pharmacy");
      expect(text).toContain(productKnowledge.name);
      expect(text).toContain("Pending");
      expect(text).toContain("This is a computer generated document");
      expect(await requestOrderStatus(order.id)).toBe("pending");
    });

    await test.step("A stock request prints with its origin and requested items", async () => {
      const order = await createStockRequest({
        origin: pharmacy.id,
        destination: lab.id,
        status: "pending",
        name: `E2E Print request ${stamp}`,
        items: [{ productKnowledgeId: productKnowledge.id, quantity: 3 }],
      });
      const text = await printOrder(
        page,
        stockRequestUrl(lab.id, order.id, "receive"),
        order.name,
      );
      expect(text).toMatch(/request order/i);
      expect(text).toContain(order.name);
      expect(text).toContain(lab.name);
      expect(text).toContain("Pharmacy");
      expect(text).toContain(productKnowledge.name);
      expect(text).toContain("Active");
      expect(await requestOrderStatus(order.id)).toBe("pending");
    });

    await test.step("A purchase delivery prints every item, cancelled ones included", async () => {
      const order = await createDeliveryOrder({
        destination: pharmacy.id,
        name: `E2E Print delivery ${stamp}`,
      });
      await addPurchaseDeliveryItem(order.id, {
        productId: await createProduct({ productKnowledge }),
        quantity: 4,
      });
      await addPurchaseDeliveryItem(order.id, {
        productId: await createProduct({
          productKnowledge: cancelledKnowledge,
        }),
        quantity: 2,
        status: "abandoned",
      });
      const text = await printOrder(
        page,
        purchaseDeliveryUrl(pharmacy.id, order.id),
        order.name,
      );
      expect(text).toMatch(/delivery order/i);
      expect(text).toContain(order.name);
      expect(text).toContain(productKnowledge.name);
      expect(text).toContain("In Progress");
      expect(text).toContain(cancelledKnowledge.name);
      expect(text).toContain("Abandoned");
      expect(text).toContain("Draft");
      expect(await deliveryOrderStatus(order.id)).toBe("draft");
    });

    await test.step("An internal delivery prints its lots", async () => {
      const stock = await seedStock({ quantity: 10, locationId: pharmacy.id });
      const order = await createDeliveryOrder({
        origin: pharmacy.id,
        destination: lab.id,
        name: `E2E Print transfer ${stamp}`,
      });
      await addInternalDeliveryItem(order.id, {
        inventoryItemId: await inventoryItemId(stock.productId, pharmacy.id),
        quantity: 2,
      });
      const text = await printOrder(
        page,
        internalDeliveryUrl(pharmacy.id, order.id, "dispatch"),
        order.name,
      );
      expect(text).toMatch(/delivery order/i);
      expect(text).toContain(order.name);
      expect(text).toContain(stock.productKnowledge.name);
      expect(text).toContain(stock.lotNumber);
      expect(text).toContain("Lot/Batch Number");
      expect(await deliveryOrderStatus(order.id)).toBe("draft");
    });
  });

  test("shows an empty state for an order or delivery without items", async ({
    page,
  }) => {
    const pharmacy = await getPharmacyLocation(facilityId);
    const order = await createPurchaseOrder();
    const delivery = await createDeliveryOrder({ destination: pharmacy.id });

    await page.goto(`${purchaseOrderUrl(pharmacy.id, order.id)}/print`);
    await expect(page.getByText("No supply requests found")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Print/ })).toHaveCount(0);

    await page.goto(`${purchaseDeliveryUrl(pharmacy.id, delivery.id)}/print`);
    await expect(page.getByText("No Supply Deliveries Found")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Print/ })).toHaveCount(0);
  });
});
