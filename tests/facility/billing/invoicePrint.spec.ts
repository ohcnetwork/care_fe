import { expect, type Page, test } from "@playwright/test";
import { issueInvoice, setInvoiceStatus } from "tests/helper/billing";
import {
  addDefinitionChargeItems,
  chargeItemTitle,
  createBillingPatient,
  createDraftInvoice,
  invoiceListRow,
  openInvoice,
} from "tests/helper/invoices";
import {
  printCalls,
  readPrintedText,
  stubWindowPrint,
} from "tests/helper/printPdf";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// Print invoices (flows/billing/invoice/print-invoice.mdx). The locked case is
// in invoiceLock.spec.ts.

const facilityId = getFacilityId();

async function seedInvoice(prefix: string) {
  const patient = await createBillingPatient(facilityId, prefix);
  const [item] = await addDefinitionChargeItems(facilityId, patient, [
    { title: chargeItemTitle("Consultation"), amount: "650" },
  ]);
  const invoice = await createDraftInvoice(facilityId, patient.account.id, [
    item.id,
  ]);
  return { patient, item, invoice };
}

/** Waits for the print preview of the invoice and returns the PDF's text. */
async function printedText(page: Page, number: string) {
  await expect(
    page.getByRole("heading", { name: `Invoice ${number}` }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /^Print/ })).toBeEnabled({
    timeout: 30_000,
  });
  return readPrintedText(page);
}

const DRAFT_WATERMARK = /D\s?R\s?A\s?F\s?T/;
const CANCELLED_WATERMARK = /C\s?A\s?N\s?C\s?E\s?L\s?L\s?E\s?D/;

test.describe("Print invoices", () => {
  test("opens the invoice print preview from the invoice page and the list", async ({
    page,
  }) => {
    const { patient, item, invoice } = await seedInvoice("Invoice Print");
    await issueInvoice(facilityId, invoice.id);
    await stubWindowPrint(page);
    const printPath = `/facility/${facilityId}/billing/invoice/${invoice.id}/print`;

    await test.step("Press p on the invoice page", async () => {
      await openInvoice(page, facilityId, invoice.id, invoice.number);
      await expect(page.getByRole("link", { name: /^Print/ })).toHaveAttribute(
        "href",
        printPath,
      );
      await page.keyboard.press("p");
      await expect(page).toHaveURL(printPath);
    });

    await test.step("The preview has the invoice, without a status watermark", async () => {
      const text = await printedText(page, invoice.number);
      expect(text).toContain(invoice.number);
      expect(text).toContain(patient.patientName);
      expect(text).toContain(item.title);
      expect(text).toMatch(/Total ₹650\.00/);
      // Issued invoices carry no watermark.
      expect(text).not.toMatch(DRAFT_WATERMARK);
      expect(text).not.toMatch(CANCELLED_WATERMARK);
    });

    await test.step("Print hands the PDF to the browser", async () => {
      await page.getByRole("button", { name: /^Print/ }).click();
      await expect.poll(async () => (await printCalls(page)).length).toBe(1);
    });

    await test.step("Print in the invoice list opens the same preview", async () => {
      await page.goto(
        `/facility/${facilityId}/billing/invoices?${new URLSearchParams({ search: invoice.number })}`,
      );
      await invoiceListRow(page, invoice.number)
        .getByRole("link", { name: "Print", exact: true })
        .click();
      await expect(page).toHaveURL(printPath);
      expect(await printedText(page, invoice.number)).toContain(item.title);
    });
  });

  test("watermarks the printout of a draft and of a cancelled invoice", async ({
    page,
  }) => {
    const { item, invoice } = await seedInvoice("Invoice Watermark");
    const printPath = `/facility/${facilityId}/billing/invoice/${invoice.id}/print`;

    await page.goto(printPath);
    const draftText = await printedText(page, invoice.number);
    expect(draftText).toContain(item.title);
    expect(draftText).toMatch(DRAFT_WATERMARK);

    await setInvoiceStatus(facilityId, invoice.id, "cancelled");
    await page.reload();
    const cancelledText = await printedText(page, invoice.number);
    expect(cancelledText).toMatch(CANCELLED_WATERMARK);
    expect(cancelledText).not.toMatch(DRAFT_WATERMARK);
  });
});
