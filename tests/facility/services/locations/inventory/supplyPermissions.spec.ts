import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { apiList } from "tests/helper/api";
import {
  createSupplier,
  locationStock,
  seedStock,
  setDeliveryOrderStatus,
} from "tests/helper/inventory";
import { getPharmacyLocation } from "tests/helper/pharmacy";
import {
  addInternalDeliveryItem,
  chooseAutocompleteOption,
  createDeliveryOrder,
  deliveryItemsTable,
  detailValue,
  getLocationByName,
  internalDeliveryUrl,
  inventoryItemId,
  listDeliveryItems,
  locationPath,
} from "tests/helper/supply";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * care-staff and care-nurse reach the Pharmacy and the Bio-Chemistry Lab
 * through the facility's root department, where they hold Staff and Nurse.
 * Both roles can create stock requests, but only Facility Admin and Admin
 * can create or update supply deliveries.
 */

const facilityId = getFacilityId();

/** Delivery orders (internal or purchase) with exactly this name, as admin. */
async function deliveryOrdersNamed(
  name: string,
  filter: Record<string, string>,
) {
  const params = new URLSearchParams({ ...filter, limit: "100" });
  return (
    await apiList<{ name: string }>(
      `/api/v1/facility/${facilityId}/order/delivery/?${params}`,
    )
  ).filter((order) => order.name === name);
}

test.describe("Supply permissions as staff", () => {
  test.use({ storageState: "tests/.auth/staff.json" });

  test("a staff member raises a stock request but cannot create deliveries", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const pharmacy = await getPharmacyLocation(facilityId);
    const lab = await getLocationByName("Bio-Chemistry Lab", facilityId);
    const supplier = await createSupplier();

    await test.step("Raising a stock request is allowed", async () => {
      const name = `E2E Staff request ${stamp}`;
      await page.goto(`${locationPath(lab.id)}/inventory/internal/receive`);
      await page.getByRole("link", { name: /^Raise Stock Request/ }).click();
      await page.getByRole("textbox", { name: "Name" }).fill(name);
      await chooseAutocompleteOption(
        page,
        page.getByRole("combobox").filter({ hasText: "Select Location" }),
        "Search location",
        "Pharmacy",
      );
      await page.getByRole("button", { name: /^Create\b/ }).click();
      await expectToast(page, "Order created successfully");
      await expect(
        page.getByRole("heading", { name, exact: true }),
      ).toBeVisible();
      await expect(detailValue(page, "Status")).toHaveText("Draft");
    });

    await test.step("Care refuses an internal delivery from the Pharmacy", async () => {
      const name = `E2E Staff delivery ${stamp}`;
      await page.goto(
        `${locationPath(pharmacy.id)}/inventory/internal/dispatch/deliveries/new`,
      );
      await page.getByRole("textbox", { name: "Name" }).fill(name);
      await chooseAutocompleteOption(
        page,
        page.getByRole("combobox").filter({ hasText: "Select Location" }),
        "Search location",
        lab.name,
      );
      await page.getByRole("button", { name: /^Create\b/ }).click();
      await expectToast(page, "Cannot write delivery orders");
      await expect(page).toHaveURL(/\/internal\/dispatch\/deliveries\/new$/);
      expect(await deliveryOrdersNamed(name, { origin: pharmacy.id })).toEqual(
        [],
      );
    });

    await test.step("Care refuses a purchase delivery to the Pharmacy", async () => {
      const name = `E2E Staff purchase ${stamp}`;
      await page.goto(
        `${locationPath(pharmacy.id)}/inventory/external/deliveries/incoming/new`,
      );
      await page.getByRole("textbox", { name: "Name" }).fill(name);
      await chooseAutocompleteOption(
        page,
        page
          .getByRole("combobox")
          .filter({ hasText: "Select Vendor/Distributor" }),
        "Search vendor",
        supplier.name,
      );
      await page.getByRole("button", { name: /^Create\b/ }).click();
      await expectToast(page, "Cannot write delivery orders");
      await expect(page).toHaveURL(/\/external\/deliveries\/incoming\/new$/);
      expect(
        await deliveryOrdersNamed(name, { destination: pharmacy.id }),
      ).toEqual([]);
    });
  });
});

test.describe("Supply permissions as a nurse", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("a nurse cannot receive an incoming delivery into stock", async ({
    page,
  }) => {
    const pharmacy = await getPharmacyLocation(facilityId);
    const lab = await getLocationByName("Bio-Chemistry Lab", facilityId);
    const stock = await seedStock({ quantity: 10, locationId: pharmacy.id });
    const delivery = await createDeliveryOrder({
      origin: pharmacy.id,
      destination: lab.id,
    });
    await addInternalDeliveryItem(delivery.id, {
      inventoryItemId: await inventoryItemId(stock.productId, pharmacy.id),
      quantity: 4,
    });
    await setDeliveryOrderStatus(facilityId, delivery.id, "pending");

    await page.goto(internalDeliveryUrl(lab.id, delivery.id, "receive"));
    await expect(
      page.getByRole("heading", { name: delivery.name, exact: true }),
    ).toBeVisible();
    const row = deliveryItemsTable(page)
      .locator("tbody tr")
      .filter({ hasText: stock.productKnowledge.name });
    await expect(row.getByRole("checkbox")).toBeChecked();
    await page.getByRole("button", { name: /^Receive & Update Stock/ }).click();
    await page
      .getByRole("dialog", { name: "Receive & Update Stock" })
      .getByRole("button", { name: /^Confirm/ })
      .click();
    await expectToast(page, "Error updating supply deliveries");
    await page.reload();
    await expect(row).toContainText("In Progress");
    expect(
      (await listDeliveryItems(delivery.id)).map(({ status }) => status),
    ).toEqual(["in_progress"]);
    expect(await locationStock(stock.productId, lab.id)).toBe(0);
  });
});
