import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { getInvoice } from "tests/helper/billing";
import {
  addDefinitionChargeItems,
  chargeItemTitle,
  createBillingPatient,
  createDraftInvoice,
  openInvoice,
} from "tests/helper/invoices";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// Edit the details of a draft invoice (flows/billing/invoice/edit-invoice.mdx).
// That Edit Details is gone once the invoice is issued is checked in
// invoiceLifecycle.spec.ts.

test.describe("Edit the details of a draft invoice", () => {
  const facilityId = getFacilityId();

  async function seedDraft() {
    const patient = await createBillingPatient(facilityId, "Invoice Details");
    const [item] = await addDefinitionChargeItems(facilityId, patient, [
      { title: chargeItemTitle("Physiotherapy"), amount: "250" },
    ]);
    return createDraftInvoice(facilityId, patient.account.id, [item.id]);
  }

  test("edits the note and payment terms of a draft", async ({ page }) => {
    const invoice = await seedDraft();
    const paymentTerms = `Pay within ${faker.number.int({ min: 7, max: 30 })} days ${faker.string.alphanumeric(6)}`;
    const note = `Invoice note ${faker.string.alphanumeric(8)}`;
    const heading = await openInvoice(
      page,
      facilityId,
      invoice.id,
      invoice.number,
    );
    const dialog = page.getByRole("dialog", { name: "Edit Invoice Details" });
    const saveButton = dialog.getByRole("button", { name: "Save Changes" });

    await test.step("Save Changes is disabled until a value changes", async () => {
      await page.getByRole("button", { name: "Edit Details" }).click();
      await expect(dialog).toBeVisible();
      await expect(
        dialog.getByText(
          "Update the issue date, payment terms, and note for this draft invoice.",
        ),
      ).toBeVisible();
      await expect(saveButton).toBeDisabled();
      await dialog.getByRole("textbox", { name: "Note" }).fill(note);
      await expect(saveButton).toBeEnabled();
    });

    await test.step("Cancel discards the change", async () => {
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByText(note)).toHaveCount(0);
      await page.getByRole("button", { name: "Edit Details" }).click();
      await expect(dialog.getByRole("textbox", { name: "Note" })).toHaveValue(
        "",
      );
    });

    await test.step("Save the payment terms and the note", async () => {
      await dialog
        .getByRole("textbox", { name: "Payment Terms" })
        .fill(paymentTerms);
      await dialog.getByRole("textbox", { name: "Note" }).fill(note);
      await saveButton.click();
      await expectToast(page, "Invoice updated successfully");
      await expect(dialog).toBeHidden();
    });

    await test.step("The invoice shows them and stays a draft", async () => {
      for (const reload of [false, true]) {
        if (reload) await page.reload();
        await expect(heading.getByText("Draft", { exact: true })).toBeVisible();
        await expect(page.getByText(note, { exact: true })).toBeVisible();
        const termsCard = page
          .locator('[data-slot="card"]')
          .filter({ hasText: "Payment Terms" });
        await expect(termsCard.getByText(paymentTerms)).toBeVisible();
      }
      // Issue Date stays empty: Care sets it when the invoice is issued.
      await expect(
        page.getByText("Issue Date:").locator("xpath=following-sibling::p"),
      ).toHaveText("-");
    });

    await test.step("Edit Details opens with the saved values", async () => {
      await page.getByRole("button", { name: "Edit Details" }).click();
      await expect(
        dialog.getByRole("textbox", { name: "Payment Terms" }),
      ).toHaveValue(paymentTerms);
      await expect(dialog.getByRole("textbox", { name: "Note" })).toHaveValue(
        note,
      );
      await expect(saveButton).toBeDisabled();
    });

    const saved = await getInvoice(facilityId, invoice.id);
    expect(saved).toMatchObject({
      status: "draft",
      note,
      payment_terms: paymentTerms,
      issue_date: null,
    });
  });

  /**
   * Opens Edit Details on a new draft, sets the issue date to 20:00 today
   * with the browser clock fixed at 08:00 today, and selects Save Changes.
   */
  async function saveFutureIssueDate(page: Page) {
    const invoice = await seedDraft();
    const now = new Date();
    now.setHours(8, 0, 0, 0);
    await page.clock.setFixedTime(now);

    await openInvoice(page, facilityId, invoice.id, invoice.number);
    await page.getByRole("button", { name: "Edit Details" }).click();
    const dialog = page.getByRole("dialog", { name: "Edit Invoice Details" });
    await dialog.getByRole("button", { name: "Pick a date" }).click();
    await page.locator('[role="gridcell"][data-today] button').click();
    const time = dialog.locator("#invoice-issue-date");
    await expect(time).toHaveValue("08:00");
    await time.fill("20:00");
    await dialog.getByRole("button", { name: "Save Changes" }).click();
    return { invoice, dialog };
  }

  test("does not save a future issue date", async ({ page }) => {
    const { invoice, dialog } = await saveFutureIssueDate(page);

    // The form stays open with the Issue Date field marked as invalid.
    await expect(
      dialog.locator('[data-slot="form-label"]', { hasText: "Issue Date" }),
    ).toHaveAttribute("data-error", "true");
    await expect(dialog).toBeVisible();
    await expect(page.getByText("Invoice updated successfully")).toHaveCount(0);
    await page.reload();
    await expect(
      page.getByText("Issue Date:").locator("xpath=following-sibling::p"),
    ).toHaveText("-");
    expect((await getInvoice(facilityId, invoice.id)).issue_date).toBeNull();
  });

  test.fixme("explains that the issue date cannot be in the future", async ({
    page,
  }) => {
    // Expected (doc + en.json `issue_date_cannot_be_in_future`): "Issue date
    // cannot be in the future" under Issue Date. Actual: the field is flagged
    // but no message shows. The refine message is `i18nT(...)` evaluated when
    // the module loads, before i18n is initialised, so it is empty
    // (src/components/Billing/Invoice/EditInvoiceDetailsDialog.tsx:36-41; the
    // same pattern is in src/pages/Facility/billing/account/CreateInvoice.tsx:99-104).
    const { dialog } = await saveFutureIssueDate(page);

    await expect(
      dialog.getByText("Issue date cannot be in the future"),
    ).toBeVisible();
  });
});
