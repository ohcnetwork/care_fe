import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { getAccount, type SeededAccount } from "tests/helper/billing";
import { inr, seedPatientAccount } from "tests/helper/chargeItems";
import { createLocationHierarchy } from "tests/helper/locations";
import {
  expectPaymentRowCells,
  gotoPaymentPage,
  PAYMENT_LOCATION,
  paymentRadio,
  selectPaymentLocation,
} from "tests/helper/payments";
import { locationTrigger } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

function collectPaymentSheet(page: Page) {
  return page.getByRole("dialog", { name: "Collect Payment" });
}

async function openAdvanceSheet(page: Page) {
  await page.getByRole("button", { name: /Advance\/Receipt/ }).click();
  const sheet = collectPaymentSheet(page);
  await expect(sheet).toBeVisible();
  return sheet;
}

/** Closes the success view with the footer's Close button. */
async function closeSuccessView(page: Page) {
  const sheet = collectPaymentSheet(page);
  // The sheet's header X is also named "Close"; the footer button comes last.
  await sheet
    .getByRole("button", { name: "Close", exact: true })
    .last()
    .click();
  await expect(sheet).toBeHidden();
}

test.describe("Payment Reconciliation", () => {
  let account: SeededAccount;

  test.beforeEach(async ({ page }) => {
    ({ account } = await seedPatientAccount(facilityId, "Advance Payment"));
    await gotoPaymentPage(
      page,
      `/facility/${facilityId}/billing/account/${account.id}`,
      () =>
        expect(
          page.getByRole("button", { name: /Advance\/Receipt/ }),
        ).toBeVisible(),
    );
  });

  test("an advance payment shows on the Payments tab and raises Total Paid", async ({
    page,
  }) => {
    const reference = faker.string.alphanumeric(10).toUpperCase();
    const note = faker.lorem.sentence();
    const sheet = await openAdvanceSheet(page);

    await test.step("Fill the advance payment", async () => {
      await expect(sheet.getByText("Recording a payment")).toBeVisible();
      await expect(
        paymentRadio(sheet, "payment-type", "advance"),
      ).toBeChecked();
      await paymentRadio(sheet, "payment-method", "ccca").click();
      await expect(sheet.getByLabel("Amount Received")).toHaveCount(0);
      await selectPaymentLocation(page, sheet);
      await sheet.getByLabel("Amount Paid").fill("1234");
      await sheet.getByLabel(/^Reference Number/).fill(reference);
      await sheet.getByLabel(/^Notes/).fill(note);
      await sheet.getByRole("button", { name: "Record Payment" }).click();
    });

    await test.step("The success view confirms the account payment", async () => {
      await expect(
        sheet.getByText("Payment Recorded Successfully!"),
      ).toBeVisible();
      await expect(
        sheet.getByText("The payment has been recorded to the account."),
      ).toBeVisible();
      await expect(
        sheet.getByText("Payment Method: Credit Card"),
      ).toBeVisible();
      await expect(
        sheet.getByText(`Reference Number #${reference}`),
      ).toBeVisible();
      await closeSuccessView(page);
    });

    await test.step("Total Paid and the Payments tab show the payment", async () => {
      await expect(
        page.getByText("Total Paid", { exact: true }).locator(".."),
      ).toContainText(inr(1234));
      await page.getByRole("tab", { name: "Payments" }).click();
      const panel = page.getByRole("tabpanel", { name: "Payments" });
      await expectPaymentRowCells(
        panel.getByRole("table"),
        panel.getByRole("row").filter({ hasText: inr(1234) }),
        {
          Type: "Advance",
          "Issuer Type": "Patient",
          Method: "Credit Card",
          Amount: inr(1234),
          Status: "Active",
        },
      );
    });

    await test.step("The account's Total Paid is saved", async () => {
      expect(
        Number((await getAccount(facilityId, account.id)).total_paid),
      ).toBe(1234);
    });
  });

  test("should open record payment dialog using keyboard shortcut C", async ({
    page,
  }) => {
    // "R" is bound only to the lg:hidden mobile button; desktop uses "C"
    await page.keyboard.press("c");
    await expect(collectPaymentSheet(page)).toBeVisible();
  });

  test("selects a ward with beds without opening an empty sub-location list", async ({
    page,
    request,
  }) => {
    const { root, ward, rootBed } = await createLocationHierarchy(
      request,
      facilityId,
    );
    await openAdvanceSheet(page);
    const trigger = locationTrigger(page);
    await trigger.click();
    const search = page.getByRole("combobox", { name: /search locations/i });
    await search.fill(root.name);

    // The ward shows under its parent; beds are not offered as locations.
    await expect(
      page.getByRole("radio", { name: ward.name, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("radio", { name: rootBed.name, exact: true }),
    ).toHaveCount(0);
    await page.getByRole("radio", { name: ward.name, exact: true }).click();

    await expect(search).toBeHidden();
    await expect(trigger).toContainText(ward.name);
  });

  test("only enables recording a payment for a positive amount", async ({
    page,
  }) => {
    const sheet = await openAdvanceSheet(page);
    const amount = sheet.getByLabel("Amount Paid");
    const recordPayment = sheet.getByRole("button", {
      name: "Record Payment",
    });

    await expect(recordPayment).toBeDisabled();
    for (const value of ["0", "0.00"]) {
      await amount.fill(value);
      await expect(recordPayment).toBeDisabled();
    }

    await amount.fill("0.01");
    await expect(recordPayment).toBeEnabled();
    await amount.clear();
    await expect(recordPayment).toBeDisabled();
  });

  test("rejects cash received below the amount paid", async ({ page }) => {
    const sheet = await openAdvanceSheet(page);

    await test.step("Record 100 in cash with 50 received", async () => {
      await paymentRadio(sheet, "payment-method", "cash").click();
      await selectPaymentLocation(page, sheet);
      await sheet.getByLabel("Amount Paid").fill("100");
      await sheet.getByLabel("Amount Received").fill("50");
      await sheet.getByRole("button", { name: "Record Payment" }).click();
    });

    await test.step("The form refuses it and nothing is paid", async () => {
      await expect(
        sheet.getByText("Tender amount cannot be less than payment amount"),
      ).toBeVisible();
      await expect(
        sheet.getByText("Payment Recorded Successfully!"),
      ).toHaveCount(0);
      expect(
        Number((await getAccount(facilityId, account.id)).total_paid),
      ).toBe(0);
    });
  });

  test("keeps the cash payment sheet usable while an amount is partial input", async ({
    page,
  }) => {
    const sheet = await openAdvanceSheet(page);
    await paymentRadio(sheet, "payment-method", "cash").click();
    // Without a location, Zod skips the object-level tender check on submit.
    await selectPaymentLocation(page, sheet);
    const amountPaid = sheet.getByLabel("Amount Paid");
    const amountReceived = sheet.getByLabel("Amount Received");
    const recordPayment = sheet.getByRole("button", {
      name: "Record Payment",
    });

    // A lone "." is not a number yet. The change calculation must not crash.
    await amountPaid.pressSequentially(".");
    await expect(amountPaid).toHaveValue(".");
    await expect(recordPayment).toBeDisabled();
    await amountPaid.pressSequentially("5");
    await expect(amountPaid).toHaveValue(".5");
    await expect(recordPayment).toBeEnabled();

    await amountPaid.fill("100");
    await amountReceived.clear();
    await amountReceived.pressSequentially(".");
    await expect(amountReceived).toHaveValue(".");

    // Submit with a partial amount received: show the error, do not crash.
    await recordPayment.click();
    await expect(sheet.getByText("Must be a valid number")).toBeVisible();
    await expect(sheet.getByText("Payment Recorded Successfully!")).toHaveCount(
      0,
    );

    const changeToReturn = sheet.getByText(/change to return/i);
    await amountReceived.fill("150");
    await expect(changeToReturn).toContainText(inr(50));

    // After a submit, the form validates on each change. A partial amount paid
    // must show its error, and the change counts it as 0.
    await amountPaid.fill(".");
    await expect(sheet.getByText("Must be a valid number")).toBeVisible();
    await expect(changeToReturn).toContainText(inr(150));
  });

  test("records a second payment with the cached location without a reload", async ({
    page,
  }) => {
    const pay = async (amount: string, received: string) => {
      const sheet = collectPaymentSheet(page);
      await paymentRadio(sheet, "payment-method", "cash").click();
      await sheet.getByLabel("Amount Paid").fill(amount);
      await sheet.getByLabel("Amount Received").fill(received);
      await sheet.getByRole("button", { name: "Record Payment" }).click();
      await expect(
        sheet.getByText("Payment Recorded Successfully!"),
      ).toBeVisible();
      await closeSuccessView(page);
    };

    await test.step("Record a first payment at the location", async () => {
      const first = await openAdvanceSheet(page);
      await selectPaymentLocation(page, first);
      await pay("300", "500");
    });

    await test.step("The second payment reuses the location", async () => {
      const second = await openAdvanceSheet(page);
      await expect(locationTrigger(second)).toContainText(PAYMENT_LOCATION);
      await pay("45", "45");
    });

    await test.step("Total Paid counts both payments", async () => {
      await expect(
        page.getByText("Total Paid", { exact: true }).locator(".."),
      ).toContainText(inr(345));
      expect(
        Number((await getAccount(facilityId, account.id)).total_paid),
      ).toBe(345);
    });
  });
});

test.describe("Advance payments on closed accounts", () => {
  for (const closed of [
    { label: "inactive", status: "inactive", billing_status: "open" },
    {
      label: "billing-closed",
      status: "active",
      billing_status: "closed_completed",
    },
  ]) {
    test(`an ${closed.label} account offers no Advance/Receipt or credit note`, async ({
      page,
    }) => {
      const { account } = await seedPatientAccount(
        facilityId,
        "Closed Payment",
        {
          status: closed.status,
          billing_status: closed.billing_status,
        },
      );
      await page.goto(`/facility/${facilityId}/billing/account/${account.id}`);
      await expect(page.getByText(account.name, { exact: true })).toBeVisible();

      await test.step("Neither the button nor C opens the payment sheet", async () => {
        await expect(
          page.getByRole("button", { name: /Advance\/Receipt/ }),
        ).toHaveCount(0);
        await page.keyboard.press("c");
        await expect(collectPaymentSheet(page)).toHaveCount(0);
      });

      await test.step("The more-options menu offers no credit note", async () => {
        // The more-options (⋮) menu has no accessible name; inactive accounts
        // don't show it at all.
        const more = page.locator(
          "[data-slot='dropdown-menu-trigger']:has(svg.lucide-ellipsis-vertical)",
        );
        if (closed.status === "inactive") {
          await expect(more).toHaveCount(0);
        } else {
          await more.click();
          await expect(
            page.getByRole("menuitem", { name: /Transfer Payment/ }),
          ).toBeVisible();
          await expect(
            page.getByRole("menuitem", { name: "Record Credit Note" }),
          ).toHaveCount(0);
        }
      });
    });
  }
});
