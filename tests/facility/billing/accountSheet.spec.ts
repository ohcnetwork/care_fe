import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";

import {
  accountBillingActions,
  accountEditButton,
  accountField,
  accountMoreOptions,
  billingStep,
  gotoWithFormsReady,
  openAccountPage,
} from "tests/helper/accounts";
import {
  createAccount,
  getAccount,
  setPrimaryEncounter,
} from "tests/helper/billing";
import { createTestEncounter } from "tests/helper/encounter";
import { createTestPatient } from "tests/helper/patient";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Editing an account from the account page.
 * Docs: flows/billing/account/edit-account.mdx.
 */

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

const editSheet = (page: Page) =>
  page.getByRole("dialog", { name: "Edit Account" });

const accountName = (label: string) =>
  `E2E ${label} ${faker.string.alphanumeric(8)}`;

/** Picks an option of a select in the Edit Account sheet. */
async function choose(page: Page, field: string, option: string | RegExp) {
  await editSheet(page)
    .getByRole("combobox", { name: field, exact: true })
    .click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

test("shows translated closed billing statuses without offering them as new choices", async ({
  page,
}) => {
  const statuses = [
    ["closed_baddebt", "Closed Bad Debt"],
    ["closed_voided", "Closed Voided"],
    ["closed_completed", "Closed Completed"],
    ["closed_combined", "Closed Combined"],
  ];

  // A patient of its own: accounts left on the fixture patient pile up.
  const patientId = await createTestPatient("Account closed statuses");
  for (const [status, label] of statuses) {
    await test.step(`${label} shows, but is not offered`, async () => {
      const account = await createAccount(facilityId, patientId, {
        name: `Account editor ${faker.string.alphanumeric(12)}`,
        billing_status: status,
      });
      await page.goto(`/facility/${facilityId}/billing/account/${account.id}`);
      await page.getByRole("button", { name: /^Edit(?:\s|$)/ }).click();

      const billingStatus = page.getByRole("combobox", {
        name: "Billing Status",
        exact: true,
      });
      await expect(billingStatus).toHaveText(label);
      await billingStatus.click();
      await expect(
        page.getByRole("option", { name: label, exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("option", { name: "Open", exact: true }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
    });
  }
});

test("saves the name and description", async ({ page }) => {
  const patientId = await createTestPatient("Account edit");
  const account = await createAccount(facilityId, patientId, {
    name: accountName("Account to rename"),
  });
  const newName = accountName("Renamed account");
  const description = faker.lorem.sentence();

  await openAccountPage(page, facilityId, account);
  await page.keyboard.press("e");
  const sheet = editSheet(page);
  const name = sheet.getByRole("textbox", { name: "Name *" });
  const update = sheet.getByRole("button", { name: "Update", exact: true });

  await test.step("The sheet opens with the account and Update disabled", async () => {
    await expect(name).toHaveValue(account.name);
    await expect(
      sheet.getByRole("combobox", { name: "Status *", exact: true }),
    ).toHaveText("Active");
    await expect(
      sheet.getByRole("combobox", { name: "Billing Status", exact: true }),
    ).toHaveText("Open");
    await expect(update).toBeDisabled();
  });

  await test.step("Change the name and description and update", async () => {
    await name.fill(newName);
    await sheet.getByRole("textbox", { name: "Description" }).fill(description);
    await expect(update).toBeEnabled();
    await update.click();
  });

  await test.step("Care saves without a message and shows the new name", async () => {
    await expect(sheet).toBeHidden();
    await expect(accountField(page, "Account")).toHaveText(newName);
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
    await page.reload();
    await expect(accountField(page, "Account")).toHaveText(newName);
    await accountEditButton(page).click();
    await expect(name).toHaveValue(newName);
    await expect(
      sheet.getByRole("textbox", { name: "Description" }),
    ).toHaveValue(description);
  });

  await test.step("The account is saved", async () => {
    const saved = await getAccount(facilityId, account.id);
    expect(saved).toMatchObject({
      name: newName,
      description,
      status: "active",
      billing_status: "open",
    });
  });
});

test("reopens a closed account as active and open", async ({ page }) => {
  const patientId = await createTestPatient("Account reopen");
  const account = await createAccount(facilityId, patientId, {
    name: accountName("Closed account"),
    status: "inactive",
    billing_status: "closed_completed",
  });
  const { settleClose, createInvoice, advanceReceipt } =
    accountBillingActions(page);

  await openAccountPage(page, facilityId, account);

  await test.step("A closed account offers no billing actions", async () => {
    await expect(accountField(page, "Status")).toHaveText("Inactive");
    await expect(settleClose).toHaveCount(0);
    await expect(accountMoreOptions(page)).toHaveCount(0);
  });

  await test.step("Edit sets it Active and Open", async () => {
    // Edit shows whatever the status of the account.
    await accountEditButton(page).click();
    await choose(page, "Status *", "Active");
    await choose(page, "Billing Status", "Open");
    await editSheet(page)
      .getByRole("button", { name: "Update", exact: true })
      .click();
    await expect(editSheet(page)).toBeHidden();
  });

  await test.step("The account is Active and Open again", async () => {
    await expect(accountField(page, "Status")).toHaveText("Active");
    await expect(billingStep(page, "Open")).toHaveText(/Open/);
    await expect(billingStep(page, "Care Completed")).toBeEnabled();
    await expect(settleClose).toBeVisible();
    await expect(createInvoice).toBeVisible();
    await expect(advanceReceipt).toBeVisible();
    await expect(accountMoreOptions(page)).toBeVisible();
  });

  await test.step("The account is saved as Active and Open", async () => {
    const saved = await getAccount(facilityId, account.id);
    expect(saved.status).toBe("active");
    expect(saved.billing_status).toBe("open");
  });
});

test("refuses reopening while the patient has another open account", async ({
  page,
}) => {
  const patientId = await createTestPatient("Account reopen refused");
  await createAccount(facilityId, patientId, {
    name: accountName("Open account"),
  });
  const closed = await createAccount(facilityId, patientId, {
    name: accountName("Closed account"),
    status: "inactive",
    billing_status: "closed_completed",
  });

  await openAccountPage(page, facilityId, closed);

  await test.step("Edit sets it Active and Open", async () => {
    await accountEditButton(page).click();
    await choose(page, "Status *", "Active");
    await choose(page, "Billing Status", "Open");
    await editSheet(page)
      .getByRole("button", { name: "Update", exact: true })
      .click();
    await expectToast(page, "Active account already exists for this patient");
  });

  await test.step("The account stays closed", async () => {
    await expect(editSheet(page)).toBeVisible();
    await page.reload();
    await expect(accountField(page, "Status")).toHaveText("Inactive");
    const saved = await getAccount(facilityId, closed.id);
    expect(saved.status).toBe("inactive");
    expect(saved.billing_status).toBe("closed_completed");
  });
});

test("sets a primary encounter, which enables the Bed Charge Items tab", async ({
  page,
}) => {
  const patientId = await createTestPatient("Account primary encounter");
  const encounterStart = new Date().toISOString();
  const encounterId = await createTestEncounter(facilityId, patientId, {
    period: { start: encounterStart },
  });
  const account = await createAccount(facilityId, patientId, {
    name: accountName("Encounter account"),
  });

  const panel = page.getByRole("tabpanel", { name: "Bed Charge Items" });
  await gotoWithFormsReady(
    page,
    `/facility/${facilityId}/billing/account/${account.id}/bed_charge_items`,
    () => expect(panel.getByText("No encounter associated")).toBeVisible(),
  );

  await test.step("Pick the encounter as the primary encounter", async () => {
    await accountEditButton(page).click();
    const primaryEncounter = editSheet(page).getByRole("combobox", {
      name: "Primary Encounter",
    });
    await expect(primaryEncounter).toHaveText("Select primary encounter");
    await primaryEncounter.click();
    // Each choice shows the encounter class, status and start date.
    const choice = page.getByRole("option", {
      name: new RegExp(
        ` - In Progress \\(${new Date(encounterStart).toLocaleDateString("en-IN")}\\)$`,
      ),
    });
    await expect(choice).toHaveCount(1);
    await choice.click();
    await editSheet(page)
      .getByRole("button", { name: "Update", exact: true })
      .click();
    await expect(editSheet(page)).toBeHidden();
  });

  await test.step("The Bed Charge Items tab shows the encounter's beds", async () => {
    await expect(panel.getByText("No encounter associated")).toHaveCount(0);
    // The encounter has no bed stays yet.
    await expect(
      panel.getByText("No locations", { exact: true }),
    ).toBeVisible();
    expect(
      (await getAccount(facilityId, account.id)).primary_encounter?.id,
    ).toBe(encounterId);
  });
});

test("refuses an encounter that is another account's primary encounter", async ({
  page,
}) => {
  const patientId = await createTestPatient("Account encounter taken");
  const encounterId = await createTestEncounter(facilityId, patientId);
  const closed = await createAccount(facilityId, patientId, {
    name: accountName("Closed account"),
    status: "inactive",
    billing_status: "closed_completed",
  });
  await setPrimaryEncounter(facilityId, closed.id, encounterId);
  const account = await createAccount(facilityId, patientId, {
    name: accountName("Open account"),
  });

  await openAccountPage(page, facilityId, account);

  await test.step("Pick the other account's encounter", async () => {
    await accountEditButton(page).click();
    await editSheet(page)
      .getByRole("combobox", { name: "Primary Encounter" })
      .click();
    await page.getByRole("option", { name: / - In Progress / }).click();
    await editSheet(page)
      .getByRole("button", { name: "Update", exact: true })
      .click();
    await expectToast(page, "Encounter is already associated with an account");
  });

  await test.step("Neither account changes", async () => {
    await expect(editSheet(page)).toBeVisible();
    expect(
      (await getAccount(facilityId, account.id)).primary_encounter?.id,
    ).toBe(undefined);
    expect(
      (await getAccount(facilityId, closed.id)).primary_encounter?.id,
    ).toBe(encounterId);
  });
});

test.fixme("names the encounter class in the Primary Encounter choices", async ({
  page,
}) => {
  // Expected "Ambulatory - In Progress (…)", the label the rest of the app
  // shows; the choice reads "amb - In Progress (…)" because the sheet
  // translates the raw class (src/pages/Facility/billing/account/AccountSheet.tsx:363).
  const patientId = await createTestPatient("Account encounter class");
  await createTestEncounter(facilityId, patientId);
  const account = await createAccount(facilityId, patientId, {
    name: accountName("Encounter class account"),
  });
  await openAccountPage(page, facilityId, account);
  await accountEditButton(page).click();
  await editSheet(page)
    .getByRole("combobox", { name: "Primary Encounter" })
    .click();
  await expect(
    page.getByRole("option", { name: /^Ambulatory - In Progress \(/ }),
  ).toBeVisible();
});
