import { expect, type Page, test } from "@playwright/test";
import { getPharmacyLocation } from "tests/helper/pharmacy";
import {
  addPurchaseDeliveryItem,
  createDeliveryOrder,
  createProduct,
  createProductKnowledge,
  deliveryOrderStatus,
  detailValue,
  getLocationByName,
  locationPath,
  purchaseDeliveryUrl,
} from "tests/helper/supply";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Keyboard shortcuts of the inventory pages, as a facility admin: R raises a
 * stock request on To Receive; on a Draft purchase delivery A adds an item,
 * E edits the delivery, P opens the print preview and M approves it, but A
 * and P do nothing while typing in a text box. (E and M are unavailable while
 * an item row is open, and the To Receive page has no text box whose keys
 * reach the page.)
 */

test.use({ storageState: "tests/.auth/facilityAdmin.json" });

const facilityId = getFacilityId();

/** Starts recording the keys whose keydown reaches the document. */
async function recordKeysAtDocument(page: Page) {
  await page.evaluate(() => {
    const keys: string[] = [];
    (window as unknown as { e2eKeys: string[] }).e2eKeys = keys;
    document.addEventListener("keydown", (event) => keys.push(event.key));
  });
}

function keysAtDocument(page: Page) {
  return page.evaluate(
    () => (window as unknown as { e2eKeys: string[] }).e2eKeys,
  );
}

function pendingChanges(page: Page) {
  return page.getByRole("form", { name: "Pending changes", exact: true });
}

test("R raises a stock request on To Receive", async ({ page }) => {
  const lab = await getLocationByName("Bio-Chemistry Lab", facilityId);
  const toReceive = `${locationPath(lab.id)}/inventory/internal/receive`;
  await page.goto(toReceive);
  const raise = page.getByRole("link", { name: /^Raise Stock Request/ });
  await expect(raise).toBeVisible();
  // The link shows its shortcut.
  await expect(
    raise.locator('[data-shortcut-id="raise-stock-request"]'),
  ).toHaveText(/^r$/i);

  await test.step("R opens Create Order", async () => {
    await page.keyboard.press("r");
    await expect(page).toHaveURL(new RegExp(`${toReceive}/orders/new(\\?|$)`));
    await expect(
      page.getByRole("heading", { name: "Create Order" }),
    ).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Name" })).toBeVisible();
  });
});

test("A, E, P and M act on a Draft purchase delivery, but not while typing", async ({
  page,
}) => {
  test.slow();
  const pharmacy = await getPharmacyLocation(facilityId);
  const productKnowledge = await createProductKnowledge();
  const order = await createDeliveryOrder({ destination: pharmacy.id });
  await addPurchaseDeliveryItem(order.id, {
    productId: await createProduct({ productKnowledge }),
    quantity: 4,
  });
  const deliveryUrl = purchaseDeliveryUrl(pharmacy.id, order.id);
  const heading = page.getByRole("heading", { name: order.name, exact: true });

  await page.goto(deliveryUrl);
  await expect(heading).toBeVisible();
  await expect(detailValue(page, "Status")).toHaveText("Draft");
  await expect(
    page.getByRole("button", { name: /^Mark as Approved\b/ }),
  ).toBeEnabled();

  await test.step("A opens a Pending changes row; typing in its search fires no shortcut", async () => {
    await recordKeysAtDocument(page);
    await page.keyboard.press("a");
    const search = page.getByPlaceholder("Search Product Knowledge");
    await expect(search).toBeVisible();
    await expect(pendingChanges(page)).toBeVisible();
    const rows = pendingChanges(page).locator("tbody tr");
    await expect(rows).toHaveCount(1);
    await search.pressSequentially("pame");
    await expect(search).toHaveValue("pame");
    // The keys reached the page's shortcut handler, which left them to the
    // text box: P did not open the print preview and A added no row.
    expect(await keysAtDocument(page)).toEqual(["a", "p", "a", "m", "e"]);
    await expect(page).toHaveURL(deliveryUrl);
    await expect(rows).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(search).toBeHidden();
    await pendingChanges(page)
      .getByRole("button", { name: "Discard Changes" })
      .click();
    await expect(pendingChanges(page)).toBeHidden();
    expect(await deliveryOrderStatus(order.id)).toBe("draft");
  });

  await test.step("E opens Edit Delivery; Cancel returns to the delivery", async () => {
    await page.keyboard.press("e");
    await expect(page).toHaveURL(`${deliveryUrl}/edit`);
    await expect(
      page.getByRole("heading", { name: "Edit Delivery" }),
    ).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue(
      order.name,
    );
    await page.getByRole("button", { name: /^Cancel\b/ }).click();
    await expect(page).toHaveURL(deliveryUrl);
    await expect(heading).toBeVisible();
  });

  await test.step("P opens the print preview; Back returns to the delivery", async () => {
    await page.keyboard.press("p");
    await expect(page).toHaveURL(`${deliveryUrl}/print`);
    await expect(page.getByRole("button", { name: /^Print/ })).toBeEnabled();
    await expect(page.getByText(order.name).first()).toBeVisible();
    await page.getByRole("button", { name: /^Back/ }).click();
    await expect(page).toHaveURL(deliveryUrl);
    await expect(heading).toBeVisible();
  });

  await test.step("M marks the delivery as approved", async () => {
    await expect(detailValue(page, "Status")).toHaveText("Draft");
    await page.keyboard.press("m");
    await expectToast(page, "Order marked as approved successfully.");
    await expect(detailValue(page, "Status")).toHaveText("Pending");
    expect(await deliveryOrderStatus(order.id)).toBe("pending");
  });
});
