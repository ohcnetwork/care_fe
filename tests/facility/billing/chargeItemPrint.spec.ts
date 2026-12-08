import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  createChargeItem,
  createInvoice,
  createPayment,
  lockInvoice,
  unlockInvoice,
} from "tests/helper/billing";
import { gotoAccountTab, seedPatientAccount } from "tests/helper/chargeItems";
import {
  printCalls,
  readPrintedText,
  stubWindowPrint,
} from "tests/helper/printPdf";
import { getFacilityId } from "tests/support/facilityId";

const facilityId = getFacilityId();

const NO_ACCESS = "You do not have access to print the charge items";
const SUMMARY_WARNING =
  "There are unbilled items in this account, turn off summary mode to review them.";

/** An account whose only charge item sits on a locked draft invoice. */
async function seedLockedInvoiceItem() {
  const title = `E2E Locked print ${faker.string.alphanumeric(8)}`;
  const { patientId, account } = await seedPatientAccount(
    facilityId,
    "Charge Print",
  );
  const item = await createChargeItem(facilityId, {
    patientId,
    accountId: account.id,
    title,
  });
  const invoice = await createInvoice(facilityId, {
    accountId: account.id,
    chargeItemIds: [item.id],
  });
  await lockInvoice(facilityId, invoice.id);
  return { title, account, invoiceId: invoice.id };
}

function printUrl(accountId: string) {
  return `/facility/${facilityId}/billing/account/${accountId}/charge_items/print`;
}

async function expectPreviewReady(page: Page) {
  await expect(
    page.getByRole("heading", { name: "Charge Items", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /^Print/ })).toBeEnabled();
}

test.describe("Print charge items", () => {
  test.use({ storageState: "tests/.auth/user.json" });

  test("opens the print preview with its options and prints the account's items", async ({
    page,
  }) => {
    const suffix = faker.string.alphanumeric(8);
    const billable = `E2E Printed item ${suffix}`;
    const voided = `E2E Voided item ${suffix}`;
    const { patientId, account } = await seedPatientAccount(
      facilityId,
      "Charge Print",
    );
    await createChargeItem(facilityId, {
      patientId,
      accountId: account.id,
      title: billable,
      amount: "120",
    });
    await createChargeItem(facilityId, {
      patientId,
      accountId: account.id,
      title: voided,
      status: "not_billable",
    });
    await createPayment(facilityId, { accountId: account.id, amount: "50" });
    await stubWindowPrint(page, { canShare: false });

    await test.step("Print Charge Items opens the preview", async () => {
      const panel = await gotoAccountTab(
        page,
        facilityId,
        account.id,
        "charge_items",
      );
      await panel.getByRole("link", { name: /Print Charge Items/ }).click();
      await expect(page).toHaveURL(new RegExp(`${printUrl(account.id)}$`));
      await expectPreviewReady(page);
    });

    await test.step("The preview offers the print options", async () => {
      for (const option of [
        "Summary",
        "Hide Header",
        "Hide Category Grouping",
        "Group by Parent Category",
        "Hide Payment Type Grouping",
        "Sort by Title",
        "Show Created By",
        "Show Status",
        "Include Cancelled",
      ]) {
        await expect(
          page.getByRole("switch", { name: option, exact: true }),
        ).not.toBeChecked();
      }
      await expect(
        page.getByRole("switch", { name: "Preserve Header Space" }),
      ).toHaveCount(0);
      await page.getByRole("switch", { name: "Hide Header" }).click();
      await expect(
        page.getByRole("switch", { name: "Preserve Header Space" }),
      ).toBeChecked();
      await page.getByRole("switch", { name: "Hide Header" }).click();
      await expect(page.getByText("Filter by category:")).toBeVisible();
    });

    await test.step("Cancelled items print only with Include Cancelled", async () => {
      // Hide Header regenerates the PDF, and the preview has no iframe
      // until the new one is ready.
      let text = "";
      await expect
        .poll(async () => (text = await readPrintedText(page).catch(() => "")))
        .toContain(billable);
      expect(text).not.toContain(voided);

      await page.getByRole("switch", { name: "Include Cancelled" }).click();
      await expect
        .poll(() => readPrintedText(page).catch(() => ""))
        .toContain(voided);
    });

    await test.step("Summary prints only the unbilled items warning", async () => {
      await page.getByRole("switch", { name: "Summary" }).click();
      // Summary hides the item-level options.
      await expect(
        page.getByRole("switch", { name: "Include Cancelled" }),
      ).toHaveCount(0);
      await expect
        .poll(() => readPrintedText(page).catch(() => ""))
        .toContain(SUMMARY_WARNING);
      expect(await readPrintedText(page)).not.toContain(billable);
    });

    await test.step("Print prints, and Back returns to the account", async () => {
      await page.getByRole("button", { name: /^Print/ }).click();
      await expect.poll(() => printCalls(page)).toHaveLength(1);
      await page.getByRole("button", { name: /^Back/ }).click();
      await expect(page).toHaveURL(
        new RegExp(`/billing/account/${account.id}/charge_items`),
      );
      await expect(
        page.getByRole("tabpanel", { name: "Charge Items" }),
      ).toBeVisible();
    });
  });

  test.fixme(
    "a facility admin can print while an item is on a locked invoice",
    // Expected the preview (Facility Admin holds can_manage_locked_invoice);
    // actual "You do not have access to print the charge items": the app checks
    // the slug "can_manage_locked_invoice_in_facility", which the facility's
    // permissions never contain (src/common/Permissions.tsx:146-147).
    async ({ browser }) => {
      const { title, account, invoiceId } = await seedLockedInvoiceItem();
      const context = await browser.newContext({
        storageState: "tests/.auth/facilityAdmin.json",
      });
      try {
        const page = await context.newPage();
        await page.goto(printUrl(account.id));
        await expectPreviewReady(page);
        await expect(page.getByText(NO_ACCESS)).toHaveCount(0);
        expect(await readPrintedText(page)).toContain(title);
      } finally {
        await context.close();
        await unlockInvoice(facilityId, invoiceId);
      }
    },
  );
});

test.describe("Print charge items without Can Manage Locked Invoice", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("a nurse can't print while an item is on a locked invoice", async ({
    page,
  }) => {
    const { account, invoiceId } = await seedLockedInvoiceItem();
    try {
      await page.goto(printUrl(account.id));
      await expect(page.getByText(NO_ACCESS)).toBeVisible();
      await expect(page.getByRole("button", { name: /^Print/ })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Go Back" })).toBeVisible();
    } finally {
      await unlockInvoice(facilityId, invoiceId);
    }

    await page.reload();
    await expectPreviewReady(page);
    await expect(page.getByText(NO_ACCESS)).toHaveCount(0);
  });
});
