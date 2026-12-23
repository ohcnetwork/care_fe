import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { subDays } from "date-fns";
import { cancelPayment } from "tests/helper/billing";
import { inr, seedPatientAccount } from "tests/helper/chargeItems";
import {
  applyOptionFilter,
  clearSelectedMultiFilter,
} from "tests/helper/multiFilter";
import {
  createPaymentRecord,
  expectPaymentRowCells,
  seedIssuedInvoice,
} from "tests/helper/payments";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

/** Opens Billing > Payments scoped to one account. */
async function openPayments(page: Page, accountId: string) {
  await page.goto(
    `/facility/${facilityId}/billing/payments?accountId=${accountId}`,
  );
  await expect(
    page.getByRole("heading", { name: "Payment Reconciliations" }),
  ).toBeVisible();
}

/** The payment rows of the list (each has a View link). */
function paymentRows(page: Page) {
  return page
    .getByRole("row")
    .filter({ has: page.getByRole("link", { name: "View" }) });
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Expects the rows, in order, to show these amounts. */
async function expectAmountsInOrder(page: Page, amounts: number[]) {
  await expect(paymentRows(page)).toHaveText(
    amounts.map((amount) => new RegExp(escapeRegExp(inr(amount)))),
  );
}

test.describe("Find payments", () => {
  test("filters payments by method, type and status", async ({ page }) => {
    const { account } = await seedPatientAccount(facilityId, "Payment List");
    await createPaymentRecord(facilityId, {
      accountId: account.id,
      amount: "111",
    });
    await createPaymentRecord(facilityId, {
      accountId: account.id,
      amount: "222",
      method: "ccca",
    });
    await createPaymentRecord(facilityId, {
      accountId: account.id,
      amount: "333",
      reconciliationType: "adjustment",
    });
    const cancelled = await createPaymentRecord(facilityId, {
      accountId: account.id,
      amount: "444",
    });
    await cancelPayment(facilityId, cancelled.id);

    await openPayments(page, account.id);
    await expect(paymentRows(page)).toHaveCount(4);
    const table = page.getByRole("table");

    await test.step("Payment Method", async () => {
      await applyOptionFilter(page, /payment method/i, /^cash$/i);
      await expect(paymentRows(page)).toHaveCount(3);
      await expect(paymentRows(page).filter({ hasText: inr(222) })).toHaveCount(
        0,
      );
      await clearSelectedMultiFilter(page, /payment method/i);
      await expect(paymentRows(page)).toHaveCount(4);
    });

    await test.step("Payment Type: adjustments are the transfers", async () => {
      await applyOptionFilter(page, /payment type/i, /^adjustment$/i);
      await expect(paymentRows(page)).toHaveCount(1);
      await expectPaymentRowCells(table, paymentRows(page), {
        Type: "Incoming Transfer",
        Amount: inr(333),
      });
      await clearSelectedMultiFilter(page, /payment type/i);
    });

    await test.step("Payment Status", async () => {
      await applyOptionFilter(page, /payment status/i, /^cancelled$/i);
      await expect(paymentRows(page)).toHaveCount(1);
      await expectPaymentRowCells(table, paymentRows(page), {
        Amount: inr(444),
        Status: "Cancelled",
      });
    });
  });

  test("sorts by payment date and by entry date", async ({ page }) => {
    const { account } = await seedPatientAccount(facilityId, "Payment List");
    // Entered in this order, but paid 3, 1 and 2 days ago.
    for (const [amount, daysAgo] of [
      [101, 3],
      [102, 1],
      [103, 2],
    ]) {
      await createPaymentRecord(facilityId, {
        accountId: account.id,
        amount: String(amount),
        paymentDatetime: subDays(new Date(), daysAgo),
      });
    }
    await openPayments(page, account.id);
    const sort = page.getByRole("combobox").filter({ hasText: /First$/ });

    await test.step("The list starts with the newest payment", async () => {
      await expect(sort).toHaveText("Newest Payment First");
      await expectAmountsInOrder(page, [102, 103, 101]);
    });

    for (const [option, order] of [
      ["Oldest Payment First", [101, 103, 102]],
      ["Newest Entry First", [103, 102, 101]],
      ["Oldest Entry First", [101, 102, 103]],
    ] as const) {
      await test.step(`Sort by ${option}`, async () => {
        await sort.click();
        await page.getByRole("option", { name: option }).click();
        await expect(sort).toHaveText(option);
        await expectAmountsInOrder(page, [...order]);
      });
    }
  });

  test("shows credit notes as negative amounts and opens a payment with View", async ({
    page,
  }) => {
    const { patientId, account } = await seedPatientAccount(
      facilityId,
      "Payment List",
    );
    const invoice = await seedIssuedInvoice(facilityId, {
      patientId,
      accountId: account.id,
      title: `E2E Listed item ${faker.string.alphanumeric(8)}`,
      amount: "260",
    });
    await createPaymentRecord(facilityId, {
      accountId: account.id,
      amount: "260",
      reconciliationType: "payment",
      targetInvoiceId: invoice.id,
    });
    await createPaymentRecord(facilityId, {
      accountId: account.id,
      amount: "50",
      isCreditNote: true,
    });

    await openPayments(page, account.id);
    const table = page.getByRole("table");
    const invoicePayment = paymentRows(page).filter({ hasText: inr(260) });
    const creditNote = paymentRows(page).filter({ hasText: inr(-50) });

    await test.step("The list shows the invoice payment and the negative credit note", async () => {
      await expectPaymentRowCells(table, invoicePayment, {
        Account: account.name,
        Invoice: invoice.number,
        Type: "Payment",
        "Issuer Type": "Patient",
        Method: "Cash",
        Status: "Active",
      });
      await expectPaymentRowCells(table, creditNote, {
        Account: account.name,
        Invoice: "—",
        Amount: inr(-50),
      });
    });

    await test.step("View opens the credit note as a refund", async () => {
      await creditNote.getByRole("link", { name: "View" }).click();
      await expect(
        page.getByRole("heading", { name: "Refund", exact: true }),
      ).toBeVisible();
    });
  });

  test("shows No payments for an account without payments", async ({
    page,
  }) => {
    const { account } = await seedPatientAccount(facilityId, "Payment List");

    await test.step("The Payments tab says there are none", async () => {
      await openPayments(page, account.id);
      await expect(
        page.getByText("No payments", { exact: true }),
      ).toBeVisible();
      await expect(page.getByText("No payments found")).toBeVisible();
      await expect(paymentRows(page)).toHaveCount(0);
    });
  });
});
