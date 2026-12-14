import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  createBillingSettingsFacility,
  DISCOUNT_SYSTEM,
  discountCode,
  getBillingSettings,
  INSTANCE_DISCOUNT_CODES,
  setDiscountSettings,
} from "tests/helper/billingSettings";
import { getFieldErrorMessage } from "tests/helper/error";
import { expectToast } from "tests/helper/ui";

/**
 * Creating a facility discount code. Each test uses a facility of its own:
 * discount codes are facility-wide, and the page saves them all at once.
 * Docs: flows/billing/billing-settings/create-discount-code.mdx.
 */

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Discount Code Settings", () => {
  let facilityId: string;
  let discountName: string;
  let code: string;

  test.beforeEach(async ({ page, request }) => {
    facilityId = await createBillingSettingsFacility(request);
    // Codes can be saved once the facility has a discount configuration.
    await setDiscountSettings(facilityId, {});
    discountName = `E2E ${faker.commerce.productName()}`;
    code = `e2e-${faker.string.alphanumeric(8).toLowerCase()}`;
    await page.goto(`/facility/${facilityId}/settings/billing/discount_codes`);
    await expect(
      page.getByRole("button", { name: "Create Discount Code" }),
    ).toBeVisible();
  });

  const createSheet = (page: Page) =>
    page.getByRole("dialog", { name: "Create Discount Code" });

  /** Fills and saves the Create Discount Code sheet. */
  async function submitCode(page: Page, name: string, value: string) {
    await page.getByRole("button", { name: "Create Discount Code" }).click();
    const sheet = createSheet(page);
    await sheet.getByRole("textbox", { name: "Name" }).fill(name);
    await sheet.getByRole("textbox", { name: "Code" }).fill(value);
    await sheet.getByRole("button", { name: "Save" }).click();
  }

  const codeRows = (page: Page) =>
    page
      .getByRole("row")
      .filter({ has: page.getByText("Facility", { exact: true }) });

  test("validate required Code field", async ({ page }) => {
    const sheet = createSheet(page);
    const save = sheet.getByRole("button", { name: "Save" });

    await test.step("Save stays disabled until a field changes", async () => {
      await page.getByRole("button", { name: "Create Discount Code" }).click();
      await expect(save).toBeDisabled();
      await sheet.getByRole("textbox", { name: "Name" }).fill(discountName);
      await expect(save).toBeEnabled();
    });

    await test.step("Saving without a code is refused", async () => {
      await save.click();

      const codeField = sheet.getByRole("textbox", { name: "Code" });
      await expect(codeField).toHaveAttribute("aria-invalid", "true");
      await expect(getFieldErrorMessage(codeField)).toHaveText(
        "This field is required",
      );
      await expect(sheet).toBeVisible();
      expect((await getBillingSettings(facilityId)).discount_codes).toEqual([]);
    });
  });

  test("create discount code and search", async ({ page }) => {
    await test.step("The deployment's codes are listed as Instance codes", async () => {
      for (const instance of INSTANCE_DISCOUNT_CODES) {
        const row = page.getByRole("row").filter({ hasText: instance.display });
        await expect(row.getByText("Instance", { exact: true })).toBeVisible();
        await expect(row).toContainText(instance.code);
      }
      await expect(codeRows(page)).toHaveCount(0);
    });

    await submitCode(page, discountName, code);
    await expectToast(page, "Discount code created successfully");
    await expect(createSheet(page)).toBeHidden();

    await test.step("The new code is listed as a Facility code", async () => {
      const row = page.getByRole("row").filter({ hasText: discountName });
      await expect(row.getByText("Facility", { exact: true })).toBeVisible();
      await expect(row.getByRole("cell").nth(2)).toHaveText(code);
      await page.reload();
      await expect(row).toBeVisible();
    });

    await test.step("Search finds it by name and by code", async () => {
      const searchInput = page.getByPlaceholder("Search");
      await searchInput.fill(discountName);
      await expect(page.getByRole("row")).toHaveCount(2);
      await expect(
        page.getByRole("table").getByText(discountName),
      ).toBeVisible();
      await searchInput.fill(code);
      await expect(page.getByRole("row")).toHaveCount(2);
      await searchInput.fill(faker.string.alphanumeric(12));
      await expect(
        page.getByText("No discount codes match this search"),
      ).toBeVisible();
    });

    await test.step("Discount components can use it", async () => {
      await page.goto(
        `/facility/${facilityId}/settings/billing/discount_components`,
      );
      await page
        .getByRole("button", { name: "Create Discount Component" })
        .click();
      const sheet = page.getByRole("dialog", {
        name: "Create Discount Component",
      });
      await sheet.getByRole("combobox", { name: "Discount Code" }).click();
      await expect(
        page.getByRole("option", { name: `${discountName} (${code})` }),
      ).toBeVisible();
    });

    expect((await getBillingSettings(facilityId)).discount_codes).toEqual([
      { code, display: discountName, system: DISCOUNT_SYSTEM },
    ]);
  });

  test("refuses a duplicate facility code and an instance code", async ({
    page,
  }) => {
    const existing = discountCode("Existing");
    await setDiscountSettings(facilityId, { codes: [existing] });
    await page.reload();
    await expect(codeRows(page)).toHaveCount(1);

    await test.step("A code the facility already has", async () => {
      await submitCode(page, discountName, existing.code);
      await expectToast(page, /Duplicate codes are not allowed/);
      await expect(codeRows(page)).toHaveCount(1);
      await expect(
        page.getByRole("row").filter({ hasText: discountName }),
      ).toHaveCount(0);
    });

    await test.step("A code of the deployment", async () => {
      await submitCode(page, discountName, INSTANCE_DISCOUNT_CODES[0].code);
      await expectToast(page, /Redefining system codes are not allowed/);
      await expect(codeRows(page)).toHaveCount(1);
    });

    await page.reload();
    await expect(codeRows(page)).toHaveCount(1);
    expect((await getBillingSettings(facilityId)).discount_codes).toEqual([
      existing,
    ]);
  });
});

test("refuses to save a code until the facility has a discount configuration", async ({
  page,
  request,
}) => {
  const facilityId = await createBillingSettingsFacility(request);
  const code = discountCode("Too early");

  await test.step("Fill and save a new code", async () => {
    await page.goto(`/facility/${facilityId}/settings/billing/discount_codes`);
    await page.getByRole("button", { name: "Create Discount Code" }).click();
    const sheet = page.getByRole("dialog", { name: "Create Discount Code" });
    await sheet.getByRole("textbox", { name: "Name" }).fill(code.display);
    await sheet.getByRole("textbox", { name: "Code" }).fill(code.code);
    await sheet.getByRole("button", { name: "Save" }).click();
  });

  await test.step("Each missing configuration field is reported, and nothing is saved", async () => {
    // One message for each missing field of the discount configuration.
    await expect(
      page.locator("[data-sonner-toast]").filter({ hasText: "Field required" }),
    ).toHaveCount(2);
    await expect(
      page.getByRole("row").filter({ hasText: code.display }),
    ).toHaveCount(0);
    expect((await getBillingSettings(facilityId)).discount_codes).toEqual([]);
  });
});
