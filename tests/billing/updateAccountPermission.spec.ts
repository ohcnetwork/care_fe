import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  accountEditButton,
  accountField,
  accountTotalAmount,
  openAccountPage,
} from "tests/helper/accounts";
import {
  createAccount,
  createChargeItem,
  getAccount,
  type SeededAccount,
} from "tests/helper/billing";
import { inr } from "tests/helper/chargeItems";
import { createTestPatient } from "tests/helper/patient";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Who can edit and rebalance an account (Can Update Account).
 * Docs: flows/billing/account/edit-account.mdx,
 * flows/billing/account/rebalance-account.mdx.
 */

let facilityId: string;

/**
 * A new patient's account with a ₹100 charge item that the totals don't
 * include until a rebalance.
 */
async function seedAccount(): Promise<SeededAccount> {
  const patientId = await createTestPatient("Account permission");
  const account = await createAccount(facilityId, patientId, {
    name: `E2E Permission account ${faker.string.alphanumeric(8)}`,
  });
  await createChargeItem(facilityId, {
    patientId,
    accountId: account.id,
    title: `E2E Permission item ${faker.string.alphanumeric(6)}`,
    amount: "100",
  });
  return account;
}

async function editAndRebalance(page: Page) {
  const account = await seedAccount();
  const newName = `E2E Renamed account ${faker.string.alphanumeric(8)}`;
  await openAccountPage(page, facilityId, account);

  await test.step("Rebalance updates the totals", async () => {
    await expect(accountTotalAmount(page, "Total Billable")).toHaveText(inr(0));
    await page.getByRole("button", { name: "Rebalance", exact: true }).click();
    await expectToast(page, "Account rebalanced successfully");
    await expect(accountTotalAmount(page, "Total Billable")).toHaveText(
      inr(100),
    );
  });

  await test.step("Edit saves a new name", async () => {
    await accountEditButton(page).click();
    const sheet = page.getByRole("dialog", { name: "Edit Account" });
    await sheet.getByRole("textbox", { name: "Name *" }).fill(newName);
    await sheet.getByRole("button", { name: "Update", exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(accountField(page, "Account")).toHaveText(newName);
  });

  const saved = await getAccount(facilityId, account.id);
  expect(saved.name).toBe(newName);
  expect(Number(saved.total_billable_charge_items)).toBe(100);
}

test.describe("Account Management Permissions", () => {
  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test.describe("facility admin", () => {
    test.use({ storageState: "tests/.auth/facilityAdmin.json" });

    test("can edit and rebalance accounts", async ({ page }) => {
      await editAndRebalance(page);
    });
  });

  test.describe("admin", () => {
    test.use({ storageState: "tests/.auth/user.json" });

    test("can edit and rebalance accounts", async ({ page }) => {
      await editAndRebalance(page);
    });
  });

  test.describe("nurse", () => {
    test.use({ storageState: "tests/.auth/nurse.json" });

    test("cannot edit or rebalance accounts", async ({ page }) => {
      const account = await seedAccount();
      // Wait for the account page itself: the previous page can stay on
      // screen while the route loads.
      await openAccountPage(page, facilityId, account);
      await expect(accountField(page, "Status")).toHaveText("Active");

      await expect(accountEditButton(page)).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Rebalance", exact: true }),
      ).toHaveCount(0);
      // The e key opens nothing without Edit.
      await page.keyboard.press("e");
      await expect(
        page.getByRole("dialog", { name: "Edit Account" }),
      ).toHaveCount(0);
    });
  });
});
