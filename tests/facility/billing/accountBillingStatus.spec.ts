import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import {
  accountBillingActions,
  accountField,
  BILLING_STEPS,
  billingStep,
  closeAccountDialog,
  openAccountPage,
} from "tests/helper/accounts";
import { createAccount, getAccount } from "tests/helper/billing";
import { createTestPatient } from "tests/helper/patient";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Advancing an account through the Billing Status stepper.
 * Docs: flows/billing/account/advance-account-billing-status.mdx.
 */

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

/** A new patient's Active account, with the given billing status. */
async function seedAccount(billingStatus = "open") {
  const patientId = await createTestPatient("Billing status");
  return createAccount(facilityId, patientId, {
    name: `E2E Billing status ${faker.string.alphanumeric(8)}`,
    billing_status: billingStatus,
  });
}

test.describe("Advance the billing status", () => {
  test("advances an open account straight to Billing", async ({ page }) => {
    const account = await seedAccount();
    await openAccountPage(page, facilityId, account);

    await test.step("Only the later steps can be chosen", async () => {
      await expect(billingStep(page, "Open")).toBeDisabled();
      await expect(billingStep(page, "Open")).toHaveText(/Open/);
      await expect(billingStep(page, "Care Completed")).toBeEnabled();
      await expect(billingStep(page, "Billing")).toBeEnabled();
      await expect(billingStep(page, "Closed")).toBeEnabled();
    });

    await test.step("Open goes straight to Billing", async () => {
      // A step can be skipped.
      await billingStep(page, "Billing").click();
      await expectToast(page, "Billing status updated successfully");
      await expect(billingStep(page, "Billing")).toHaveText(/Billing/);
    });

    await test.step("The stepper never goes back", async () => {
      await page.reload();
      await expect(accountField(page, "Account")).toHaveText(account.name);
      await expect(billingStep(page, "Open")).toBeDisabled();
      await expect(billingStep(page, "Care Completed")).toBeDisabled();
      await expect(billingStep(page, "Billing")).toBeDisabled();
      await expect(billingStep(page, "Billing")).toHaveText(/Billing/);
      await expect(billingStep(page, "Closed")).toBeEnabled();
    });

    await test.step("Invoices and payments are still offered", async () => {
      const { settleClose, createInvoice, advanceReceipt } =
        accountBillingActions(page);
      await expect(accountField(page, "Status")).toHaveText("Active");
      await expect(createInvoice).toBeVisible();
      await expect(advanceReceipt).toBeVisible();
      await expect(settleClose).toBeVisible();
    });

    await test.step("The account is saved as Active and Billing", async () => {
      const saved = await getAccount(facilityId, account.id);
      expect(saved.billing_status).toBe("billing");
      expect(saved.status).toBe("active");
    });
  });

  test("advances one step to Care Completed", async ({ page }) => {
    const account = await seedAccount();
    await openAccountPage(page, facilityId, account);

    await test.step("Select Care Completed", async () => {
      await billingStep(page, "Care Completed").click();
      await expectToast(page, "Billing status updated successfully");
    });

    await test.step("Care Completed is current and Billing is next", async () => {
      await expect(billingStep(page, "Care Completed")).toBeDisabled();
      await expect(billingStep(page, "Care Completed")).toHaveText(
        /Care Completed/,
      );
      await expect(billingStep(page, "Billing")).toHaveText(/Billing/);
      await expect(billingStep(page, "Billing")).toBeEnabled();
      expect((await getAccount(facilityId, account.id)).billing_status).toBe(
        "carecomplete_notbilled",
      );
    });
  });

  test("the Closed step opens the Close Account dialog", async ({ page }) => {
    const account = await seedAccount("billing");
    await openAccountPage(page, facilityId, account);

    const dialog = closeAccountDialog(page);

    await test.step("Closed opens the Close Account dialog", async () => {
      await billingStep(page, "Closed").click();
      await expect(dialog).toBeVisible();
      await expect(
        dialog.getByRole("button", { name: "Close Account" }),
      ).toBeVisible();
    });

    await test.step("Leaving the dialog changes nothing", async () => {
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(billingStep(page, "Billing")).toHaveText(/Billing/);
      expect((await getAccount(facilityId, account.id)).billing_status).toBe(
        "billing",
      );
    });
  });

  test("a closed account offers no step", async ({ page }) => {
    const patientId = await createTestPatient("Billing status closed");
    const account = await createAccount(facilityId, patientId, {
      name: `E2E Closed billing ${faker.string.alphanumeric(8)}`,
      status: "inactive",
      billing_status: "closed_completed",
    });
    await openAccountPage(page, facilityId, account);

    await test.step("Closed is current and every step is disabled", async () => {
      await expect(billingStep(page, "Closed")).toHaveText(/Closed/);
      for (const step of BILLING_STEPS) {
        await expect(billingStep(page, step)).toBeDisabled();
      }
    });
  });
});

test.describe("Advance the billing status without Can Update Account", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("a nurse cannot select a step", async ({ page }) => {
    const account = await seedAccount();
    await openAccountPage(page, facilityId, account);

    await test.step("Every step is disabled and none is offered by name", async () => {
      await expect(billingStep(page, "Open")).toHaveText(/Open/);
      for (const step of BILLING_STEPS) {
        await expect(billingStep(page, step)).toBeDisabled();
      }
      await expect(billingStep(page, "Care Completed")).not.toHaveText(
        /Care Completed/,
      );
    });
  });
});
