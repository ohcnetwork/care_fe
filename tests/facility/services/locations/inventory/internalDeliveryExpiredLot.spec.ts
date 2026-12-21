import { expect, type Page, test } from "@playwright/test";
import { locationStock } from "tests/helper/inventory";
import { getPharmacyLocation } from "tests/helper/pharmacy";
import {
  chooseAutocompleteOption,
  createProductKnowledge,
  deliveryItemsTable,
  deliveryOrderStatus,
  detailValue,
  getLocationByName,
  internalDeliveryUrl,
  locationPath,
  pickProductKnowledge,
  receiveBatch,
} from "tests/helper/supply";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * A facility admin sends a ward's expired lot back to the store: unlike a
 * dispense, an internal delivery can take an expired lot.
 */

test.use({ storageState: "tests/.auth/facilityAdmin.json" });

const facilityId = getFacilityId();

function pendingChanges(page: Page) {
  return page.getByRole("form", { name: "Pending changes", exact: true });
}

/** The 15th of last month: a lot that has expired. */
function lastMonth() {
  const date = new Date();
  date.setDate(15);
  date.setMonth(date.getMonth() - 1);
  return date;
}

test("a ward returns an expired lot to the store with an internal delivery", async ({
  page,
}) => {
  test.slow();
  const pharmacy = await getPharmacyLocation(facilityId);
  const ward = await getLocationByName("Bio-Chemistry Lab", facilityId);
  const productKnowledge = await createProductKnowledge();
  const lotNumber = `E2E-EXP-${productKnowledge.slug.slice(-8).toUpperCase()}`;
  const expiry = lastMonth();
  const productId = await receiveBatch({
    productKnowledge,
    locationId: ward.id,
    quantity: 8,
    lotNumber,
    expirationDate: expiry.toISOString(),
  });
  expect(await locationStock(productId, ward.id)).toBe(8);
  const name = `E2E Expired return ${lotNumber}`;
  const form = pendingChanges(page);
  let deliveryId = "";

  await test.step("Create Delivery at the ward sends a Draft delivery to the store", async () => {
    await page.goto(
      `${locationPath(ward.id)}/inventory/internal/dispatch/deliveries`,
    );
    await page.getByRole("link", { name: /^Create Delivery/ }).click();
    await page.getByRole("textbox", { name: "Name" }).fill(name);
    await chooseAutocompleteOption(
      page,
      page.getByRole("combobox").filter({ hasText: "Select Location" }),
      "Search location",
      pharmacy.name,
    );
    await page.getByRole("button", { name: /^Create\b/ }).click();
    await expectAndDismissToast(page, "Order created successfully");
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    await expect(detailValue(page, "Origin")).toHaveText(ward.name);
    await expect(detailValue(page, "Deliver To")).toHaveText(pharmacy.name);
    deliveryId = new URL(page.url()).pathname.split("/").at(-1)!;
  });

  await test.step("Select stock offers the expired lot with its expiry, without the dispensing block", async () => {
    await page.getByRole("button", { name: /^Add Item\b/ }).click();
    await pickProductKnowledge(page, productKnowledge.name);
    // The picker's trigger wraps a button of the same name.
    await form
      .getByRole("button", { name: /^Select stock$/ })
      .last()
      .click();
    const lots = page.getByRole("dialog");
    const lot = lots.locator("label").filter({ hasText: lotNumber });
    const expiryText = `Expiry: ${String(expiry.getMonth() + 1).padStart(2, "0")}/${expiry.getFullYear()}`;
    await expect(lot).toContainText(expiryText);
    await expect(lot).toContainText(/8(?:\.00)? count/);
    await expect(lots.getByText(/cannot be dispensed/)).toHaveCount(0);
    await expect(lot.getByRole("checkbox")).toBeEnabled();
    await lot.getByRole("checkbox").check();
    await page.keyboard.press("Escape");
    await expect(
      form.getByRole("button", { name: new RegExp(`^${lotNumber}`) }).last(),
    ).toBeVisible();
  });

  await test.step("Saving 5 units takes them from the ward; approving sends the delivery", async () => {
    await form.getByRole("spinbutton").fill("5");
    await form.getByRole("button", { name: /^Save Changes\b/ }).click();
    await expectAndDismissToast(page, "1 item created successfully");
    await expect(form).toBeHidden();
    const row = deliveryItemsTable(page)
      .locator("tbody tr")
      .filter({ hasText: lotNumber });
    await expect(row).toContainText("In Progress");
    expect(await locationStock(productId, ward.id)).toBe(3);
    await page.getByRole("button", { name: /^Mark as Approved\b/ }).click();
    await expectToast(page, "Order marked as approved successfully.");
    await expect(detailValue(page, "Status")).toHaveText("Pending");
  });

  await test.step("The store receives it and completes the delivery", async () => {
    await page.goto(
      `${locationPath(pharmacy.id)}/inventory/internal/receive/deliveries`,
    );
    await page
      .getByRole("row")
      .filter({ has: page.getByRole("cell", { name, exact: true }) })
      .getByRole("link", { name: "View Details" })
      .click();
    await expect(page).toHaveURL(
      internalDeliveryUrl(pharmacy.id, deliveryId, "receive"),
    );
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
    expect(await deliveryOrderStatus(deliveryId)).toBe("completed");
  });

  await test.step("The stock moved from the ward to the store", async () => {
    expect(await locationStock(productId, ward.id)).toBe(3);
    expect(await locationStock(productId, pharmacy.id)).toBe(5);
    await page.goto(
      `${locationPath(pharmacy.id)}/inventory/summary?product_knowledge_id=${productKnowledge.id}`,
    );
    const row = page
      .getByRole("row")
      .filter({ hasText: productKnowledge.name });
    // Columns: Product, Net Content, Status, Expiration Date, Batch, Base Price
    await expect(row.getByRole("cell").nth(1)).toHaveText(/^5\.00\s*count$/);
    await expect(row.getByRole("cell").nth(3)).toContainText("Expired");
    await expect(row.getByRole("cell").nth(4)).toHaveText(lotNumber);
  });
});
