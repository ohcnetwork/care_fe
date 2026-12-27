import { faker } from "@faker-js/faker";
import {
  accountDate,
  accountField,
  accountListRow,
  gotoWithFormsReady,
} from "tests/helper/accounts";
import { apiList, apiRequest } from "tests/helper/api";
import { createAccount, type AccountRead } from "tests/helper/billing";
import { createTestEncounter } from "tests/helper/encounter";
import { getFieldErrorMessage } from "tests/helper/error";
import { createTestPatient } from "tests/helper/patient";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";
import { expect, test, type Page } from "tests/test";

/**
 * Creating an account from the patient's Accounts tab.
 * Docs: flows/billing/account/create-account.mdx.
 */

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

const patientAccountsUrl = (patientId: string) =>
  `/facility/${facilityId}/patient/${patientId}/accounts`;

/**
 * Opens the patient's Accounts tab and waits until its Create Account form is
 * ready (it resets when the extension schemas arrive).
 */
async function openPatientAccounts(page: Page, patientId: string) {
  await gotoWithFormsReady(page, patientAccountsUrl(patientId), () =>
    expect(page.getByRole("button", { name: "Create Account" })).toBeVisible(),
  );
}

const createSheet = (page: Page) =>
  page.getByRole("dialog", { name: "Create Account" });

function listPatientAccounts(patientId: string) {
  return apiList<AccountRead>(
    `/api/v1/facility/${facilityId}/account/?patient=${patientId}&limit=100`,
  );
}

test.describe("Account create", () => {
  test("should reject whitespace-only input in required text fields", async ({
    page,
  }) => {
    await openPatientAccounts(page, getPatientId());
    const sheet = createSheet(page);
    const nameField = sheet.getByRole("textbox", { name: "Name *" });

    await test.step("Submit a name of only spaces", async () => {
      await page.getByRole("button", { name: "Create Account" }).click();
      await nameField.fill("   ");
      await sheet.getByRole("button", { name: "Create", exact: true }).click();
    });

    await test.step("The name is required", async () => {
      const errorMessage = getFieldErrorMessage(nameField);
      await expect(errorMessage).toBeVisible();
      await expect(errorMessage).toHaveText("Name is required");
    });
  });

  test("creates an active open account from the patient's Accounts tab", async ({
    page,
  }) => {
    const patientId = await createTestPatient("Account create");
    const name = `E2E Account ${faker.string.alphanumeric(8)}`;
    const description = faker.lorem.sentence();

    await openPatientAccounts(page, patientId);
    await expect(page.getByText("No accounts found")).toBeVisible();
    await page.getByRole("button", { name: "Create Account" }).click();

    const sheet = createSheet(page);
    const create = sheet.getByRole("button", { name: "Create", exact: true });

    await test.step("Create stays disabled until a field changes", async () => {
      await expect(sheet.getByRole("textbox", { name: "Name *" })).toHaveValue(
        "",
      );
      await expect(create).toBeDisabled();
    });

    await test.step("New accounts default to Active and Open", async () => {
      await expect(
        sheet.getByRole("combobox", { name: "Status *", exact: true }),
      ).toHaveText("Active");
      await expect(
        sheet.getByRole("combobox", { name: "Billing Status", exact: true }),
      ).toHaveText("Open");
      // The primary encounter is set when editing an account, not here.
      await expect(
        sheet.getByRole("combobox", { name: "Primary Encounter" }),
      ).toHaveCount(0);
    });

    await test.step("Fill the name and description and create", async () => {
      await sheet.getByRole("textbox", { name: "Name *" }).fill(name);
      await sheet
        .getByRole("textbox", { name: "Description" })
        .fill(description);
      await expect(create).toBeEnabled();
      await create.click();
    });

    let startDate = "";

    await test.step("The sheet closes without a message and lists the account", async () => {
      await expect(sheet).toBeHidden();
      const [saved] = await listPatientAccounts(patientId);
      startDate = accountDate(saved.service_period.start!);
      const row = accountListRow(page, name);
      await expect(row).toBeVisible();
      await expect(row.getByText("Active", { exact: true })).toBeVisible();
      await expect(
        row.getByText("Open", { exact: true }).filter({ visible: true }),
      ).toBeVisible();
      await expect(row).toContainText(startDate);
      await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
    });

    await test.step("Go to account opens it on the Invoices tab", async () => {
      await accountListRow(page, name)
        .getByRole("link", { name: "Go to account" })
        .click();
      await expect(accountField(page, "Account")).toHaveText(name);
      await expect(page.getByRole("tab", { name: "Invoices" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(accountField(page, "Status")).toHaveText("Active");
      await expect(accountField(page, "Start date")).toHaveText(startDate);
      await expect(accountField(page, "End date")).toHaveText("Ongoing");
    });

    await test.step("The patient has only the new active open account", async () => {
      const accounts = await listPatientAccounts(patientId);
      expect(accounts).toHaveLength(1);
      expect(accounts[0]).toMatchObject({
        name,
        description,
        status: "active",
        billing_status: "open",
      });
    });
  });

  test("refuses a second active open account for the patient", async ({
    page,
  }) => {
    const patientId = await createTestPatient("Account create twice");
    const existing = await createAccount(facilityId, patientId, {
      name: `E2E Open account ${faker.string.alphanumeric(8)}`,
    });
    const duplicate = `E2E Second account ${faker.string.alphanumeric(8)}`;

    await openPatientAccounts(page, patientId);
    await expect(accountListRow(page, existing.name)).toBeVisible();
    const sheet = createSheet(page);

    await test.step("Create a second account", async () => {
      await page.getByRole("button", { name: "Create Account" }).click();
      await sheet.getByRole("textbox", { name: "Name *" }).fill(duplicate);
      await sheet.getByRole("button", { name: "Create", exact: true }).click();
      await expectToast(page, "Active account already exists for this patient");
    });

    await test.step("The sheet keeps the entry and nothing is added", async () => {
      await expect(sheet).toBeVisible();
      await expect(sheet.getByRole("textbox", { name: "Name *" })).toHaveValue(
        duplicate,
      );
      await sheet.getByRole("button", { name: "Close", exact: true }).click();
      await expect(sheet).toBeHidden();
      await expect(page.getByRole("row")).toHaveCount(2);
      await expect(accountListRow(page, duplicate)).toHaveCount(0);
      expect(
        (await listPatientAccounts(patientId)).map(({ id }) => id),
      ).toEqual([existing.id]);
    });
  });

  test("the facility's account list offers no Create Account", async ({
    page,
  }) => {
    const patientId = await createTestPatient("Account list create");
    const account = await createAccount(facilityId, patientId, {
      name: `E2E Listed account ${faker.string.alphanumeric(8)}`,
    });
    const { name: patientName } = await apiRequest<{ name: string }>(
      "GET",
      `/api/v1/patient/${patientId}/`,
    );
    const params = new URLSearchParams({
      patient_filter: patientId,
      patient_name: patientName,
    });

    await test.step("The list shows the account without Create Account", async () => {
      await page.goto(`/facility/${facilityId}/billing/account?${params}`);
      await expect(accountListRow(page, account.name)).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Create Account" }),
      ).toHaveCount(0);
    });
  });
});

test.describe("Account create without Can Create Account", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("a nurse sees the patient's accounts but no Create Account", async ({
    page,
  }) => {
    const patientId = await createTestPatient("Account create nurse");
    // An encounter at the facility gives the nurse access to the patient.
    await createTestEncounter(facilityId, patientId);
    const account = await createAccount(facilityId, patientId, {
      name: `E2E Nurse account ${faker.string.alphanumeric(8)}`,
    });

    await test.step("The Accounts tab lists the account without Create Account", async () => {
      await page.goto(patientAccountsUrl(patientId));
      await expect(accountListRow(page, account.name)).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Create Account" }),
      ).toHaveCount(0);
    });
  });
});
