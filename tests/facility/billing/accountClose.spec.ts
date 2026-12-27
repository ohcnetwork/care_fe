import { faker } from "@faker-js/faker";
import {
  accountBillingActions,
  accountDate,
  accountEditButton,
  accountField,
  accountListRow,
  accountMoreOptions,
  BILLING_STEPS,
  billingStep,
  closeAccountDialog,
  openAccountListForPatient,
  openAccountPage,
} from "tests/helper/accounts";
import { apiRequest } from "tests/helper/api";
import {
  createAccount,
  createChargeItem,
  createInvoice,
  getAccount,
  rebalanceAccount,
} from "tests/helper/billing";
import { expectRowCells } from "tests/helper/chargeItems";
import { createTestPatient } from "tests/helper/patient";
import { escapeRegExp } from "tests/helper/patientForm";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { expect, test, type Page } from "tests/test";

/**
 * Settle & Close on the account page.
 * Docs: flows/billing/account/settle-and-close-account.mdx.
 */

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

const HELP = {
  baddebt:
    "Organization has been unable to recover the amount and has decided not to pursue debt recovery.",
  voided:
    "The account was not created in error, however the organization has decided not to charge any transactions for this account.",
  completed:
    "Account is closed and all charges are processed and accounted for.",
};
const DUES_WARNING =
  "This account has a negative balance, closing this account will mark it as inactive.";
const PENDING_ITEMS_WARNING =
  "This account has pending charge items. Consider reconciling them before closing the account.";

async function seedPatient(prefix: string) {
  const id = await createTestPatient(prefix);
  const { name } = await apiRequest<{ name: string }>(
    "GET",
    `/api/v1/patient/${id}/`,
  );
  return { id, name };
}

const accountName = (label: string) =>
  `E2E ${label} ${faker.string.alphanumeric(8)}`;

/** Picks a reason in the open Close Account dialog. */
async function chooseReason(page: Page, reason: string) {
  await closeAccountDialog(page).getByRole("combobox").click();
  await page.getByRole("option", { name: reason, exact: true }).click();
}

test.describe("Settle and close an account", () => {
  test("warns about dues and billable items and closes as bad debt", async ({
    page,
  }) => {
    const patient = await seedPatient("Account close dues");
    const account = await createAccount(facilityId, patient.id, {
      name: accountName("Account with dues"),
    });
    const billed = await createChargeItem(facilityId, {
      patientId: patient.id,
      accountId: account.id,
      title: `E2E Unpaid item ${faker.string.alphanumeric(6)}`,
      amount: "500",
    });
    await createChargeItem(facilityId, {
      patientId: patient.id,
      accountId: account.id,
      title: `E2E Pending item ${faker.string.alphanumeric(6)}`,
      amount: "100",
    });
    await createInvoice(facilityId, {
      accountId: account.id,
      chargeItemIds: [billed.id],
    });
    await rebalanceAccount(facilityId, account.id);

    await openAccountPage(page, facilityId, account);
    await page.keyboard.press("s");
    const dialog = closeAccountDialog(page);

    await test.step("An account with dues defaults to Closed Bad Debt and warns", async () => {
      await expect(dialog.getByRole("combobox")).toHaveText("Closed Bad Debt");
      await expect(dialog.getByText(HELP.baddebt)).toBeVisible();
      await expect(dialog.getByText(DUES_WARNING)).toBeVisible();
      await expect(dialog.getByText(PENDING_ITEMS_WARNING)).toBeVisible();
    });

    await test.step("The help text follows the reason", async () => {
      await chooseReason(page, "Closed Voided");
      await expect(dialog.getByText(HELP.voided)).toBeVisible();
      await expect(dialog.getByText(HELP.baddebt)).toHaveCount(0);
      await chooseReason(page, "Closed Bad Debt");
      await expect(dialog.getByText(HELP.baddebt)).toBeVisible();
    });

    await test.step("Close the account", async () => {
      await dialog.getByRole("button", { name: "Close Account" }).click();
      await expectToast(page, "Account closed successfully");
      await expect(dialog).toBeHidden();
    });

    await test.step("The account is Inactive and offers no billing actions", async () => {
      const { settleClose, createInvoice, advanceReceipt } =
        accountBillingActions(page);
      await expect(accountField(page, "Status")).toHaveText("Inactive");
      const { service_period } = await getAccount(facilityId, account.id);
      await expect(accountField(page, "End date")).toHaveText(
        accountDate(service_period.end!),
      );
      await expect(settleClose).toHaveCount(0);
      await expect(createInvoice).toHaveCount(0);
      await expect(advanceReceipt).toHaveCount(0);
      await expect(accountMoreOptions(page)).toHaveCount(0);
      await expect(billingStep(page, "Closed")).toHaveText(/Closed/);
      for (const step of BILLING_STEPS) {
        await expect(billingStep(page, step)).toBeDisabled();
      }
      // Edit stays, to open the account again.
      await expect(accountEditButton(page)).toBeVisible();
    });

    await test.step("The s key no longer opens the dialog", async () => {
      await page.reload();
      await expect(accountField(page, "Status")).toHaveText("Inactive");
      await page.keyboard.press("s");
      await expect(dialog).toHaveCount(0);
    });

    await test.step("The account is saved as closed bad debt", async () => {
      const saved = await getAccount(facilityId, account.id);
      expect(saved.status).toBe("inactive");
      expect(saved.billing_status).toBe("closed_baddebt");
      expect(saved.service_period.end).toBeTruthy();
    });
  });

  test("defaults to Closed Completed for a settled account and leaves the active list", async ({
    page,
  }) => {
    const patient = await seedPatient("Account close settled");
    const account = await createAccount(facilityId, patient.id, {
      name: accountName("Settled account"),
    });

    await openAccountPage(page, facilityId, account);
    const dialog = closeAccountDialog(page);

    await test.step("A settled account defaults to Closed Completed without warnings", async () => {
      await accountBillingActions(page).settleClose.click();
      await expect(dialog.getByRole("combobox")).toHaveText("Closed Completed");
      await expect(dialog.getByText(HELP.completed)).toBeVisible();
      await expect(dialog.getByText(DUES_WARNING)).toHaveCount(0);
      await expect(dialog.getByText(PENDING_ITEMS_WARNING)).toHaveCount(0);
    });

    await test.step("Close the account", async () => {
      await dialog.getByRole("button", { name: "Close Account" }).click();
      await expectToast(page, "Account closed successfully");
      await expect(accountField(page, "Status")).toHaveText("Inactive");
    });

    const saved = await getAccount(facilityId, account.id);

    await test.step("The default (Active) list no longer shows it", async () => {
      await openAccountListForPatient(page, facilityId, patient, "active");
      await expect(page.getByText("No accounts found")).toBeVisible();
    });

    await test.step("The Inactive filter lists it, closed", async () => {
      await openAccountListForPatient(page, facilityId, patient, "inactive");
      // Wide enough for the table to give every field its own column.
      await page.setViewportSize({ width: 1920, height: 1080 });
      const row = accountListRow(page, account.name);
      await expectRowCells(
        page.getByRole("table"),
        row,
        {
          // The account's status is an indicator under its name.
          Account: new RegExp(`${escapeRegExp(account.name)}[\\s\\S]*Inactive`),
          "Billing Status": "Closed Completed",
          Period: `${accountDate(saved.service_period.start!)} – ${accountDate(saved.service_period.end!)}`,
        },
        { useInnerText: true },
      );
    });

    await test.step("The account is saved as closed completed", async () => {
      expect(saved.status).toBe("inactive");
      expect(saved.billing_status).toBe("closed_completed");
    });
  });
});

test.describe("Settle and close an account without Can Update Account", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("a nurse cannot close an account", async ({ page }) => {
    const patient = await seedPatient("Account close nurse");
    const account = await createAccount(facilityId, patient.id, {
      name: accountName("Nurse account"),
    });

    await openAccountPage(page, facilityId, account);

    await test.step("Settle & Close shows, but saving is refused", async () => {
      await accountBillingActions(page).settleClose.click();
      const dialog = closeAccountDialog(page);
      await dialog.getByRole("button", { name: "Close Account" }).click();
      await expectToast(page, "You are not authorized to update accounts");
    });

    await test.step("The account stays Active and Open", async () => {
      await page.reload();
      await expect(accountField(page, "Status")).toHaveText("Active");
      await expect(accountField(page, "End date")).toHaveText("Ongoing");
      await expect(billingStep(page, "Open")).toHaveText(/Open/);
      const saved = await getAccount(facilityId, account.id);
      expect(saved.status).toBe("active");
      expect(saved.billing_status).toBe("open");
    });
  });
});
