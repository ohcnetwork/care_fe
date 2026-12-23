import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  createBillingSettingsFacility,
  discountCode,
  discountComponent,
  getBillingSettings,
  INSTANCE_DISCOUNT_CODES,
  setDiscountSettings,
} from "tests/helper/billingSettings";
import { expectToast } from "tests/helper/ui";

/**
 * Editing and deleting facility discount codes. Each test uses a facility of
 * its own, with codes seeded through the API.
 * Docs: flows/billing/billing-settings/edit-or-delete-discount-code.mdx.
 */

test.use({ storageState: "tests/.auth/user.json" });

const DELETE_CONFIRMATION =
  "Are you sure you want to delete this discount code? This action cannot be undone.";

async function openCodes(page: Page, facilityId: string) {
  await page.goto(`/facility/${facilityId}/settings/billing/discount_codes`);
  await expect(
    page.getByRole("button", { name: "Create Discount Code" }),
  ).toBeVisible();
}

function codeRow(page: Page, display: string): Locator {
  return page.getByRole("row").filter({ hasText: display });
}

// The pencil and trash buttons of a row have no accessible name; a facility
// row has these two buttons, in this order.
const editButton = (row: Locator) => row.getByRole("button").nth(0);
const deleteButton = (row: Locator) => row.getByRole("button").nth(1);

const confirmDialog = (page: Page) =>
  page.getByRole("alertdialog", { name: "Confirm Delete" });

test("edits a facility discount code", async ({ page, request }) => {
  const facilityId = await createBillingSettingsFacility(request);
  const code = discountCode("To rename");
  const other = discountCode("Untouched");
  await setDiscountSettings(facilityId, { codes: [code, other] });
  const newName = `${code.display} renamed`;

  await openCodes(page, facilityId);
  await editButton(codeRow(page, code.display)).click();
  const sheet = page.getByRole("dialog", { name: "Edit Discount Code" });
  const name = sheet.getByRole("textbox", { name: "Name" });
  const save = sheet.getByRole("button", { name: "Save" });

  await test.step("The sheet opens with the code", async () => {
    await expect(name).toHaveValue(code.display);
    await expect(sheet.getByRole("textbox", { name: "Code" })).toHaveValue(
      code.code,
    );
    await expect(save).toBeDisabled();
  });

  await name.fill(newName);
  await save.click();
  await expectToast(page, "Discount code updated successfully");
  await expect(sheet).toBeHidden();

  await expect(codeRow(page, newName)).toContainText(code.code);
  await expect(codeRow(page, other.display)).toBeVisible();
  await page.reload();
  await expect(codeRow(page, newName)).toContainText(code.code);

  expect((await getBillingSettings(facilityId)).discount_codes).toEqual([
    { ...code, display: newName },
    other,
  ]);
});

test("deletes an unused code after confirmation; Cancel keeps it", async ({
  page,
  request,
}) => {
  const facilityId = await createBillingSettingsFacility(request);
  const code = discountCode("To delete");
  const other = discountCode("Kept");
  await setDiscountSettings(facilityId, { codes: [code, other] });

  await openCodes(page, facilityId);
  const row = codeRow(page, code.display);

  await test.step("Cancel keeps the code", async () => {
    await deleteButton(row).click();
    const dialog = confirmDialog(page);
    await expect(dialog).toContainText(DELETE_CONFIRMATION);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expect(row).toBeVisible();
  });

  await test.step("Confirm deletes it", async () => {
    await deleteButton(row).click();
    await confirmDialog(page).getByRole("button", { name: "Confirm" }).click();
    await expectToast(page, "Discount code deleted successfully");
    await expect(row).toHaveCount(0);
    await expect(codeRow(page, other.display)).toBeVisible();
    await page.reload();
    await expect(codeRow(page, other.display)).toBeVisible();
    await expect(row).toHaveCount(0);
  });

  expect((await getBillingSettings(facilityId)).discount_codes).toEqual([
    other,
  ]);
});

test("refuses to delete a code that a discount component uses", async ({
  page,
  request,
}) => {
  const facilityId = await createBillingSettingsFacility(request);
  const code = discountCode("In use");
  await setDiscountSettings(facilityId, {
    codes: [code],
    components: [discountComponent(10, code)],
  });

  const row = codeRow(page, code.display);

  await test.step("Delete the code that a component uses", async () => {
    await openCodes(page, facilityId);
    await deleteButton(row).click();
    await confirmDialog(page).getByRole("button", { name: "Confirm" }).click();
  });

  await test.step("The delete is refused and the code stays", async () => {
    await expectToast(page, /All monetary components code must be defined/);
    await page.reload();
    await expect(row).toBeVisible();
    expect((await getBillingSettings(facilityId)).discount_codes).toEqual([
      code,
    ]);
  });
});

test("instance codes are read-only", async ({ page, request }) => {
  const facilityId = await createBillingSettingsFacility(request);
  const code = discountCode("Facility");
  await setDiscountSettings(facilityId, { codes: [code] });

  await test.step("A facility code has its edit and delete buttons", async () => {
    await openCodes(page, facilityId);
    await expect(codeRow(page, code.display).getByRole("button")).toHaveCount(
      2,
    );
  });

  await test.step("Instance codes have no buttons", async () => {
    for (const instance of INSTANCE_DISCOUNT_CODES) {
      const row = codeRow(page, instance.display);
      await expect(row.getByText("Instance", { exact: true })).toBeVisible();
      await expect(row.getByRole("button")).toHaveCount(0);
    }
  });
});
