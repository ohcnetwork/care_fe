import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { accountField, gotoWithFormsReady } from "tests/helper/accounts";
import { apiList } from "tests/helper/api";
import {
  createAccount,
  getAccount,
  type AccountRead,
} from "tests/helper/billing";
import { gotoAccountTab } from "tests/helper/chargeItems";
import { createTestEncounter } from "tests/helper/encounter";
import { createTestPatient } from "tests/helper/patient";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * The Account card of the encounter overview: making the encounter the
 * account's primary encounter, and the Account panel.
 * Docs: flows/billing/account/link-encounter-to-account.mdx.
 */

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

/** A new patient with an in-progress encounter at the facility. */
async function seedEncounter(prefix: string) {
  const patientId = await createTestPatient(prefix);
  const encounterId = await createTestEncounter(facilityId, patientId);
  return { patientId, encounterId };
}

async function openEncounter(
  page: Page,
  patientId: string,
  encounterId: string,
) {
  // The Account panel's Create Account form resets when the extension
  // schemas arrive, so let them load first.
  await gotoWithFormsReady(
    page,
    `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/updates`,
    () => expect(accountCard(page)).toBeVisible(),
  );
}

/** The Account card in the encounter summary panel. */
function accountCard(page: Page): Locator {
  return page
    .getByText("Account:", { exact: true })
    .filter({ visible: true })
    .locator("xpath=../..");
}

/** The pencil of the Account card, which opens the Account panel. */
function accountPanelTrigger(page: Page): Locator {
  return accountCard(page).getByRole("button").first();
}

/** The account box of the card: red until the encounter is the primary one. */
function accountBox(card: Locator, accountName: string): Locator {
  return card
    .getByRole("link", { name: new RegExp(accountName) })
    .locator("xpath=./div");
}

const accountPanel = (page: Page) =>
  page.getByRole("dialog").filter({
    has: page.getByRole("heading", { name: /^Account/ }),
  });

test.describe("Encounter account card", () => {
  test("assigns this encounter as the account's primary encounter", async ({
    page,
  }) => {
    const { patientId, encounterId } = await seedEncounter("Encounter account");
    const account = await createAccount(facilityId, patientId, {
      name: `E2E Encounter account ${faker.string.alphanumeric(8)}`,
    });

    await openEncounter(page, patientId, encounterId);
    const card = accountCard(page);
    const assign = card.getByRole("button", { name: "Assign This Encounter" });

    await test.step("The card shows the open account, not yet linked", async () => {
      await expect(card).toContainText(account.name);
      await expect(card.getByText("Open", { exact: true })).toBeVisible();
      await expect(accountBox(card, account.name)).toHaveClass(/bg-red-100/);
      await expect(assign).toBeVisible();
    });

    await assign.click();
    await expectToast(
      page,
      "This encounter has been set as primary for the account.",
    );
    await expect(assign).toHaveCount(0);
    await expect(accountBox(card, account.name)).toHaveClass(/bg-green-100/);

    await test.step("The link stays after a reload", async () => {
      await page.reload();
      await expect(card).toContainText(account.name);
      await expect(assign).toHaveCount(0);
      expect(
        (await getAccount(facilityId, account.id)).primary_encounter?.id,
      ).toBe(encounterId);
    });

    await test.step("Selecting the account opens it, with the bed tab enabled", async () => {
      await card.getByRole("link", { name: new RegExp(account.name) }).click();
      await expect(accountField(page, "Account")).toHaveText(account.name);
      const panel = await gotoAccountTab(
        page,
        facilityId,
        account.id,
        "bed_charge_items",
      );
      await expect(
        panel.getByText("No locations", { exact: true }),
      ).toBeVisible();
      await expect(panel.getByText("No encounter associated")).toHaveCount(0);
    });
  });

  test("the Account panel shows the open account and opens it", async ({
    page,
  }) => {
    const { patientId, encounterId } = await seedEncounter(
      "Encounter account panel",
    );
    const account = await createAccount(facilityId, patientId, {
      name: `E2E Panel account ${faker.string.alphanumeric(8)}`,
    });
    const panel = accountPanel(page);

    await test.step("Open the encounter's Account panel", async () => {
      await openEncounter(page, patientId, encounterId);
      await expect(accountCard(page)).toContainText(account.name);
      await accountPanelTrigger(page).click();
    });

    await test.step("The panel shows the open account", async () => {
      await expect(
        panel.getByRole("heading", { name: account.name }),
      ).toBeVisible();
      await expect(panel.getByText("Account Details")).toBeVisible();
      await expect(panel.getByText("Account Summary")).toBeVisible();
    });

    await test.step("More details opens the account", async () => {
      await panel.getByRole("button", { name: "More details" }).click();
      await expect(page).toHaveURL(
        new RegExp(
          `/billing/account/${account.id}\\?encounterId=${encounterId}`,
        ),
      );
      await expect(accountField(page, "Account")).toHaveText(account.name);
    });
  });

  test("creates an account from the Account panel when the patient has none", async ({
    page,
  }) => {
    const { patientId, encounterId } = await seedEncounter(
      "Encounter new account",
    );
    const name = `E2E Panel created ${faker.string.alphanumeric(8)}`;

    await openEncounter(page, patientId, encounterId);
    const card = accountCard(page);
    await expect(card).toContainText("No account found");
    await expect(
      card.getByRole("button", { name: "Assign This Encounter" }),
    ).toHaveCount(0);

    await accountPanelTrigger(page).click();
    const panel = accountPanel(page);
    await expect(panel.getByText("No active account found")).toBeVisible();
    await panel.getByRole("button", { name: "Create Account" }).click();

    const sheet = page.getByRole("dialog", { name: "Create Account" });
    await sheet.getByRole("textbox", { name: "Name *" }).fill(name);
    await sheet.getByRole("button", { name: "Create", exact: true }).click();
    await expect(sheet).toBeHidden();

    await test.step("The panel shows the new account", async () => {
      await expect(panel.getByRole("heading", { name })).toBeVisible();
      await expect(
        panel.getByRole("button", { name: "More details" }),
      ).toBeVisible();
    });

    await test.step("The card lists it, not yet linked to the encounter", async () => {
      await page.reload();
      await expect(card).toContainText(name);
      await expect(card.getByText("Open", { exact: true })).toBeVisible();
      await expect(
        card.getByRole("button", { name: "Assign This Encounter" }),
      ).toBeVisible();
    });

    const accounts = await apiList<AccountRead>(
      `/api/v1/facility/${facilityId}/account/?patient=${patientId}`,
    );
    expect(accounts.map((account) => account.name)).toEqual([name]);
    expect(accounts[0].status).toBe("active");
    expect(accounts[0].billing_status).toBe("open");
  });
});

test.describe("Encounter account card without Can Create Account", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("a nurse sees no Create Account in the Account panel", async ({
    page,
  }) => {
    const { patientId, encounterId } = await seedEncounter(
      "Encounter account nurse",
    );

    await test.step("Open the encounter's Account panel", async () => {
      await openEncounter(page, patientId, encounterId);
      await expect(accountCard(page)).toContainText("No account found");
      await accountPanelTrigger(page).click();
    });

    await test.step("The panel offers no Create Account", async () => {
      const panel = accountPanel(page);
      await expect(panel.getByText("No active account found")).toBeVisible();
      await expect(
        panel.getByRole("button", { name: "Create Account" }),
      ).toHaveCount(0);
    });
  });

  test("a nurse sees Assign This Encounter but cannot save it", async ({
    page,
  }) => {
    const { patientId, encounterId } = await seedEncounter(
      "Encounter account nurse assign",
    );
    const account = await createAccount(facilityId, patientId, {
      name: `E2E Nurse encounter account ${faker.string.alphanumeric(8)}`,
    });

    const card = accountCard(page);
    const assign = card.getByRole("button", { name: "Assign This Encounter" });

    await test.step("Assign This Encounter is refused", async () => {
      await openEncounter(page, patientId, encounterId);
      await assign.click();
      await expectToast(page, "You are not authorized to update accounts");
    });

    await test.step("After a reload the account is still not linked", async () => {
      await page.reload();
      await expect(card).toContainText(account.name);
      await expect(assign).toBeVisible();
      expect(
        (await getAccount(facilityId, account.id)).primary_encounter?.id,
      ).toBeUndefined();
    });
  });
});
