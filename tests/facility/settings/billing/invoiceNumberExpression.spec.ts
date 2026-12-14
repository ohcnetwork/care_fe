import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  createAccount,
  createChargeItem,
  createInvoice,
  getInvoice,
} from "tests/helper/billing";
import {
  createBillingSettingsFacility,
  getBillingSettings,
  setInvoiceNumberExpression,
} from "tests/helper/billingSettings";
import { gotoAccountTab } from "tests/helper/chargeItems";
import { invoiceListRow, openInvoice } from "tests/helper/invoices";
import { createTestPatient } from "tests/helper/patient";
import { expectToast } from "tests/helper/ui";

/**
 * The facility's invoice number expression, which numbers new invoices. Each
 * test uses a facility of its own, so other specs' invoices keep the fixture
 * facility's numbers.
 * Docs: flows/billing/billing-settings/set-invoice-number-expression.mdx.
 */

test.use({ storageState: "tests/.auth/user.json" });

const EXPRESSION_LABEL = "Invoice Number Expression";

async function openSettings(page: Page, facilityId: string) {
  await page.goto(`/facility/${facilityId}/settings/billing/settings`);
  await expect(
    page.locator("section").getByRole("heading", { name: EXPRESSION_LABEL }),
  ).toBeVisible();
}

/** The saved expression, as the page shows it when not editing. */
function savedExpression(page: Page) {
  return page
    .getByRole("button", { name: "Edit", exact: true })
    .locator("xpath=preceding-sibling::*[1]");
}

/** A draft invoice with one ₹100 item, on a new patient's account. */
async function seedInvoice(
  facilityId: string,
  accountId: string,
  patientId: string,
) {
  const item = await createChargeItem(facilityId, {
    patientId,
    accountId,
    title: `E2E Numbered item ${faker.string.alphanumeric(6)}`,
  });
  const { id } = await createInvoice(facilityId, {
    accountId,
    chargeItemIds: [item.id],
  });
  return getInvoice(facilityId, id);
}

test("saves a valid expression and numbers the next invoices with it", async ({
  page,
  request,
}) => {
  const facilityId = await createBillingSettingsFacility(request);
  const expression = "f'PW{current_year_yy}-{invoice_count + 1}'";
  const yy = new Date().getFullYear() % 100;

  await openSettings(page, facilityId);
  await expect(savedExpression(page)).toHaveText("-");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const input = page.getByRole("textbox", { name: EXPRESSION_LABEL });
  await expect(input).toBeFocused();
  await input.fill(expression);
  await page.getByRole("button", { name: "Save", exact: true }).click();

  await test.step("The page confirms and shows the expression", async () => {
    await expect(page.getByText("Saved successfully")).toBeVisible();
    await expect(input).toHaveCount(0);
    await expect(savedExpression(page)).toHaveText(expression);
    await page.reload();
    await expect(savedExpression(page)).toHaveText(expression);
  });

  expect((await getBillingSettings(facilityId)).invoice_number_expression).toBe(
    expression,
  );

  await test.step("New invoices are numbered with it", async () => {
    const patientId = await createTestPatient("Invoice number");
    const account = await createAccount(facilityId, patientId, {
      name: `E2E Numbered account ${faker.string.alphanumeric(8)}`,
    });
    const first = await seedInvoice(facilityId, account.id, patientId);
    const second = await seedInvoice(facilityId, account.id, patientId);
    expect(first.number).toBe(`PW${yy}-1`);
    expect(second.number).toBe(`PW${yy}-2`);

    await openInvoice(page, facilityId, first.id, `PW${yy}-1`);
    const panel = await gotoAccountTab(
      page,
      facilityId,
      account.id,
      "invoices",
    );
    await expect(panel.getByRole("row")).toHaveCount(3);
    await expect(invoiceListRow(page, `PW${yy}-1`)).toBeVisible();
    await expect(invoiceListRow(page, `PW${yy}-2`)).toBeVisible();
  });
});

test("rejects an invalid expression", async ({ page, request }) => {
  const facilityId = await createBillingSettingsFacility(request);
  const input = page.getByRole("textbox", { name: EXPRESSION_LABEL });

  await test.step("Save an expression that is not valid", async () => {
    await openSettings(page, facilityId);
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    // Not an f-string, and `invoice_number` is not one of the variables.
    await input.fill("INV-{invoice_number}");
    await page.getByRole("button", { name: "Save", exact: true }).click();
  });

  await test.step("Care refuses it and keeps the form open", async () => {
    await expectToast(page, /Invalid Expression/);
    await expect(page.getByText("Error", { exact: true })).toBeVisible();
    await expect(page.getByText("Saved successfully")).toHaveCount(0);
    // The form stays open with the entry.
    await expect(input).toHaveValue("INV-{invoice_number}");
  });

  await test.step("Nothing is saved", async () => {
    await page.reload();
    await expect(savedExpression(page)).toHaveText("-");
    expect(
      (await getBillingSettings(facilityId)).invoice_number_expression ?? null,
    ).toBeNull();
  });
});

test("Save is disabled for an empty expression and Cancel keeps the saved one", async ({
  page,
  request,
}) => {
  const facilityId = await createBillingSettingsFacility(request);
  const saved = "f'#E2E-{invoice_count + 100}-{current_year_yyyy}'";
  await setInvoiceNumberExpression(facilityId, saved);

  await openSettings(page, facilityId);
  await expect(savedExpression(page)).toHaveText(saved);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const input = page.getByRole("textbox", { name: EXPRESSION_LABEL });
  const save = page.getByRole("button", { name: "Save", exact: true });

  await test.step("The form opens with the saved expression", async () => {
    await expect(input).toHaveValue(saved);
    await expect(save).toBeEnabled();
  });

  await test.step("An empty or blank expression can't be saved", async () => {
    await input.fill("");
    await expect(save).toBeDisabled();
    await input.fill("   ");
    await expect(save).toBeDisabled();
  });

  await test.step("Cancel discards the edit", async () => {
    await input.fill("f'OTHER-{invoice_count}'");
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(input).toHaveCount(0);
    await expect(savedExpression(page)).toHaveText(saved);
    await page.reload();
    await expect(savedExpression(page)).toHaveText(saved);
  });

  expect((await getBillingSettings(facilityId)).invoice_number_expression).toBe(
    saved,
  );
});
