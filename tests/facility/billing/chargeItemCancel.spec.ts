import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  createChargeItem,
  createInvoice,
  listChargeItems,
  type ChargeItemStatus,
} from "tests/helper/billing";
import {
  chargeItemRow,
  expectRowCells,
  gotoAccountTab,
  openChargeItemMenu,
  seedPatientAccount,
} from "tests/helper/chargeItems";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

const CANCEL_OPTIONS = [
  { status: "not_billable", label: "Not Billable" },
  { status: "entered_in_error", label: "Entered in Error" },
  { status: "aborted", label: "Aborted" },
] as const satisfies { status: ChargeItemStatus; label: string }[];

/** A fresh account with one billable ₹100 charge item, on its Charge Items tab. */
async function openAccountWithItem(page: Page) {
  const title = `E2E Cancel ${faker.string.alphanumeric(8)}`;
  const { patientId, account } = await seedPatientAccount(
    facilityId,
    "Charge Cancel",
  );
  await createChargeItem(facilityId, {
    patientId,
    accountId: account.id,
    title,
  });
  const panel = await gotoAccountTab(
    page,
    facilityId,
    account.id,
    "charge_items",
  );
  const row = chargeItemRow(panel, title);
  await expect(row).toBeVisible();
  return { title, account, panel, row };
}

test.describe("Cancel a charge item", () => {
  for (const option of CANCEL_OPTIONS) {
    test(`marks a billable charge item as '${option.label}'`, async ({
      page,
    }) => {
      const { title, account, panel, row } = await openAccountWithItem(page);
      const menuItem = `Mark as '${option.label}'`;
      const dialog = page.getByRole("alertdialog", {
        name: "Confirm Status Change",
      });

      await test.step("Cancel in the confirmation keeps the item billable", async () => {
        const menu = await openChargeItemMenu(page, row);
        await menu.getByRole("menuitem", { name: menuItem }).click();
        await expect(dialog).toBeVisible();
        await dialog.getByRole("button", { name: "Cancel" }).click();
        await expect(dialog).toBeHidden();
        await expectRowCells(panel.getByRole("table"), row, {
          Status: "Billable",
        });
      });

      await test.step("Confirming changes the status", async () => {
        const menu = await openChargeItemMenu(page, row);
        await menu.getByRole("menuitem", { name: menuItem }).click();
        await expect(dialog).toContainText(
          `Are you sure you want to change the status of '${title}' to '${option.label}'? This action cannot be undone.`,
        );
        await dialog.getByRole("button", { name: menuItem }).click();
        await expectToast(page, "Charge Item updated successfully");
        await expect(dialog).toBeHidden();
        await expectRowCells(panel.getByRole("table"), row, {
          Status: option.label,
        });
      });

      await test.step("The item can't be changed or moved any more", async () => {
        await expect(
          row.getByRole("checkbox", {
            name: "Only billable charge items can be moved to another account",
          }),
        ).toBeDisabled();
        const menu = await openChargeItemMenu(page, row);
        await expect(
          menu.getByRole("menuitem", { name: "Edit", exact: true }),
        ).toBeDisabled();
        await expect(
          menu.getByRole("menuitem", { name: /^Mark as/ }),
        ).toHaveCount(0);
        await expect(
          menu.getByRole("menuitem", { name: "Change Account" }),
        ).toHaveCount(0);
        await page.keyboard.press("Escape");
      });

      const [saved] = await listChargeItems(facilityId, account.id);
      expect(saved.status).toBe(option.status);

      await test.step("Create Invoice offers no billable items", async () => {
        await page.goto(
          `/facility/${facilityId}/billing/account/${account.id}/invoices/create`,
        );
        await expect(page.getByText("No Billable Items Found")).toBeVisible();
        await expect(page.getByText(title)).toHaveCount(0);
      });
    });
  }

  test("billed charge items offer no cancel options", async ({ page }) => {
    const title = `E2E Billed ${faker.string.alphanumeric(8)}`;
    const { patientId, account } = await seedPatientAccount(
      facilityId,
      "Charge Cancel",
    );
    const item = await createChargeItem(facilityId, {
      patientId,
      accountId: account.id,
      title,
    });
    await createInvoice(facilityId, {
      accountId: account.id,
      chargeItemIds: [item.id],
    });
    const panel = await gotoAccountTab(
      page,
      facilityId,
      account.id,
      "charge_items",
    );
    const row = chargeItemRow(panel, title);

    await test.step("The item is Billed", async () => {
      await expectRowCells(panel.getByRole("table"), row, {
        Status: /^Billed/,
      });
    });

    await test.step("Its menu offers Edit but no cancel option", async () => {
      const menu = await openChargeItemMenu(page, row);
      await expect(
        menu.getByRole("menuitem", { name: "Edit", exact: true }),
      ).toBeVisible();
      await expect(
        menu.getByRole("menuitem", { name: /^Mark as/ }),
      ).toHaveCount(0);
    });
  });
});

test.describe("Cancel a charge item without Can Cancel Charge Item", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("a nurse cannot cancel a charge item", async ({ page }) => {
    const { account, panel, row } = await openAccountWithItem(page);

    await test.step("Marking the item Not Billable is refused", async () => {
      const menu = await openChargeItemMenu(page, row);
      await menu
        .getByRole("menuitem", { name: "Mark as 'Not Billable'" })
        .click();
      const dialog = page.getByRole("alertdialog", {
        name: "Confirm Status Change",
      });
      await dialog
        .getByRole("button", { name: "Mark as 'Not Billable'" })
        .click();
      await expectToast(page, "Access Denied to Charge Item");
    });

    await test.step("The item stays Billable", async () => {
      await page.reload();
      await expectRowCells(panel.getByRole("table"), row, {
        Status: "Billable",
      });
      const [saved] = await listChargeItems(facilityId, account.id);
      expect(saved.status).toBe("billable");
    });
  });
});
