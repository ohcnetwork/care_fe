import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import {
  createChargeItemDefinition,
  listChargeItems,
} from "tests/helper/billing";
import {
  chargeItemRow,
  expectRowCells,
  gotoAccountTab,
  inr,
  searchAndPickDefinition,
  seedPatientAccount,
} from "tests/helper/chargeItems";
import { userDisplayName } from "tests/helper/files";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Add charge items from the account", () => {
  const facilityId = getFacilityId();

  test("adds charge items from definitions on the account", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const consult = await createChargeItemDefinition(facilityId, {
      title: `E2E Consult ${stamp}`,
      amount: "125",
    });
    const dressing = await createChargeItemDefinition(facilityId, {
      title: `E2E Dressing ${stamp}`,
      amount: "40",
    });
    const { account } = await seedPatientAccount(facilityId, "Charge Add");
    const panel = await gotoAccountTab(
      page,
      facilityId,
      account.id,
      "charge_items",
    );
    await expect(panel.getByText("No charge items found")).toBeVisible();

    const sheet = page.getByRole("dialog", { name: "Add Charge Items" });
    const addItems = sheet.getByRole("button", { name: /^Add Items/ });
    let performerName = "";

    await test.step("A opens the sheet with Add Items disabled", async () => {
      await page.keyboard.press("a");
      await expect(sheet).toBeVisible();
      await expect(addItems).toBeDisabled();
    });

    await test.step("Pick the same definition twice and another one", async () => {
      await searchAndPickDefinition(page, sheet, consult.title);
      await searchAndPickDefinition(page, sheet, consult.title);
      await searchAndPickDefinition(page, sheet, dressing.title);
      await expect(sheet.getByText("Selected items")).toBeVisible();
      await expect(chargeItemRow(sheet, consult.title)).toHaveCount(2);
      await expect(chargeItemRow(sheet, dressing.title)).toHaveCount(1);
      await expect(addItems).toBeEnabled();
    });

    await test.step("Set a quantity and a performer, and remove a row", async () => {
      const first = chargeItemRow(sheet, consult.title).first();
      await expect(first.getByRole("spinbutton")).toHaveValue("1");
      await first.getByRole("spinbutton").fill("2");

      await first
        .getByRole("combobox")
        .filter({ hasText: "Select performer" })
        .click();
      await page
        .getByPlaceholder("Search", { exact: true })
        .fill("care-doctor");
      await page.getByRole("option", { name: /care-doctor/ }).click();
      performerName = userDisplayName(
        await apiRequest<Parameters<typeof userDisplayName>[0]>(
          "GET",
          "/api/v1/users/care-doctor/",
        ),
      );
      await expect(first.getByRole("combobox").first()).toContainText(
        performerName,
      );

      // The row's last button is its remove (trash) icon.
      await chargeItemRow(sheet, dressing.title)
        .getByRole("button")
        .last()
        .click();
      await expect(chargeItemRow(sheet, dressing.title)).toHaveCount(0);
      await expect(chargeItemRow(sheet, consult.title)).toHaveCount(2);
    });

    await test.step("Add Items saves the rows as billable charge items", async () => {
      await addItems.click();
      await expectToast(page, "Charge Items added successfully");
      await expect(sheet).toBeHidden();

      const rows = chargeItemRow(panel, consult.title);
      await expect(rows).toHaveCount(2);
      await expect(chargeItemRow(panel, dressing.title)).toHaveCount(0);
      const table = panel.getByRole("table");
      const doubled = rows.filter({ hasText: inr(250) });
      await expectRowCells(table, doubled, {
        "Unit Price": inr(125),
        Quantity: "2.00",
        Total: inr(250),
        Performer: performerName,
        Status: "Billable",
      });
      await expectRowCells(table, rows.filter({ hasNotText: inr(250) }), {
        "Unit Price": inr(125),
        Quantity: "1.00",
        Total: inr(125),
        Status: "Billable",
      });
    });

    await test.step("The API holds two billable items of the definition", async () => {
      const items = await listChargeItems(facilityId, account.id);
      expect(items).toHaveLength(2);
      expect(items.map((item) => item.status)).toEqual([
        "billable",
        "billable",
      ]);
      expect(items.map((item) => item.title)).toEqual([
        consult.title,
        consult.title,
      ]);
      expect(items.map((item) => Number(item.quantity)).sort()).toEqual([1, 2]);
      expect(items.map((item) => item.charge_item_definition?.slug)).toEqual([
        consult.slug,
        consult.slug,
      ]);
    });
  });

  test("Add Items stays disabled without a definition and Cancel adds nothing", async ({
    page,
  }) => {
    const definition = await createChargeItemDefinition(facilityId, {
      title: `E2E Cancelled pick ${faker.string.alphanumeric(8)}`,
      amount: "60",
    });
    const { account } = await seedPatientAccount(facilityId, "Charge Add");
    const panel = await gotoAccountTab(
      page,
      facilityId,
      account.id,
      "charge_items",
    );
    const sheet = page.getByRole("dialog", { name: "Add Charge Items" });
    const addItems = sheet.getByRole("button", { name: /^Add Items/ });

    await test.step("Add Items is disabled until a definition is picked", async () => {
      await panel.getByRole("button", { name: "Add Charge Items" }).click();
      await expect(addItems).toBeDisabled();
      await searchAndPickDefinition(page, sheet, definition.title);
      await expect(addItems).toBeEnabled();
    });

    await test.step("Removing the only item disables Add Items again", async () => {
      await chargeItemRow(sheet, definition.title)
        .getByRole("button")
        .last()
        .click();
      await expect(sheet.getByText("Selected items")).toBeHidden();
      await expect(addItems).toBeDisabled();
    });

    await test.step("Cancel closes the sheet and adds nothing", async () => {
      await searchAndPickDefinition(page, sheet, definition.title);
      await sheet.getByRole("button", { name: /^Cancel/ }).click();
      await expect(sheet).toBeHidden();
      await expect(panel.getByText("No charge items found")).toBeVisible();
      expect(await listChargeItems(facilityId, account.id)).toHaveLength(0);
    });
  });

  for (const closed of [
    { label: "inactive", status: "inactive", billing_status: "open" },
    {
      label: "billing-closed",
      status: "active",
      billing_status: "closed_completed",
    },
  ]) {
    test(`an ${closed.label} account offers no way to add charge items`, async ({
      page,
    }) => {
      const { account } = await seedPatientAccount(facilityId, "Charge Add", {
        status: closed.status,
        billing_status: closed.billing_status,
      });
      const panel = await gotoAccountTab(
        page,
        facilityId,
        account.id,
        "charge_items",
      );

      await test.step("Neither the tab nor the header offers to add or bill", async () => {
        // The toolbar has loaded once Print Charge Items shows.
        await expect(
          panel.getByRole("link", { name: /Print Charge Items/ }),
        ).toBeVisible();
        await expect(
          panel.getByRole("button", { name: "Quick Add", exact: true }),
        ).toHaveCount(0);
        await expect(
          panel.getByRole("button", { name: /Add Charge Items/ }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: /Advance\/Receipt/ }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("link", { name: /Create Invoice/ }),
        ).toHaveCount(0);
      });
    });
  }
});
