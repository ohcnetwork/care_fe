import { expect, test, type Page } from "@playwright/test";
import { createPayment, getAccount } from "tests/helper/billing";
import { inr, seedPatientAccount } from "tests/helper/chargeItems";
import {
  expectPaymentRowCells,
  gotoPaymentPage,
  paymentRadio,
  selectPaymentLocation,
} from "tests/helper/payments";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

/** The value under a summary heading of the account page, e.g. "Total Paid". */
function accountTotal(page: Page, label: string) {
  return page.getByText(label, { exact: true }).locator("..");
}

test.describe("Record a credit note", () => {
  test("records a credit note on an account and lowers Total Paid", async ({
    page,
  }) => {
    const { account } = await seedPatientAccount(facilityId, "Credit Note");
    await createPayment(facilityId, { accountId: account.id, amount: "1000" });
    await gotoPaymentPage(
      page,
      `/facility/${facilityId}/billing/account/${account.id}/payments`,
    );
    const panel = page.getByRole("tabpanel", { name: "Payments" });
    await expect(accountTotal(page, "Total Paid")).toContainText(inr(1000));

    // The account's more-options (⋮) button has no accessible name.
    await page
      .locator(
        "[data-slot='dropdown-menu-trigger']:has(svg.lucide-ellipsis-vertical)",
      )
      .click();
    await page.getByRole("menuitem", { name: "Record Credit Note" }).click();
    const sheet = page.getByRole("dialog", { name: "Record Credit Note" });

    await test.step("The form asks only for refund details", async () => {
      await expect(sheet.getByText("Recording refund")).toBeVisible();
      await expect(sheet.getByText("Balance Due")).toBeVisible();
      await expect(sheet.getByText("Issuer Type")).toHaveCount(0);
      await expect(sheet.getByLabel("Amount Received")).toHaveCount(0);
      await expect(sheet.getByLabel("Refund Amount")).toHaveValue("");
      await expect(
        paymentRadio(sheet, "payment-type", "payment"),
      ).not.toBeChecked();
      await expect(
        paymentRadio(sheet, "payment-type", "advance"),
      ).not.toBeChecked();
      await expect(
        sheet.getByRole("button", { name: "Record Credit Note" }),
      ).toBeDisabled();
    });

    await test.step("Record a ₹300 cash refund", async () => {
      await paymentRadio(sheet, "payment-method", "cash").click();
      await paymentRadio(sheet, "payment-type", "advance").click();
      await selectPaymentLocation(page, sheet);
      await sheet.getByLabel("Refund Amount").fill("300");
      await sheet.getByRole("button", { name: "Record Credit Note" }).click();
      await expect(
        sheet.getByText("Credit Note Recorded Successfully!"),
      ).toBeVisible();
      await expect(
        sheet.getByText("The refund has been recorded to the account."),
      ).toBeVisible();
      await expect(
        sheet.getByText("Amount Refunded").locator(".."),
      ).toContainText(inr(300));
      // The sheet's header X is also named "Close"; the footer button comes last.
      await sheet
        .getByRole("button", { name: "Close", exact: true })
        .last()
        .click();
      await expect(sheet).toBeHidden();
    });

    await test.step("Total Paid drops and the Payments tab shows a negative amount", async () => {
      await expect(accountTotal(page, "Total Paid")).toContainText(inr(700));
      const table = panel.getByRole("table");
      const creditRow = panel.getByRole("row").filter({ hasText: inr(-300) });
      await expectPaymentRowCells(table, creditRow, {
        Type: "Advance",
        Method: "Cash",
        Amount: inr(-300),
        Status: "Active",
      });
      await expect(
        panel.getByRole("row").filter({ hasText: inr(1000) }),
      ).toHaveCount(1);
    });

    expect(Number((await getAccount(facilityId, account.id)).total_paid)).toBe(
      700,
    );
  });
});
