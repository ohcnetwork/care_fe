import { faker } from "@faker-js/faker";
import { expect, Locator, Page, test } from "@playwright/test";
import { getFieldErrorMessage } from "tests/helper/error";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * Every write on this screen (create, edit and delete) POSTs the facility's
 * *entire* discount list back to `set_monetary_config`, and edit/delete target
 * a row by its array index. Two tests writing at once would clobber each other,
 * so this file runs serially.
 */
test.describe.configure({ mode: "serial" });

test.describe("Discount Code edit and delete", () => {
  let facilityId: string;

  const discountCodesPath = () =>
    `/facility/${facilityId}/settings/billing/discount_codes`;

  function uniqueNames() {
    const suffix = faker.string.alphanumeric({ length: 8, casing: "lower" });
    return { name: `Discount ${suffix}`, code: `code-${suffix}` };
  }

  function searchBox(page: Page): Locator {
    return page.getByPlaceholder("Search", { exact: true });
  }

  function rowFor(page: Page, name: string): Locator {
    return page.getByRole("row").filter({ hasText: name });
  }

  /** Waits for the whole-list POST that backs create, edit and delete. */
  function waitForMonetaryConfigPost(page: Page) {
    return page.waitForResponse(
      (response) =>
        response.url().includes("/set_monetary_config/") &&
        response.request().method() === "POST" &&
        response.ok(),
    );
  }

  /** Seeds a facility discount code through the real create sheet. */
  async function createDiscountCode(page: Page) {
    const { name, code } = uniqueNames();

    await page
      .getByRole("button", { name: "Create Discount Code", exact: true })
      .click();

    const sheet = page.getByRole("dialog");
    await expect(
      sheet.getByRole("heading", { name: "Create Discount Code" }),
    ).toBeVisible();

    await sheet.getByRole("textbox", { name: "Name", exact: true }).fill(name);
    await sheet.getByRole("textbox", { name: "Code", exact: true }).fill(code);

    const created = waitForMonetaryConfigPost(page);
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await created;

    await expectToast(page, "Discount code created successfully");
    await expect(rowFor(page, name)).toBeVisible();

    return { name, code };
  }

  /**
   * The row's Edit (pencil) and Delete (trash) controls are icon-only ghost
   * buttons with no accessible name, so they can only be told apart by
   * position. They render only for facility codes, never for instance ones.
   */
  async function rowActions(page: Page, name: string) {
    const buttons = rowFor(page, name).getByRole("button");
    await expect(buttons).toHaveCount(2);
    return { edit: buttons.nth(0), delete: buttons.nth(1) };
  }

  async function openEditSheet(page: Page, name: string) {
    const { edit } = await rowActions(page, name);
    await edit.click();

    const sheet = page.getByRole("dialog");
    await expect(
      sheet.getByRole("heading", { name: "Edit Discount Code" }),
    ).toBeVisible();
    return sheet;
  }

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    await page.goto(discountCodesPath());
    await expect(
      page.getByRole("button", { name: "Create Discount Code", exact: true }),
    ).toBeVisible();
  });

  test("prefills the edit sheet and keeps Save disabled until the form is dirty", async ({
    page,
  }) => {
    const seeded = await createDiscountCode(page);

    await test.step("Seeded code is a facility code with row actions", async () => {
      await expect(rowFor(page, seeded.name)).toContainText("Facility");
      await expect(rowFor(page, seeded.name)).toContainText(seeded.code);
    });

    await test.step("Edit sheet opens prefilled with the saved values", async () => {
      const sheet = await openEditSheet(page, seeded.name);

      await expect(
        sheet.getByRole("textbox", { name: "Name", exact: true }),
      ).toHaveValue(seeded.name);
      await expect(
        sheet.getByRole("textbox", { name: "Code", exact: true }),
      ).toHaveValue(seeded.code);
      await expect(
        sheet.getByRole("button", { name: "Save", exact: true }),
      ).toBeDisabled();
    });

    await test.step("Typing in a field enables Save", async () => {
      const sheet = page.getByRole("dialog");
      await sheet
        .getByRole("textbox", { name: "Name", exact: true })
        .fill(`${seeded.name} edited`);
      await expect(
        sheet.getByRole("button", { name: "Save", exact: true }),
      ).toBeEnabled();
    });
  });

  test("renames a discount code and persists the change without clobbering its code", async ({
    page,
  }) => {
    const seeded = await createDiscountCode(page);
    const renamed = `${seeded.name} renamed`;

    await test.step("Save the new name", async () => {
      const sheet = await openEditSheet(page, seeded.name);
      await sheet
        .getByRole("textbox", { name: "Name", exact: true })
        .fill(renamed);

      const updated = waitForMonetaryConfigPost(page);
      await sheet.getByRole("button", { name: "Save", exact: true }).click();
      await updated;
    });

    await test.step("Toast shows and the sheet closes", async () => {
      await expectToast(page, "Discount code updated successfully");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    });

    await test.step("The list shows the new name and the untouched code", async () => {
      const row = rowFor(page, renamed);
      await expect(row).toBeVisible();
      await expect(row).toContainText(seeded.code);
      await expect(rowFor(page, seeded.name)).toHaveCount(0);
    });

    await test.step("The change survives a reload", async () => {
      await page.reload();
      await searchBox(page).fill(renamed);

      const row = rowFor(page, renamed);
      await expect(row).toBeVisible();
      await expect(row).toContainText(seeded.code);
    });
  });

  test("rejects a whitespace-only name and keeps the edit sheet open", async ({
    page,
  }) => {
    const seeded = await createDiscountCode(page);

    const sheet = await openEditSheet(page, seeded.name);
    const nameInput = sheet.getByRole("textbox", { name: "Name", exact: true });

    await test.step("Submit a name of only spaces", async () => {
      await nameInput.fill("   ");
      await sheet.getByRole("button", { name: "Save", exact: true }).click();
    });

    await test.step("The field errors and nothing is saved", async () => {
      const error = getFieldErrorMessage(nameInput);
      await expect(error).toBeVisible();
      await expect(error).toHaveText("This field is required");
      await expect(
        sheet.getByRole("heading", { name: "Edit Discount Code" }),
      ).toBeVisible();
    });

    await test.step("The original name is intact after a reload", async () => {
      await page.reload();
      await searchBox(page).fill(seeded.name);
      await expect(rowFor(page, seeded.name)).toBeVisible();
    });
  });

  test("cancelling the delete confirmation keeps the discount code", async ({
    page,
  }) => {
    const seeded = await createDiscountCode(page);

    const { delete: deleteButton } = await rowActions(page, seeded.name);
    await deleteButton.click();

    const dialog = page.getByRole("alertdialog");
    await test.step("The confirmation spells out the consequence", async () => {
      await expect(
        dialog.getByRole("heading", { name: "Confirm Delete" }),
      ).toBeVisible();
      await expect(dialog).toContainText(
        "Are you sure you want to delete this discount code? This action cannot be undone.",
      );
    });

    await test.step("Cancel leaves the code in place", async () => {
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(rowFor(page, seeded.name)).toBeVisible();

      await page.reload();
      await searchBox(page).fill(seeded.name);
      await expect(rowFor(page, seeded.name)).toBeVisible();
    });
  });

  test("deletes a discount code and it stays gone after a reload", async ({
    page,
  }) => {
    const seeded = await createDiscountCode(page);

    await test.step("Confirm the deletion", async () => {
      const { delete: deleteButton } = await rowActions(page, seeded.name);
      await deleteButton.click();

      const dialog = page.getByRole("alertdialog");
      const deleted = waitForMonetaryConfigPost(page);
      await dialog.getByRole("button", { name: /^Confirm/ }).click();
      await deleted;
    });

    await test.step("Toast shows and the row disappears", async () => {
      await expectToast(page, "Discount code deleted successfully");
      await expect(rowFor(page, seeded.name)).toHaveCount(0);
    });

    await test.step("Searching for it reports no match", async () => {
      await searchBox(page).fill(seeded.name);
      await expect(
        page.getByText("No discount codes match this search"),
      ).toBeVisible();
    });

    await test.step("It is still gone after a reload", async () => {
      await page.reload();
      await searchBox(page).fill(seeded.name);
      await expect(
        page.getByText("No discount codes match this search"),
      ).toBeVisible();
      await expect(rowFor(page, seeded.name)).toHaveCount(0);
    });
  });
});
