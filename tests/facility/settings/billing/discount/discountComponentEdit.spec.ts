import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  createBillingSettingsFacility,
  discountCode,
  discountComponent,
  getBillingSettings,
  INSTANCE_DISCOUNT_COMPONENTS,
  setDiscountSettings,
} from "tests/helper/billingSettings";
import { expectToast } from "tests/helper/ui";

/**
 * Editing, deleting and searching facility discount components. Each test
 * uses a facility of its own, with components seeded through the API.
 * Docs: flows/billing/billing-settings/edit-or-delete-discount-component.mdx.
 */

test.use({ storageState: "tests/.auth/user.json" });

async function openComponents(page: Page, facilityId: string) {
  await page.goto(
    `/facility/${facilityId}/settings/billing/discount_components`,
  );
  await expect(
    page.getByRole("button", { name: "Create Discount Component" }),
  ).toBeVisible();
}

function componentRow(page: Page, title: string): Locator {
  return page.getByRole("row").filter({ hasText: title });
}

// The pencil and trash buttons of a row have no accessible name; a facility
// row has these two buttons, in this order.
const editButton = (row: Locator) => row.getByRole("button").nth(0);
const deleteButton = (row: Locator) => row.getByRole("button").nth(1);

test("edits a facility discount component", async ({ page, request }) => {
  const facilityId = await createBillingSettingsFacility(request);
  const code = discountCode("Senior");
  const component = discountComponent(10, code, "Senior discount");
  await setDiscountSettings(facilityId, {
    codes: [code],
    components: [component],
  });

  await openComponents(page, facilityId);
  const row = componentRow(page, component.title);
  await expect(row).toContainText("10.00%");
  await editButton(row).click();

  const sheet = page.getByRole("dialog", { name: "Edit Discount Component" });
  const value = sheet.getByRole("spinbutton");
  const save = sheet.getByRole("button", { name: "Save" });

  await test.step("A percentage opens on Factor with its value", async () => {
    await expect(sheet.getByRole("textbox", { name: "Name" })).toHaveValue(
      component.title,
    );
    await expect(
      sheet.getByRole("combobox").filter({ hasText: /^(Factor|Amount)$/ }),
    ).toHaveText("Factor");
    await expect(value).toHaveValue("10.00");
    await expect(
      sheet.getByRole("combobox", { name: "Discount Code" }),
    ).toContainText(`${code.display} (${code.code})`);
    await expect(save).toBeDisabled();
  });

  await value.fill("15");
  await save.click();
  await expectToast(page, "Discount component updated!");
  await expect(sheet).toBeHidden();

  await expect(row).toContainText("15.00%");
  await page.reload();
  await expect(row).toContainText("15.00%");
  await expect(row).toContainText(code.code);

  const [saved] = (await getBillingSettings(facilityId))
    .discount_monetary_components;
  expect(saved.title).toBe(component.title);
  expect(Number(saved.factor)).toBe(15);
  expect(saved.code?.code).toBe(code.code);
});

test("deletes a facility discount component; instance rows have no actions", async ({
  page,
  request,
}) => {
  const facilityId = await createBillingSettingsFacility(request);
  const removed = discountComponent(5, undefined, "Removed discount");
  const kept = discountComponent(20, undefined, "Kept discount");
  await setDiscountSettings(facilityId, { components: [removed, kept] });

  await openComponents(page, facilityId);

  await test.step("Instance components are read-only", async () => {
    for (const instance of INSTANCE_DISCOUNT_COMPONENTS) {
      const row = componentRow(page, instance.title);
      await expect(row.getByText("Instance", { exact: true })).toBeVisible();
      await expect(row).toContainText("10.00%");
      await expect(row.getByRole("button")).toHaveCount(0);
    }
    await expect(
      componentRow(page, removed.title).getByRole("button"),
    ).toHaveCount(2);
  });

  const row = componentRow(page, removed.title);
  await deleteButton(row).click();
  const dialog = page.getByRole("alertdialog", { name: "Confirm Delete" });
  await expect(dialog).toContainText(
    "Are you sure you want to delete this discount component from this facility?",
  );
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await expectToast(page, "Discount component deleted!");

  await expect(row).toHaveCount(0);
  await expect(componentRow(page, kept.title)).toContainText("20.00%");
  await page.reload();
  await expect(row).toHaveCount(0);
  await expect(componentRow(page, kept.title)).toBeVisible();

  expect(
    (await getBillingSettings(facilityId)).discount_monetary_components.map(
      ({ title }) => title,
    ),
  ).toEqual([kept.title]);
});

test("searches by component name, code and code name", async ({
  page,
  request,
}) => {
  const facilityId = await createBillingSettingsFacility(request);
  const code = discountCode("Searchable");
  const coded = discountComponent(12, code, "Coded discount");
  const plain = discountComponent(8, undefined, "Plain discount");
  await setDiscountSettings(facilityId, {
    codes: [code],
    components: [coded, plain],
  });

  const search = page.getByPlaceholder("Search");
  const rows = page.getByRole("row");

  await test.step("The coded component is found by its name, code and code name", async () => {
    await openComponents(page, facilityId);
    for (const term of [coded.title, code.code, code.display]) {
      await search.fill(term);
      await expect(rows).toHaveCount(2);
      await expect(componentRow(page, coded.title)).toBeVisible();
    }
  });

  await test.step("The plain component is found by its name", async () => {
    await search.fill(plain.title);
    await expect(rows).toHaveCount(2);
    await expect(componentRow(page, plain.title)).toBeVisible();
  });

  await test.step("An unknown term shows the empty state", async () => {
    await search.fill("no-such-discount-xyz");
    await expect(
      page.getByText("No discount components match this search"),
    ).toBeVisible();
  });

  await test.step("Clearing the search lists both again", async () => {
    await search.fill("");
    await expect(componentRow(page, coded.title)).toBeVisible();
    await expect(componentRow(page, plain.title)).toBeVisible();
  });
});
