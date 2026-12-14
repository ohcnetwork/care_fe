import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { getPharmacyLocation } from "tests/helper/pharmacy";
import {
  createProductKnowledge,
  locationPath,
  pickProductKnowledge,
  receiveBatch,
} from "tests/helper/supply";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

/** The 15th of last month: an expired batch. */
function lastMonth() {
  const date = new Date();
  date.setDate(15);
  date.setMonth(date.getMonth() - 1);
  return date;
}

/** Filters the Inventory page by a product knowledge, as a user does. */
async function filterByProduct(page: Page, name: string) {
  await page
    .getByRole("combobox")
    .filter({ hasText: "Search Product Knowledge" })
    .click();
  await pickProductKnowledge(page, name);
  await expect(page).toHaveURL(/[?&]product_knowledge_id=/);
}

test.describe("Inventory stock levels", () => {
  test("shows each batch with its stock, expiry and price", async ({
    page,
  }) => {
    const pharmacy = await getPharmacyLocation(facilityId);
    const stamp = faker.string.alphanumeric(8).toUpperCase();
    const productKnowledge = await createProductKnowledge(
      `E2E Stock levels ${stamp}`,
    );
    const expiredLot = `EXP-${stamp}`;
    const expiry = lastMonth();
    const lowProductId = await receiveBatch({
      productKnowledge,
      locationId: pharmacy.id,
      quantity: 5,
      lotNumber: expiredLot,
      expirationDate: expiry.toISOString(),
      price: "12.5",
    });
    await receiveBatch({
      productKnowledge,
      locationId: pharmacy.id,
      quantity: 50,
      lotNumber: null,
      price: "25",
    });
    const rows = page
      .getByRole("row")
      .filter({ hasText: productKnowledge.name });
    const lowRow = rows.filter({ hasText: expiredLot });
    const highRow = rows.filter({ hasNotText: expiredLot });
    // Columns: Product, Net Content, Status, Expiration Date, Batch, Base Price
    const cell = (row: typeof rows, index: number) =>
      row.getByRole("cell").nth(index);

    await page.goto(`${locationPath(pharmacy.id)}/inventory/summary`);
    await expect(
      page.getByRole("heading", { name: "Inventory", exact: true }),
    ).toBeVisible();
    await filterByProduct(page, productKnowledge.name);

    await test.step("Each batch shows its stock, expiry, batch and base price", async () => {
      await expect(rows).toHaveCount(2);
      await expect(cell(lowRow, 1)).toHaveText(/^5\.00\s*count$/);
      await expect(cell(lowRow, 1)).toHaveClass(/text-yellow-600/);
      await expect(cell(lowRow, 2)).toHaveText("Active");
      await expect(cell(lowRow, 3)).toContainText(
        await page.evaluate(
          (iso) => new Date(iso).toLocaleDateString(),
          expiry.toISOString(),
        ),
      );
      await expect(cell(lowRow, 3)).toContainText("Expired");
      await expect(cell(lowRow, 4)).toHaveText(expiredLot);
      await expect(cell(lowRow, 5)).toHaveText("₹12.50");

      await expect(cell(highRow, 1)).toHaveText(/^50\.00\s*count$/);
      await expect(cell(highRow, 1)).not.toHaveClass(/text-yellow-600/);
      await expect(cell(highRow, 3)).not.toContainText("Expired");
      await expect(cell(highRow, 4)).toHaveText("-");
      await expect(cell(highRow, 5)).toHaveText("₹25.00");
    });

    await test.step("Sorting by net content reorders the batches", async () => {
      await page.getByRole("combobox").filter({ hasText: "Sort By" }).click();
      await page
        .getByRole("option", { name: "Highest Net Content First" })
        .click();
      await expect(page).toHaveURL(/[?&]ordering=-net_content(&|$)/);
      await expect(cell(rows.first(), 1)).toHaveText(/^50\.00\s*count$/);
      await page
        .getByRole("combobox")
        .filter({ hasText: "Highest Net Content First" })
        .click();
      await page
        .getByRole("option", { name: "Lowest Net Content First" })
        .click();
      await expect(page).toHaveURL(/[?&]ordering=net_content(&|$)/);
      await expect(cell(rows.first(), 1)).toHaveText(/^5\.00\s*count$/);
    });

    await test.step("The Expired filter keeps only the expired batch", async () => {
      await page.getByRole("button", { name: "Filters", exact: true }).click();
      await page
        .getByRole("option", { name: "Expiration Date", exact: true })
        .click();
      await page
        .getByRole("menuitem", { name: "Expired", exact: true })
        .click();
      await page.keyboard.press("Escape");
      await expect(page).toHaveURL(/[?&]product_expiration_date_before=/);
      await expect(rows).toHaveCount(1);
      await expect(lowRow).toHaveCount(1);
    });

    await test.step("The product name opens the batch in Settings", async () => {
      await lowRow.getByRole("link", { name: productKnowledge.name }).click();
      await expect(page).toHaveURL(
        new RegExp(`/settings/product/${lowProductId}$`),
      );
      await expect(page.getByText(`Lot Number: ${expiredLot}`)).toBeVisible();
    });
  });

  test("shows the empty state for a product with no stock", async ({
    page,
  }) => {
    const pharmacy = await getPharmacyLocation(facilityId);
    const productKnowledge = await createProductKnowledge();

    await test.step("Filter the Pharmacy's inventory by a product it has no stock of", async () => {
      await page.goto(`${locationPath(pharmacy.id)}/inventory/summary`);
      await filterByProduct(page, productKnowledge.name);
    });

    await test.step("The list shows the empty state instead of a table", async () => {
      await expect(page.getByText("No inventory items found")).toBeVisible();
      await expect(
        page.getByText(
          "There are no inventory items in this location yet or try adjusting your filters",
        ),
      ).toBeVisible();
      await expect(page.getByRole("table")).toHaveCount(0);
    });
  });
});
