import { faker } from "@faker-js/faker";
import {
  accountDate,
  accountField,
  accountListRow,
  accountTotal,
  accountTotalAmount,
  billingStep,
  openAccountPage,
} from "tests/helper/accounts";
import { apiRequest } from "tests/helper/api";
import {
  createAccount,
  createChargeItem,
  createInvoice,
  createPayment,
  getAccount,
  rebalanceAccount,
} from "tests/helper/billing";
import { expectRowCells, inr } from "tests/helper/chargeItems";
import { applyOptionFilter } from "tests/helper/multiFilter";
import { createTestPatient } from "tests/helper/patient";
import { escapeRegExp } from "tests/helper/patientForm";
import { patientSearchBox } from "tests/helper/patientSearch";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { expect, test, type Page } from "tests/test";

/**
 * Finding accounts, reading an account page, and Rebalance.
 * Docs: flows/billing/account/view-account.mdx,
 * flows/billing/account/rebalance-account.mdx.
 */

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

const accountName = (label: string) =>
  `E2E ${label} ${faker.string.alphanumeric(8)}`;

/** A new patient, with the name and phone number the app shows for them. */
async function seedPatient(prefix: string) {
  const id = await createTestPatient(prefix);
  const { name, phone_number } = await apiRequest<{
    name: string;
    phone_number: string;
  }>("GET", `/api/v1/patient/${id}/`);
  return { id, name, phone: phone_number };
}

/**
 * An account with ₹500 billed on a draft invoice, ₹200 paid and a ₹100
 * charge item not yet invoiced: Amount Due ₹300, Total Billable ₹100.
 */
async function seedAccountWithDues(patientId: string, name: string) {
  const account = await createAccount(facilityId, patientId, { name });
  const billed = await createChargeItem(facilityId, {
    patientId,
    accountId: account.id,
    title: `E2E Billed item ${faker.string.alphanumeric(6)}`,
    amount: "500",
  });
  await createChargeItem(facilityId, {
    patientId,
    accountId: account.id,
    title: `E2E Pending item ${faker.string.alphanumeric(6)}`,
    amount: "100",
  });
  await createInvoice(facilityId, {
    accountId: account.id,
    chargeItemIds: [billed.id],
  });
  await createPayment(facilityId, { accountId: account.id, amount: "200" });
  await rebalanceAccount(facilityId, account.id);
  return account;
}

function accountTab(page: Page, name: RegExp) {
  return page.getByRole("tab", { name });
}

test.describe("View an account", () => {
  test("lists and filters accounts and opens one on the Invoices tab", async ({
    page,
  }) => {
    const patient = await seedPatient("Account list");
    const active = await seedAccountWithDues(
      patient.id,
      accountName("Active account"),
    );
    const onHold = await createAccount(facilityId, patient.id, {
      name: accountName("On hold account"),
      status: "on_hold",
      billing_status: "billing",
    });

    await page.goto(`/facility/${facilityId}/billing/account`);
    await expect(page).toHaveURL(/[?&]status=active(&|$)/);

    await test.step("The patient search box finds the patient", async () => {
      await patientSearchBox(page).pressSequentially(patient.phone.slice(-10), {
        delay: 30,
      });
      await page.getByRole("option", { name: patient.name }).click();
      // A patient found by phone is selected after confirming the year of
      // birth.
      const verify = page.getByRole("form", {
        name: "Verify Patient Identity",
      });
      await verify.getByPlaceholder("YYYY").fill("1990");
      await verify.getByRole("button", { name: "Verify" }).click();
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("patient_filter") === patient.id,
      );
    });

    await test.step("The active filter lists only the active account", async () => {
      // Wide enough for the table to give every field its own column.
      await page.setViewportSize({ width: 1920, height: 1080 });
      const { service_period } = await getAccount(facilityId, active.id);
      const row = accountListRow(page, active.name);
      await expect(page.getByRole("row")).toHaveCount(2);
      await expectRowCells(
        page.getByRole("table"),
        row,
        {
          // The account's status is an indicator under its name, beside the
          // patient.
          Account: new RegExp(
            `${escapeRegExp(active.name)}\\s*${escapeRegExp(patient.name)}\\s*Active`,
          ),
          Balance: inr(300),
          Billable: inr(100),
          "Billing Status": "Open",
          // The start, then "– end" or "– Ongoing" under it.
          Period: `${accountDate(service_period.start!)} – ${
            service_period.end ? accountDate(service_period.end) : "Ongoing"
          }`,
        },
        { useInnerText: true },
      );
      await expect(
        row.getByRole("link", { name: "Go to account" }),
      ).toBeVisible();
      await expect(accountListRow(page, onHold.name)).toHaveCount(0);
    });

    await test.step("The On Hold filter lists the on-hold account", async () => {
      await applyOptionFilter(page, /^Account Status/, /^On Hold$/);
      await expect(page).toHaveURL(/[?&]status=on_hold(&|$)/);
      const row = accountListRow(page, onHold.name);
      await expectRowCells(
        page.getByRole("table"),
        row,
        { Account: /On Hold$/, "Billing Status": "Billing" },
        { useInnerText: true },
      );
      await expect(accountListRow(page, active.name)).toHaveCount(0);
    });

    await test.step("A filter that matches nothing says so", async () => {
      await applyOptionFilter(page, /^Account Status/, /^Inactive$/);
      await expect(page.getByText("No accounts found")).toBeVisible();
      await expect(
        page.getByText("Try adjusting your account filters"),
      ).toBeVisible();
    });

    await test.step("Go to account opens the Invoices tab", async () => {
      await applyOptionFilter(page, /^Account Status/, /^Active$/);
      await accountListRow(page, active.name)
        .getByRole("link", { name: "Go to account" })
        .click();
      await expect(accountField(page, "Account")).toHaveText(active.name);
      await expect(accountTab(page, /^Invoices/)).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });
  });

  test("shows the account header, totals and billing status", async ({
    page,
  }) => {
    const patient = await seedPatient("Account totals");
    const account = await seedAccountWithDues(
      patient.id,
      accountName("Account with dues"),
    );

    await openAccountPage(page, facilityId, account);

    await test.step("Header details", async () => {
      const { service_period } = await getAccount(facilityId, account.id);
      await expect(accountField(page, "Status")).toHaveText("Active");
      await expect(accountField(page, "Start date")).toHaveText(
        accountDate(service_period.start!),
      );
      await expect(accountField(page, "End date")).toHaveText("Ongoing");
      await expect(
        page.getByRole("heading", { name: patient.name, level: 5 }).filter({
          visible: true,
        }),
      ).toBeVisible();
    });

    await test.step("Totals", async () => {
      await expect(accountTotalAmount(page, "Amount Due")).toHaveText(inr(300));
      await expect(accountTotal(page, "Amount Due")).toContainText(
        "Pending from Patient",
      );
      await expect(
        accountTotalAmount(page, "Amount Due").locator(".."),
      ).toHaveClass(/text-red-500/);
      await expect(accountTotalAmount(page, "Total Paid")).toHaveText(inr(200));
      await expect(accountTotal(page, "Total Paid")).toContainText(
        "Payments Received",
      );
      await expect(accountTotalAmount(page, "Billed (Gross)")).toHaveText(
        inr(500),
      );
      await expect(accountTotalAmount(page, "Total Billable")).toHaveText(
        inr(100),
      );
      await expect(accountTotal(page, "Total Billable")).toContainText(
        "Total Pending Billable Charge Items",
      );
    });

    await test.step("The stepper shows Open as the current step", async () => {
      await expect(billingStep(page, "Open")).toHaveText(/Open/);
      await expect(billingStep(page, "Open")).toBeDisabled();
      // The next step is offered by name.
      await expect(billingStep(page, "Care Completed")).toHaveText(
        /Care Completed/,
      );
    });
  });

  test("shows an overpaid account in green as an amount to refund", async ({
    page,
  }) => {
    const patient = await seedPatient("Account overpaid");
    const account = await createAccount(facilityId, patient.id, {
      name: accountName("Overpaid account"),
    });
    await createPayment(facilityId, { accountId: account.id, amount: "200" });

    await openAccountPage(page, facilityId, account);

    await test.step("Amount Due shows the overpaid amount in green", async () => {
      await expect(accountTotalAmount(page, "Amount Due")).toHaveText(
        inr(-200),
      );
      await expect(accountTotal(page, "Amount Due")).toContainText(
        "Overpaid amount to be refunded",
      );
      await expect(accountTotal(page, "Amount Due")).not.toContainText(
        "Pending from Patient",
      );
      await expect(
        accountTotalAmount(page, "Amount Due").locator(".."),
      ).toHaveClass(/text-green-700/);
      await expect(accountTotalAmount(page, "Total Paid")).toHaveText(inr(200));
    });
  });

  test("switches tabs with Shift+1..5 and explains the bed tab without an encounter", async ({
    page,
  }) => {
    const patient = await seedPatient("Account tabs");
    const account = await createAccount(facilityId, patient.id, {
      name: accountName("Account tabs"),
    });
    await openAccountPage(page, facilityId, account);

    const tabs: [string, RegExp, string][] = [
      ["Shift+Digit2", /^Charge Items/, "charge_items"],
      ["Shift+Digit3", /^Payments/, "payments"],
      ["Shift+Digit4", /^Reports/, "reports"],
      ["Shift+Digit5", /^Bed Charge Items/, "bed_charge_items"],
      ["Shift+Digit1", /^Invoices/, "invoices"],
    ];
    for (const [key, name, path] of tabs) {
      await test.step(`${key} opens the ${path} tab`, async () => {
        await page.keyboard.press(key);
        await expect(accountTab(page, name)).toHaveAttribute(
          "aria-selected",
          "true",
        );
        await expect(page).toHaveURL(
          new RegExp(`/billing/account/${account.id}/${path}(\\?|$)`),
        );
        if (path === "bed_charge_items") {
          // The bed tab needs a primary encounter.
          await expect(
            page
              .getByRole("tabpanel", { name: "Bed Charge Items" })
              .getByText("No encounter associated"),
          ).toBeVisible();
        }
      });
    }

    await test.step("Past Accounts opens the patient's accounts", async () => {
      await page.getByRole("link", { name: "Past Accounts" }).click();
      await expect(page).toHaveURL(
        new RegExp(`/facility/${facilityId}/patient/${patient.id}/accounts`),
      );
      await expect(accountListRow(page, account.name)).toBeVisible();
    });
  });
});

test.describe("Rebalance an account", () => {
  test("rebalance brings Total Billable up to date", async ({ page }) => {
    const patient = await seedPatient("Account rebalance");
    const account = await createAccount(facilityId, patient.id, {
      name: accountName("Account to rebalance"),
    });
    // Creating a charge item doesn't recalculate the account totals.
    await createChargeItem(facilityId, {
      patientId: patient.id,
      accountId: account.id,
      title: `E2E Rebalance item ${faker.string.alphanumeric(6)}`,
      amount: "100",
    });

    await openAccountPage(page, facilityId, account);

    await test.step("Total Billable starts out of date", async () => {
      await expect(accountTotalAmount(page, "Total Billable")).toHaveText(
        inr(0),
      );
      await expect(page.getByText(/^Last calculated/)).toHaveCount(0);
    });

    await test.step("Rebalance recalculates the totals", async () => {
      await page
        .getByRole("button", { name: "Rebalance", exact: true })
        .click();
      await expectToast(page, "Account rebalanced successfully");
      await expect(accountTotalAmount(page, "Total Billable")).toHaveText(
        inr(100),
      );
      await expect(
        page.getByText("Last calculated less than a minute ago"),
      ).toBeVisible();
      await expect(accountTotalAmount(page, "Amount Due")).toHaveText(inr(0));
    });

    await test.step("The new total is saved", async () => {
      await page.reload();
      await expect(accountTotalAmount(page, "Total Billable")).toHaveText(
        inr(100),
      );
      expect(
        Number(
          (await getAccount(facilityId, account.id))
            .total_billable_charge_items,
        ),
      ).toBe(100);
    });
  });

  test("shows a failure toast when rebalance fails", async ({ page }) => {
    const patient = await seedPatient("Account rebalance fails");
    const account = await createAccount(facilityId, patient.id, {
      name: accountName("Account rebalance fails"),
    });
    await createChargeItem(facilityId, {
      patientId: patient.id,
      accountId: account.id,
      title: `E2E Rebalance item ${faker.string.alphanumeric(6)}`,
      amount: "100",
    });
    await page.route(
      `**/api/v1/facility/${facilityId}/account/${account.id}/rebalance/`,
      (route) =>
        route.fulfill({ status: 500, json: { detail: "Server error" } }),
    );

    await openAccountPage(page, facilityId, account);

    await test.step("A failed rebalance says so and changes nothing", async () => {
      await page
        .getByRole("button", { name: "Rebalance", exact: true })
        .click();
      await expectToast(page, "Failed to rebalance account");
      await expect(accountTotalAmount(page, "Total Billable")).toHaveText(
        inr(0),
      );
      await expect(
        page.getByRole("button", { name: "Rebalance", exact: true }),
      ).toBeEnabled();
    });
  });
});
