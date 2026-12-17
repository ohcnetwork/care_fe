import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  createBillingSettingsFacility,
  discountCode,
  getBillingSettings,
  setDiscountSettings,
} from "tests/helper/billingSettings";
import { getFieldErrorMessage } from "tests/helper/error";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Creating a facility discount component. Tests that save use a facility of
 * their own: discount components are facility-wide.
 * Docs: flows/billing/billing-settings/create-discount-component.mdx.
 */

test.use({ storageState: "tests/.auth/user.json" });

async function openCreateSheet(page: Page, facilityId: string) {
  await page.goto(
    `/facility/${facilityId}/settings/billing/discount_components`,
  );
  await page.getByRole("button", { name: "Create Discount Component" }).click();
  const sheet = page.getByRole("dialog", { name: "Create Discount Component" });
  await expect(
    sheet.getByRole("heading", { name: "Create Discount Component" }),
  ).toBeVisible();
  return sheet;
}

/** The Factor / Amount switch next to the value. */
function valueType(sheet: Locator): Locator {
  return sheet.getByRole("combobox").filter({ hasText: /^(Factor|Amount)$/ });
}

/** Whether the browser finds the number box's value out of its range. */
function rangeError(input: Locator) {
  return input.evaluate((element: HTMLInputElement) =>
    element.validity.rangeOverflow
      ? "overflow"
      : element.validity.rangeUnderflow
        ? "underflow"
        : null,
  );
}

async function chooseValueType(
  page: Page,
  sheet: Locator,
  type: "Factor" | "Amount",
) {
  await valueType(sheet).click();
  await page.getByRole("option", { name: type, exact: true }).click();
  await expect(valueType(sheet)).toHaveText(type);
}

test.describe("Discount Component Settings", () => {
  test("should reject whitespace-only input in required text fields", async ({
    page,
  }) => {
    // Nothing is saved, so the fixture facility is fine here.
    const sheet = await openCreateSheet(page, getFacilityId());

    const nameInput = sheet.getByRole("textbox", { name: "Name" });
    await nameInput.fill("   ");

    await sheet.getByRole("button", { name: "Save" }).click();

    const errorMessage = getFieldErrorMessage(nameInput);
    await expect(errorMessage).toBeVisible();
    await expect(errorMessage).toHaveText("This field is required");
  });

  test("creates a percentage discount component with a code", async ({
    page,
    request,
  }) => {
    const facilityId = await createBillingSettingsFacility(request);
    const code = discountCode("Staff");
    await setDiscountSettings(facilityId, { codes: [code] });
    const title = `E2E Staff discount ${Date.now()}`;

    const sheet = await openCreateSheet(page, facilityId);
    const save = sheet.getByRole("button", { name: "Save" });
    await expect(save).toBeDisabled();
    // A new component starts with an amount.
    await expect(valueType(sheet)).toHaveText("Amount");

    await sheet.getByRole("textbox", { name: "Name" }).fill(title);
    await chooseValueType(page, sheet, "Factor");
    await sheet.getByRole("spinbutton").fill("10");
    await sheet.getByRole("combobox", { name: "Discount Code" }).click();
    await page
      .getByRole("option", { name: `${code.display} (${code.code})` })
      .click();
    await save.click();

    await expectToast(page, "Discount component created!");
    await expect(sheet).toBeHidden();

    const row = page.getByRole("row").filter({ hasText: title });

    await test.step("The new component is listed as a Facility component", async () => {
      await expect(row.getByText("Facility", { exact: true })).toBeVisible();
      await expect(row).toContainText(code.code);
      await expect(row).toContainText("10.00%");
      await page.reload();
      await expect(row).toContainText("10.00%");
    });

    const [saved] = (await getBillingSettings(facilityId))
      .discount_monetary_components;
    expect(saved).toMatchObject({
      title,
      monetary_component_type: "discount",
      code: { code: code.code, display: code.display },
    });
    expect(Number(saved.factor)).toBe(10);
    expect(saved.amount ?? null).toBeNull();
  });

  test("creates a fixed-amount discount component without a code", async ({
    page,
    request,
  }) => {
    const facilityId = await createBillingSettingsFacility(request);
    await setDiscountSettings(facilityId, {});
    const title = `E2E Flat discount ${Date.now()}`;

    await test.step("Save a fixed amount without a code", async () => {
      const sheet = await openCreateSheet(page, facilityId);
      await sheet.getByRole("textbox", { name: "Name" }).fill(title);
      await sheet.getByRole("spinbutton").fill("75");
      await sheet.getByRole("button", { name: "Save" }).click();
    });

    await test.step("The component is listed and saved as a Facility amount", async () => {
      await expectToast(page, "Discount component created!");
      const row = page.getByRole("row").filter({ hasText: title });
      await expect(row).toContainText("₹75.00");
      await expect(row.getByText("Facility", { exact: true })).toBeVisible();
      const [saved] = (await getBillingSettings(facilityId))
        .discount_monetary_components;
      expect(saved.title).toBe(title);
      expect(Number(saved.amount)).toBe(75);
      expect(saved.code ?? null).toBeNull();
    });
  });

  test("validates the amount and factor and clears the value on switch", async ({
    page,
    request,
  }) => {
    const facilityId = await createBillingSettingsFacility(request);
    await setDiscountSettings(facilityId, {});
    const sheet = await openCreateSheet(page, facilityId);
    const value = sheet.getByRole("spinbutton");
    const save = sheet.getByRole("button", { name: "Save" });
    await sheet
      .getByRole("textbox", { name: "Name" })
      .fill(`E2E Invalid ${Date.now()}`);

    // The browser checks the range of the number box before the form's own
    // checks run, so it refuses the save with its own message.
    await test.step("A factor above 100 is refused", async () => {
      await chooseValueType(page, sheet, "Factor");
      await value.fill("150");
      await save.click();
      expect(await rangeError(value)).toBe("overflow");
      await expect(sheet).toBeVisible();
    });

    await test.step("A negative factor is refused", async () => {
      await value.fill("-1");
      await save.click();
      expect(await rangeError(value)).toBe("underflow");
      await expect(sheet).toBeVisible();
    });

    await test.step("Switching to Amount clears the value", async () => {
      await chooseValueType(page, sheet, "Amount");
      await expect(value).toHaveValue("");
    });

    await test.step("A negative amount is refused", async () => {
      await value.fill("-5");
      await save.click();
      expect(await rangeError(value)).toBe("underflow");
    });

    await test.step("Switching back to Factor clears the value", async () => {
      await chooseValueType(page, sheet, "Factor");
      await expect(value).toHaveValue("");
    });

    await expect(sheet).toBeVisible();
    expect(
      (await getBillingSettings(facilityId)).discount_monetary_components,
    ).toEqual([]);
  });
});
