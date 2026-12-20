import { expect, type Page, test } from "@playwright/test";
import {
  createPayment,
  getAccount,
  getInvoice,
  issueInvoice,
  listChargeItems,
} from "tests/helper/billing";
import {
  addDefinitionChargeItems,
  chargeItemTitle,
  createBillingPatient,
  createDraftInvoice,
  invoiceLines,
  invoiceSummary,
  openAccountChargeItem,
  openInvoice,
} from "tests/helper/invoices";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// Issue an invoice (flows/billing/invoice/issue-invoice.mdx) and mark it as
// balanced (flows/billing/invoice/mark-invoice-balanced.mdx).

const facilityId = getFacilityId();

function issueDate(page: Page) {
  return page.getByText("Issue Date:").locator("xpath=following-sibling::p");
}

test.describe("Issue an invoice", () => {
  test("issues a draft invoice and offers payment", async ({ page }) => {
    const patient = await createBillingPatient(facilityId, "Invoice Issue");
    const [item] = await addDefinitionChargeItems(facilityId, patient, [
      { title: chargeItemTitle("Admission"), amount: "1000" },
    ]);
    const invoice = await createDraftInvoice(facilityId, patient.account.id, [
      item.id,
    ]);
    const heading = await openInvoice(
      page,
      facilityId,
      invoice.id,
      invoice.number,
    );
    const sheet = page.getByRole("dialog", { name: "Collect Payment" });

    await test.step("A draft has no issue date and can still be edited", async () => {
      await expect(issueDate(page)).toHaveText("-");
      for (const name of [/^Edit Details/, /^Edit Items/, /^Add Charge Item/]) {
        await expect(page.getByRole("button", { name })).toBeVisible();
      }
    });

    await test.step("Issue Invoice issues it at once and opens Collect Payment", async () => {
      await page.getByRole("button", { name: /^Issue Invoice/ }).click();
      await expect(sheet).toBeVisible();
      await expect(page).toHaveURL(
        `/facility/${facilityId}/billing/invoices/${invoice.id}/pay`,
      );
      await expectToast(page, "Invoice updated successfully");
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
      await expect(page).toHaveURL(
        `/facility/${facilityId}/billing/invoices/${invoice.id}`,
      );
    });

    await test.step("The invoice is Issued, dated and no longer editable", async () => {
      for (const reload of [false, true]) {
        if (reload) await page.reload();
        await expect(
          heading.getByText("Issued", { exact: true }),
        ).toBeVisible();
        await expect(invoiceSummary(page)).toContainText("Issued");
        await expect(
          page.getByRole("button", { name: /^Record Payment/ }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: /^Mark as balanced/ }),
        ).toBeVisible();
        for (const name of [
          /^Issue Invoice/,
          /^Edit Details/,
          /^Edit Items/,
          /^Add Charge Item/,
        ]) {
          await expect(page.getByRole("button", { name })).toHaveCount(0);
        }
        const line = invoiceLines(page)
          .getByRole("row")
          .filter({ hasText: item.title });
        await expect(line.getByRole("button")).toHaveCount(0);
        await expect(
          invoiceLines(page).getByRole("columnheader", { name: "Actions" }),
        ).toHaveCount(0);
        await expect(issueDate(page)).toHaveText(
          /^\d{2} \w{3}, \d{4} \d{1,2}:\d{2} [AP]M$/,
        );
      }
    });

    const issued = await getInvoice(facilityId, invoice.id);
    expect(issued.status).toBe("issued");
    expect(issued.issue_date).toBeTruthy();
    const [billed] = await listChargeItems(facilityId, patient.account.id);
    expect(billed).toMatchObject({ id: item.id, status: "billed" });
  });

  test("refuses to issue an empty invoice", async ({ page }) => {
    const patient = await createBillingPatient(facilityId, "Invoice Empty");
    const [item] = await addDefinitionChargeItems(facilityId, patient, [
      { title: chargeItemTitle("Cancelled test"), amount: "200" },
    ]);
    const invoice = await createDraftInvoice(facilityId, patient.account.id, [
      item.id,
    ]);
    const heading = await openInvoice(
      page,
      facilityId,
      invoice.id,
      invoice.number,
    );

    await test.step("Remove the only line", async () => {
      await invoiceLines(page)
        .getByRole("row")
        .filter({ hasText: item.title })
        .getByRole("button", { name: "Remove" })
        .click();
      await page
        .getByRole("alertdialog", { name: "Remove Charge Item" })
        .getByRole("button", { name: /^Remove/ })
        .click();
      await expectToast(page, "Charge item removed successfully");
      await expect(
        invoiceLines(page).getByText("No charge items found"),
      ).toBeVisible();
    });

    await test.step("Issue Invoice is refused", async () => {
      await page.getByRole("button", { name: /^Issue Invoice/ }).click();
      await expectToast(page, "Invoice must have at least one charge item");
      await expectToast(page, "Failed to update invoice");
      await expect(
        page.getByRole("dialog", { name: "Collect Payment" }),
      ).toHaveCount(0);
      await page.reload();
      await expect(heading.getByText("Draft", { exact: true })).toBeVisible();
      await expect(
        page.getByRole("button", { name: /^Issue Invoice/ }),
      ).toBeVisible();
    });

    expect((await getInvoice(facilityId, invoice.id)).status).toBe("draft");
  });
});

test.describe("Mark an invoice as balanced", () => {
  test("marks a partly paid invoice as balanced and moves the remainder to the account", async ({
    page,
  }) => {
    const patient = await createBillingPatient(facilityId, "Invoice Balance");
    const [item] = await addDefinitionChargeItems(facilityId, patient, [
      { title: chargeItemTitle("Surgery"), amount: "120" },
    ]);
    const invoice = await createDraftInvoice(facilityId, patient.account.id, [
      item.id,
    ]);
    await issueInvoice(facilityId, invoice.id);
    await createPayment(facilityId, {
      accountId: patient.account.id,
      amount: "50",
      reconciliationType: "payment",
      targetInvoiceId: invoice.id,
    });
    const heading = await openInvoice(
      page,
      facilityId,
      invoice.id,
      invoice.number,
    );
    const confirm = page.getByRole("alertdialog", { name: "Confirm" });

    await test.step("Press b: the amounts and the outstanding balance warning", async () => {
      await page.keyboard.press("b");
      await expect(confirm).toBeVisible();
      await expect(
        confirm.getByText(
          "Are you sure you want to mark this invoice as balanced?",
        ),
      ).toBeVisible();
      await expect(confirm).toContainText(/Invoice Total\s*₹120\.00/);
      await expect(confirm).toContainText(/Total Payments Received\s*₹50\.00/);
      await expect(confirm).toContainText(/Outstanding Balance\s*₹70\.00/);
      await expect(
        confirm.getByText(
          "This invoice has an outstanding balance. The unpaid amount will be moved to the account balance.",
        ),
      ).toBeVisible();
    });

    await test.step("Cancel leaves it Issued", async () => {
      await confirm.getByRole("button", { name: /^Cancel/ }).click();
      await expect(confirm).toBeHidden();
      await expect(heading.getByText("Issued", { exact: true })).toBeVisible();
    });

    await test.step("Confirm marks it Balanced", async () => {
      await page.getByRole("button", { name: /^Mark as balanced/ }).click();
      await confirm.getByRole("button", { name: /^Confirm/ }).click();
      await expectToast(page, "Invoice updated successfully");
    });

    await test.step("The unpaid amount shows as moved to the account", async () => {
      for (const reload of [false, true]) {
        if (reload) await page.reload();
        await expect(
          heading.getByText("Balanced", { exact: true }),
        ).toBeVisible();
        await expect(
          page.getByText("was unpaid and has been added to the account due."),
        ).toHaveText(
          /^₹70\.00 was unpaid and has been added to the account due\.$/,
        );
        await expect(invoiceSummary(page)).toContainText(
          /Balance Due\s*₹70\.00/,
        );
        for (const name of [/^Mark as balanced/, /^Record Payment/]) {
          await expect(page.getByRole("button", { name })).toHaveCount(0);
        }
      }
    });

    await test.step("Its charge item is Paid and the account still owes the rest", async () => {
      const row = await openAccountChargeItem(
        page,
        facilityId,
        patient.account.id,
        item.title,
      );
      await expect(row).toContainText("Paid");
      await expect(
        row.getByRole("link", { name: invoice.number }),
      ).toBeVisible();
      const [paid] = await listChargeItems(facilityId, patient.account.id);
      expect(paid).toMatchObject({ id: item.id, status: "paid" });
      const account = await getAccount(facilityId, patient.account.id);
      expect(Number(account.total_balance)).toBe(70);
    });
  });
});
