import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import {
  accountBillingActions,
  accountTotalAmount,
  closeAccountDialog,
  openAccountPage,
} from "tests/helper/accounts";
import { createPayment, getAccount, getInvoice } from "tests/helper/billing";
import { inr, seedPatientAccount } from "tests/helper/chargeItems";
import { invoiceHeading, invoiceSummary } from "tests/helper/invoices";
import {
  gotoPaymentPage,
  recordInvoicePayment,
  seedIssuedInvoice,
} from "tests/helper/payments";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/staff.json" });

const facilityId = getFacilityId();

test("an advance covers what a partly paid invoice leaves when it is marked as balanced", async ({
  page,
}) => {
  const { patientId, account } = await seedPatientAccount(
    facilityId,
    "Advance Balance",
  );
  await createPayment(facilityId, { accountId: account.id, amount: "1000" });
  const invoice = await seedIssuedInvoice(facilityId, {
    patientId,
    accountId: account.id,
    title: `E2E Procedure ${faker.string.alphanumeric(8)}`,
    amount: "1500",
  });
  const heading = invoiceHeading(page, invoice.number);
  const confirm = page.getByRole("alertdialog", { name: "Confirm" });

  await test.step("Record ₹500 on the ₹1,500 invoice", async () => {
    await gotoPaymentPage(
      page,
      `/facility/${facilityId}/billing/invoices/${invoice.id}`,
      () => expect(heading).toBeVisible(),
    );
    const sheet = await recordInvoicePayment(page, { amount: "500" });
    await sheet
      .getByRole("button", { name: "Close", exact: true })
      .last()
      .click();
    await expect(sheet).toBeHidden();
  });

  await test.step("The invoice stays Issued with ₹1,000.00 due", async () => {
    await expect(heading.getByText("Issued", { exact: true })).toBeVisible();
    await expect(invoiceSummary(page)).toContainText(
      /Balance Due\s*₹1,000\.00/,
    );
    expect(
      Number((await getInvoice(facilityId, invoice.id)).total_payments),
    ).toBe(500);
  });

  await test.step("The account owes nothing: the advance covers the rest", async () => {
    await openAccountPage(page, facilityId, account);
    await expect(accountTotalAmount(page, "Amount Due")).toHaveText(inr(0));
    expect(
      Number((await getAccount(facilityId, account.id)).total_balance),
    ).toBe(0);
  });

  await test.step("Mark as balanced moves the unpaid ₹1,000.00 to the account", async () => {
    await page.goto(`/facility/${facilityId}/billing/invoices/${invoice.id}`);
    await page.getByRole("button", { name: /^Mark as balanced/ }).click();
    await expect(confirm).toContainText(/Outstanding Balance\s*₹1,000\.00/);
    await confirm.getByRole("button", { name: /^Confirm/ }).click();
    await expectToast(page, "Invoice updated successfully");
    await expect(heading.getByText("Balanced", { exact: true })).toBeVisible();
    await expect(
      page.getByText("was unpaid and has been added to the account due."),
    ).toHaveText("₹1,000.00 was unpaid and has been added to the account due.");
    expect((await getInvoice(facilityId, invoice.id)).status).toBe("balanced");
  });

  await test.step("Settle & Close defaults to Closed Completed", async () => {
    await openAccountPage(page, facilityId, account);
    await expect(accountTotalAmount(page, "Amount Due")).toHaveText(inr(0));
    await accountBillingActions(page).settleClose.click();
    await expect(closeAccountDialog(page).getByRole("combobox")).toHaveText(
      "Closed Completed",
    );
  });
});
