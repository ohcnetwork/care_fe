import { expect, test, type Page } from "@playwright/test";
import {
  createBillingSettingsFacility,
  discountCode,
  discountComponent,
  getBillingSettings,
  setDiscountSettings,
} from "tests/helper/billingSettings";
import { expectToast } from "tests/helper/ui";

/**
 * The facility's discount configuration: how many discounts apply to a charge
 * item, and in which order. Each test uses a facility of its own, so the
 * facility-wide setting never reaches other specs.
 * Docs: flows/billing/billing-settings/set-discount-configuration.mdx.
 */

test.use({ storageState: "tests/.auth/user.json" });

const MAX = "Maximum Applicable Discounts";
const ORDER = "Applicability Order";

async function openConfiguration(page: Page, facilityId: string) {
  await page.goto(
    `/facility/${facilityId}/settings/billing/discount_configuration`,
  );
  await expect(
    page
      .locator("section")
      .getByRole("heading", { name: "Discount Configuration" }),
  ).toBeVisible();
}

/** The saved value the page shows under a label. */
function savedValue(page: Page, label: string) {
  return page
    .getByText(label, { exact: true })
    .locator("xpath=following-sibling::*[1]");
}

/** Sets both fields of the open form. */
async function fillConfiguration(
  page: Page,
  max: string,
  order: "Highest value first" | "Lowest value first",
) {
  await page.getByRole("spinbutton", { name: MAX }).fill(max);
  await page.getByRole("combobox", { name: ORDER }).click();
  await page.getByRole("option", { name: order }).click();
}

test("saves and shows the discount configuration", async ({
  page,
  request,
}) => {
  // A new facility has no discount configuration.
  const facilityId = await createBillingSettingsFacility(request);

  await openConfiguration(page, facilityId);
  await expect(savedValue(page, MAX)).toHaveText("-");
  await expect(savedValue(page, ORDER)).toHaveText("-");

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const max = page.getByRole("spinbutton", { name: MAX });
  const order = page.getByRole("combobox", { name: ORDER });

  await test.step("An unset configuration opens as 0, highest value first", async () => {
    await expect(max).toHaveValue("0");
    await expect(order).toHaveText("Highest value first");
  });

  await fillConfiguration(page, "2", "Lowest value first");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expectToast(page, "Discount configuration saved successfully");

  await test.step("The page shows the saved configuration", async () => {
    await expect(max).toHaveCount(0);
    await expect(savedValue(page, MAX)).toHaveText("2");
    await expect(savedValue(page, ORDER)).toHaveText("Lowest value first");
    await page.reload();
    await expect(savedValue(page, MAX)).toHaveText("2");
    await expect(savedValue(page, ORDER)).toHaveText("Lowest value first");
  });

  await test.step("Edit opens with the saved values", async () => {
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(max).toHaveValue("2");
    await expect(order).toHaveText("Lowest value first");
  });

  expect((await getBillingSettings(facilityId)).discount_configuration).toEqual(
    { max_applicable: 2, applicability_order: "total_asc" },
  );
});

test("Cancel keeps the saved configuration", async ({ page, request }) => {
  const facilityId = await createBillingSettingsFacility(request);
  await setDiscountSettings(facilityId, {
    configuration: { max_applicable: 3, applicability_order: "total_desc" },
  });
  const saves: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/set_monetary_config/")) {
      saves.push(request.url());
    }
  });

  await test.step("Open the saved configuration", async () => {
    await openConfiguration(page, facilityId);
    await expect(savedValue(page, MAX)).toHaveText("3");
    await expect(savedValue(page, ORDER)).toHaveText("Highest value first");
  });

  await test.step("Edit new values, then Cancel", async () => {
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await fillConfiguration(page, "5", "Lowest value first");
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
  });

  await test.step("The saved values stay, also after a reload", async () => {
    await expect(page.getByRole("spinbutton", { name: MAX })).toHaveCount(0);
    await expect(savedValue(page, MAX)).toHaveText("3");
    await expect(savedValue(page, ORDER)).toHaveText("Highest value first");
    await page.reload();
    await expect(savedValue(page, MAX)).toHaveText("3");
    await expect(savedValue(page, ORDER)).toHaveText("Highest value first");
  });

  await test.step("Edit starts again from the saved values, and nothing was saved", async () => {
    // Edit starts again from the saved values, not the discarded ones.
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(page.getByRole("spinbutton", { name: MAX })).toHaveValue("3");
    await expect(page.getByRole("combobox", { name: ORDER })).toHaveText(
      "Highest value first",
    );
    expect(saves).toEqual([]);
    expect(
      (await getBillingSettings(facilityId)).discount_configuration,
    ).toEqual({ max_applicable: 3, applicability_order: "total_desc" });
  });
});

test("saving the configuration keeps the discount codes and components", async ({
  page,
  request,
}) => {
  const facilityId = await createBillingSettingsFacility(request);
  const code = discountCode();
  const component = discountComponent(10, code);
  await setDiscountSettings(facilityId, {
    codes: [code],
    components: [component],
  });

  await test.step("Save a new configuration", async () => {
    await openConfiguration(page, facilityId);
    await expect(savedValue(page, MAX)).toHaveText("2");
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await fillConfiguration(page, "1", "Lowest value first");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expectToast(page, "Discount configuration saved successfully");
    await expect(savedValue(page, MAX)).toHaveText("1");
  });

  await test.step("The codes and components are kept", async () => {
    const saved = await getBillingSettings(facilityId);
    expect(saved.discount_configuration).toEqual({
      max_applicable: 1,
      applicability_order: "total_asc",
    });
    expect(saved.discount_codes.map(({ code }) => code)).toEqual([code.code]);
    expect(
      saved.discount_monetary_components.map(({ title }) => title),
    ).toEqual([component.title]);
  });
});
