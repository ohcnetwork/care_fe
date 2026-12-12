import { faker } from "@faker-js/faker";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import {
  createAccount,
  createChargeItem,
  createInvoice,
  createPayment,
  withoutFacilityPermissions,
} from "tests/helper/billing";
import {
  departmentCards,
  selectFirstAvailableDepartment,
} from "tests/helper/departmentSelect";
import { createLocationHierarchy } from "tests/helper/locations";
import { createTestPatient } from "tests/helper/patient";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// The admission page (src/pages/Patient/PatientAdmission.tsx), opened from
// patient home, keeps every answer locally and saves on submit: one batch
// closes or creates accounts and creates the encounter, a second one assigns
// the bed, the care team and the account's primary encounter.

interface Account {
  id: string;
  name: string;
  status: string;
  billing_status: string;
  service_period: { start?: string; end?: string };
  primary_encounter?: { id: string };
}

interface Encounter {
  priority: string;
  care_team: { member: { username: string }; role: { display: string } }[];
  period: { start?: string };
  hospitalization?: {
    re_admission?: boolean;
    admit_source?: string;
    diet_preference?: string;
  };
}

const CARE_TEAM_USER = "care-doctor";
const CARE_TEAM_ROLE = "Primary healthcare service";

const panel = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });

const sheet = (page: Page, name: string) =>
  page.getByRole("dialog", { name, exact: true });

const accountChoice = (page: Page, title: string) =>
  panel(page, "Account").getByRole("radio", {
    name: new RegExp(`^${title}`),
  });

const admitButton = (page: Page) =>
  page.getByRole("button", { name: "Admit Patient", exact: true });

/**
 * Opens patient home the way a patient search does: with the patient's phone
 * number, year of birth and the start of the id, which patient home verifies.
 * Unlike the patient page, this works for users outside the patient's
 * organizations, such as the facility admin.
 */
async function openPatientHome(
  page: Page,
  facilityId: string,
  patientId: string,
) {
  const response = await fetch(`${apiBaseUrl()}/api/v1/patient/${patientId}/`, {
    headers: adminApiHeaders(),
  });
  expect(response.ok).toBe(true);
  const patient = (await response.json()) as {
    phone_number: string;
    date_of_birth: string;
  };
  const search = new URLSearchParams({
    phone_number: patient.phone_number,
    year_of_birth: patient.date_of_birth.slice(0, 4),
    partial_id: patientId.slice(0, 5),
  });
  await page.goto(`/facility/${facilityId}/patients/home?${search}`);
  await expect(
    page.getByRole("button", { name: "Create Encounter" }),
  ).toBeVisible();
}

// Its name ends with the title: the shortcut badge ("I") comes first.
const admissionButton = (page: Page) =>
  page.getByRole("button", { name: /Admission$/ });

async function openAdmission(
  page: Page,
  { preselectsDepartment = true }: { preselectsDepartment?: boolean } = {},
) {
  await admissionButton(page).click();
  await expect(page).toHaveURL(/\/patients\/admission\?/);
  await expect(
    page.getByRole("heading", { name: "Admit Patient", exact: true }),
  ).toBeVisible();
  // The department picker starts with the user's preferred department, or
  // their only one.
  if (preselectsDepartment) {
    await expect(
      departmentCards(panel(page, "Departments and Teams")).first(),
    ).toBeVisible();
  }
  await expect(accountChoice(page, "System Default")).toBeVisible();
}

/** Submits and returns the id of the encounter the page redirects to. */
async function admit(page: Page) {
  // The backend creates one encounter at a time per facility and rejects the
  // others with "try again" (rolling the batch back), which specs running in
  // parallel meet. The page keeps its answers, so submit again like a user.
  for (let attempt = 1; ; attempt++) {
    const response = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname === "/api/v1/batch_requests/",
    );
    await admitButton(page).click();
    const firstBatch = await response;
    if (
      firstBatch.ok() ||
      attempt === 5 ||
      !(await firstBatch.text()).includes("try again after a while")
    ) {
      break;
    }
    await expect(admitButton(page)).toBeEnabled();
  }
  await expect(page).toHaveURL(/\/encounter\/[0-9a-f-]+\/updates/);
  return page.url().match(/\/encounter\/([0-9a-f-]+)\/updates/)![1];
}

async function listAccounts(
  request: APIRequestContext,
  facilityId: string,
  patientId: string,
): Promise<Account[]> {
  const response = await request.get(
    `${apiBaseUrl()}/api/v1/facility/${facilityId}/account/?patient=${patientId}&limit=50`,
    { headers: adminApiHeaders() },
  );
  expect(response.ok()).toBe(true);
  return ((await response.json()) as { results: Account[] }).results;
}

async function getAccount(
  request: APIRequestContext,
  facilityId: string,
  accountId: string,
): Promise<Account> {
  const response = await request.get(
    `${apiBaseUrl()}/api/v1/facility/${facilityId}/account/${accountId}/`,
    { headers: adminApiHeaders() },
  );
  expect(response.ok()).toBe(true);
  return (await response.json()) as Account;
}

async function getEncounter(
  request: APIRequestContext,
  encounterId: string,
): Promise<Encounter> {
  const response = await request.get(
    `${apiBaseUrl()}/api/v1/encounter/${encounterId}/`,
    { headers: adminApiHeaders() },
  );
  expect(response.ok()).toBe(true);
  return (await response.json()) as Encounter;
}

/** Picks `option` in the select of the admission row named `row`. */
async function selectInRow(page: Page, row: string, option: string) {
  await panel(page, row).getByRole("combobox").click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

/** An open account with an invoice for `invoiced` and the given payment. */
async function createAccountWithDues(
  facilityId: string,
  patientId: string,
  { invoiced, paid }: { invoiced: string; paid?: string },
) {
  const account = await createAccount(facilityId, patientId, {
    name: `Admission Account ${faker.string.alphanumeric(8)}`,
  });
  const chargeItem = await createChargeItem(facilityId, {
    patientId,
    accountId: account.id,
    title: `Admission Charge ${faker.string.alphanumeric(6)}`,
    amount: invoiced,
  });
  await createInvoice(facilityId, {
    accountId: account.id,
    chargeItemIds: [chargeItem.id],
  });
  if (paid) {
    await createPayment(facilityId, { accountId: account.id, amount: paid });
  }
  return account;
}

/** The encounter's account panel: the account whose primary encounter it is,
 * else the patient's open account. */
const encounterAccountPanel = (page: Page) =>
  page
    .getByText("Account:", { exact: true })
    .filter({ visible: true })
    .locator("xpath=../..");

/** The first copy of a text that is visible (the summary renders some twice). */
const visibleText = (page: Page, text: string) =>
  page.getByText(text).filter({ visible: true }).first();

test.describe("Patient admission", () => {
  let facilityId: string;
  let patientId: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    // A patient of its own: a facility allows one open account per patient
    // and caps the patient's active encounters.
    patientId = await createTestPatient("Admission Spec");
  });

  test("links the open account and saves the bed, care team, tag and re-admission", async ({
    page,
    request,
  }) => {
    const openAccount = await createAccount(facilityId, patientId, {
      name: `Admission Account ${faker.string.alphanumeric(8)}`,
    });
    const { wardBed } = await createLocationHierarchy(request, facilityId);
    const tagName = `Admission Tag ${faker.string.alphanumeric(8)}`;

    await test.step("Create an encounter tag", async () => {
      await page.goto(`/facility/${facilityId}/settings/tag_config`);
      await page.getByRole("button", { name: "Add tag config" }).click();
      await page.getByRole("textbox", { name: "Display name *" }).fill(tagName);
      await page.getByRole("combobox", { name: "Category" }).click();
      await page.getByRole("option", { name: "Admin" }).click();
      await page.getByRole("combobox", { name: "Resource" }).click();
      await page.getByRole("option", { name: "Encounter" }).click();
      await page.getByRole("button", { name: "Create tag config" }).click();
      await expectToast(page, "Tag Config created successfully");
    });

    await openPatientHome(page, facilityId, patientId);
    await openAdmission(page);

    await test.step("Keep Inpatient and mark a re-admission", async () => {
      const encounterType = panel(page, "Type of Encounter");
      await expect(
        encounterType.getByRole("radio", { name: /^Inpatient/ }),
      ).toBeChecked();
      const readmission = panel(page, "Is this a re-admission?");
      await expect(
        readmission.getByRole("radio", { name: "No", exact: true }),
      ).toBeChecked();
      await readmission
        .getByRole("radio", { name: "Yes", exact: true })
        .check();
    });

    // An hour ago, as when the desk records an admission after the fact.
    const admittedAt = new Date(Date.now() - 60 * 60 * 1000);
    admittedAt.setSeconds(0, 0);

    await test.step("Answer the admission details", async () => {
      const pad = (value: number) => String(value).padStart(2, "0");
      await panel(page, "Admission Time")
        .getByLabel("Admission Time")
        .fill(
          `${admittedAt.getFullYear()}-${pad(admittedAt.getMonth() + 1)}-${pad(admittedAt.getDate())}T${pad(admittedAt.getHours())}:${pad(admittedAt.getMinutes())}`,
        );
      await expect(panel(page, "Priority").getByRole("combobox")).toContainText(
        "Routine",
      );
      await selectInRow(page, "Priority", "Urgent");
      await selectInRow(
        page,
        "Admit Source",
        "From accident/emergency department",
      );
      await selectInRow(page, "Diet Preference", "Vegetarian");
    });

    await test.step("Add a care team member and their role", async () => {
      const careTeam = panel(page, "Care Team");
      await careTeam
        .getByRole("button", { name: "Add Care Team Members" })
        .click();
      await page
        .getByPlaceholder("Search staff or departments")
        .fill(CARE_TEAM_USER);
      await page.getByRole("option", { name: CARE_TEAM_USER }).first().click();
      // The same panel asks for the member's role next.
      await page.getByPlaceholder("Select Role").fill(CARE_TEAM_ROLE);
      await page
        .getByRole("option", { name: CARE_TEAM_ROLE, exact: true })
        .click();
      await page.keyboard.press("Escape");
      const member = careTeam
        .getByRole("listitem")
        .filter({ hasText: CARE_TEAM_ROLE });
      await expect(member).toBeVisible();
      // The first member is the primary one, as on the encounter.
      await expect(member.getByText("Primary", { exact: true })).toBeVisible();
    });

    await test.step("Pick a free bed in its sheet", async () => {
      await panel(page, "Bed")
        .getByRole("button", { name: "Select Bed" })
        .click();
      const bedSheet = sheet(page, "Select Bed");
      await bedSheet.getByPlaceholder("Search Location").fill(wardBed.name);
      await bedSheet.getByRole("radio", { name: wardBed.name }).click();
      await expect(
        bedSheet.getByText(`Selected bed: ${wardBed.name}`),
      ).toBeVisible();
      await bedSheet.getByRole("button", { name: "Done", exact: true }).click();
      await expect(bedSheet).toBeHidden();
      await expect(
        panel(page, "Bed").getByText(wardBed.name, { exact: true }),
      ).toBeVisible();
      await expect(
        panel(page, "Bed").getByRole("button", { name: "Change Bed" }),
      ).toBeVisible();
    });

    await test.step("Add the encounter tag", async () => {
      const tags = panel(page, "Encounter Tags");
      await tags.getByRole("button", { name: "Add Tags" }).click();
      await page.getByPlaceholder("Search tags").fill(tagName);
      await page.getByText(tagName, { exact: true }).click();
      await page.keyboard.press("Escape");
      await expect(tags.getByText(tagName, { exact: true })).toBeVisible();
    });

    await test.step("Link the open account", async () => {
      await accountChoice(page, "Use Open Account").check();
    });

    const encounterId = await admit(page);

    await test.step("The encounter shows every answer", async () => {
      await expectToast(page, "Patient admitted");
      await expect(
        page
          .getByRole("region", { name: "Encounter", exact: true })
          .getByText("Inpatient", { exact: true }),
      ).toBeVisible();
      await expect(visibleText(page, "Re-Admission")).toBeVisible();
      await expect(visibleText(page, wardBed.name)).toBeVisible();
      await expect(visibleText(page, tagName)).toBeVisible();
      await expect(visibleText(page, CARE_TEAM_ROLE)).toBeVisible();
      await expect(encounterAccountPanel(page)).toContainText(openAccount.name);
    });

    await test.step("The encounter saves the admission details", async () => {
      const encounter = await getEncounter(request, encounterId);
      expect(encounter.priority).toBe("urgent");
      expect(new Date(encounter.period.start ?? "").getTime()).toBe(
        admittedAt.getTime(),
      );
      expect(
        encounter.care_team.map(({ member, role }) => [
          member.username,
          role.display,
        ]),
      ).toEqual([[CARE_TEAM_USER, CARE_TEAM_ROLE]]);
      expect(encounter.hospitalization).toMatchObject({
        re_admission: true,
        admit_source: "emd",
        diet_preference: "vegetarian",
      });
    });

    await test.step("The open account now belongs to the admission", async () => {
      const account = await getAccount(request, facilityId, openAccount.id);
      expect(account.primary_encounter?.id).toBe(encounterId);
      expect(account.status).toBe("active");
      expect(account.billing_status).toBe("open");
    });

    await test.step("Back leaves the encounter for patient home", async () => {
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await expect(page).toHaveURL(/\/patients\/home\?/);
    });
  });

  test("shows the dues, billable charges and payments of each account", async ({
    page,
  }) => {
    // An earlier stay: invoiced, unpaid, and closed for care.
    const earlierAccount = await createAccountWithDues(facilityId, patientId, {
      invoiced: "400",
    });
    const closeResponse = await fetch(
      `${apiBaseUrl()}/api/v1/facility/${facilityId}/account/${earlierAccount.id}/`,
      {
        method: "PUT",
        headers: adminApiHeaders(),
        body: JSON.stringify({
          id: earlierAccount.id,
          name: earlierAccount.name,
          status: "active",
          billing_status: "carecomplete_notbilled",
          service_period: { start: new Date().toISOString() },
          patient: patientId,
          extensions: {},
        }),
      },
    );
    expect(closeResponse.ok).toBe(true);
    // The open account: ₹500 invoiced, ₹200 paid, ₹150 not invoiced yet.
    const openAccount = await createAccountWithDues(facilityId, patientId, {
      invoiced: "500",
    });
    await createChargeItem(facilityId, {
      patientId,
      accountId: openAccount.id,
      title: `Admission Charge ${faker.string.alphanumeric(6)}`,
      amount: "150",
    });
    // The payment also recalculates the account's billable total.
    await createPayment(facilityId, {
      accountId: openAccount.id,
      amount: "200",
    });

    await openPatientHome(page, facilityId, patientId);
    await openAdmission(page);
    const accountPanel = panel(page, "Account");

    await expect(accountPanel.getByRole("alert")).toContainText(
      "₹400.00 is still due on an earlier account of this patient.",
    );
    const openAccountRow = panel(page, "Open Account");
    await expect(openAccountRow).toContainText(openAccount.name);
    await expect(openAccountRow).toContainText(/Amount Due\s*₹300\.00/);
    await expect(openAccountRow).toContainText(/Billable\s*₹150\.00/);
    await expect(openAccountRow).toContainText(/Total Paid\s*₹200\.00/);
    const dueWarning = new RegExp(
      `The ₹300\\.00 due on ${openAccount.name} stays on that account`,
    );
    await accountChoice(page, "Create New Account").check();
    await expect(accountPanel).toContainText(dueWarning);
    // System default leaves the open account, and its dues, as they are.
    await accountChoice(page, "System Default").check();
    await expect(accountPanel).not.toContainText(dueWarning);
  });

  test("creates a new account and closes the open one", async ({
    page,
    request,
  }) => {
    const openAccount = await createAccount(facilityId, patientId, {
      name: `Admission Account ${faker.string.alphanumeric(8)}`,
    });

    await openPatientHome(page, facilityId, patientId);
    await openAdmission(page);
    await panel(page, "Type of Encounter")
      .getByRole("radio", { name: /^Observation/ })
      .click();

    await accountChoice(page, "Create New Account").check();
    await expect(panel(page, "Account")).toContainText(
      "Closes the open account and opens a new one.",
    );
    const encounterId = await admit(page);
    await expectToast(page, "Patient admitted");
    await expect(
      page
        .getByRole("region", { name: "Encounter", exact: true })
        .getByText("Observation", { exact: true }),
    ).toBeVisible();

    const accounts = await listAccounts(request, facilityId, patientId);
    expect(accounts).toHaveLength(2);
    const closed = accounts.find(({ id }) => id === openAccount.id)!;
    expect(closed.status).toBe("active");
    expect(closed.billing_status).toBe("carecomplete_notbilled");
    expect(closed.service_period.end).toBeTruthy();
    const created = accounts.find(({ id }) => id !== openAccount.id)!;
    expect(created.billing_status).toBe("open");
    expect(
      (await getAccount(request, facilityId, created.id)).primary_encounter?.id,
    ).toBe(encounterId);
    await expect(encounterAccountPanel(page)).toContainText(created.name);
  });

  test("creates the first account when the patient has none", async ({
    page,
    request,
  }) => {
    await openPatientHome(page, facilityId, patientId);
    await openAdmission(page);

    // Without an open account, only the two new-account choices remain, and
    // there are no dues to show.
    await expect(panel(page, "Account").getByRole("radio")).toHaveCount(2);
    await expect(panel(page, "Account").getByRole("alert")).toHaveCount(0);
    await expect(panel(page, "Open Account")).toHaveCount(0);
    await accountChoice(page, "Create New Account").check();
    await expect(panel(page, "Account")).toContainText(
      "Opens a new account for this admission.",
    );
    const encounterId = await admit(page);
    await expectToast(page, "Patient admitted");

    const accounts = await listAccounts(request, facilityId, patientId);
    expect(accounts).toHaveLength(1);
    expect(accounts[0].status).toBe("active");
    expect(accounts[0].billing_status).toBe("open");
    expect(
      (await getAccount(request, facilityId, accounts[0].id)).primary_encounter
        ?.id,
    ).toBe(encounterId);
    await expect(encounterAccountPanel(page)).toContainText(accounts[0].name);
  });

  test("system default leaves the open account as it is", async ({
    page,
    request,
  }) => {
    const openAccount = await createAccount(facilityId, patientId, {
      name: `Admission Account ${faker.string.alphanumeric(8)}`,
    });

    await openPatientHome(page, facilityId, patientId);
    await openAdmission(page);

    await accountChoice(page, "System Default").check();
    await admit(page);
    await expectToast(page, "Patient admitted");

    const accounts = await listAccounts(request, facilityId, patientId);
    expect(accounts.map(({ id }) => id)).toEqual([openAccount.id]);
    expect(accounts[0].status).toBe("active");
    expect(accounts[0].billing_status).toBe("open");
    expect(accounts[0].service_period.end).toBeFalsy();
    expect(
      (await getAccount(request, facilityId, openAccount.id)).primary_encounter,
    ).toBeFalsy();
    // Without a primary encounter, the encounter uses the open account.
    await expect(encounterAccountPanel(page)).toContainText(openAccount.name);
  });

  test("system default without an open account creates only the encounter", async ({
    page,
    request,
  }) => {
    await openPatientHome(page, facilityId, patientId);
    await openAdmission(page);

    await accountChoice(page, "System Default").check();
    await admit(page);
    await expectToast(page, "Patient admitted");

    expect(await listAccounts(request, facilityId, patientId)).toHaveLength(0);
    await expect(encounterAccountPanel(page)).toContainText("No account found");
  });

  test("an admission time on an earlier day shows a warning but still admits", async ({
    page,
  }) => {
    await openPatientHome(page, facilityId, patientId);
    await openAdmission(page);

    const admissionTime = panel(page, "Admission Time").getByLabel(
      "Admission Time",
    );
    const pastDate = panel(page, "Admission Time").getByText(
      "This date is in the past",
    );
    await expect(pastDate).toHaveCount(0);

    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const pad = (value: number) => String(value).padStart(2, "0");
    await admissionTime.fill(
      `${yesterday.getFullYear()}-${pad(yesterday.getMonth() + 1)}-${pad(yesterday.getDate())}T${pad(yesterday.getHours())}:${pad(yesterday.getMinutes())}`,
    );
    await expect(pastDate).toBeVisible();
    await expect(admissionTime).toHaveAccessibleDescription(
      "This date is in the past",
    );

    await accountChoice(page, "System Default").check();
    await admit(page);
    await expectToast(page, "Patient admitted");
  });

  test("warns before admitting a patient who is already admitted", async ({
    page,
  }) => {
    await openPatientHome(page, facilityId, patientId);
    await openAdmission(page);
    await accountChoice(page, "System Default").check();
    await admit(page);
    await expectToast(page, "Patient admitted");

    // Patient home knows the inpatient encounter from its encounter list.
    await openPatientHome(page, facilityId, patientId);
    const admission = admissionButton(page);
    const warning = page.getByRole("alertdialog", {
      name: /patient is already admitted/i,
    });

    await test.step("Cancel stays on patient home", async () => {
      await admission.click();
      await expect(warning).toContainText(
        "This patient has an active inpatient encounter in this facility",
      );
      await expect(
        warning.getByRole("button", { name: "View Encounter" }),
      ).toBeVisible();
      await warning.getByRole("button", { name: "Cancel" }).click();
      await expect(warning).toBeHidden();
      await expect(page).toHaveURL(/\/patients\/home\?/);
    });

    await test.step("The I shortcut asks too; Admit Again proceeds", async () => {
      await page.keyboard.press("i");
      await warning.getByRole("button", { name: "Admit Again" }).click();
      await expect(
        page.getByRole("heading", { name: "Admit Patient", exact: true }),
      ).toBeVisible();
    });
  });

  test("requires a department and an account choice, and asks before discarding answers", async ({
    page,
  }) => {
    const batches: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/api/v1/batch_requests/")) {
        batches.push(request.url());
      }
    });

    await openPatientHome(page, facilityId, patientId);
    await openAdmission(page);
    const encounterType = panel(page, "Type of Encounter");
    const observation = encounterType.getByRole("radio", {
      name: /^Observation/,
    });
    const readmission = panel(page, "Is this a re-admission?").getByRole(
      "radio",
      { name: "Yes", exact: true },
    );
    const departments = panel(page, "Departments and Teams");

    await test.step("Answer the encounter type", async () => {
      await observation.click();
      await readmission.check();
    });

    await test.step("Remove the preselected departments", async () => {
      const cards = departmentCards(departments);
      await expect(cards.first()).toBeVisible();
      while ((await cards.count()) > 0) {
        await cards
          .first()
          .getByRole("button", { name: /^Remove / })
          .click();
      }
      await expect(cards).toHaveCount(0);
    });

    await test.step("Submitting shows both missing answers", async () => {
      await admitButton(page).click();
      await expect(
        departments.getByText("At least one department is required"),
      ).toBeVisible();
      await expect(
        panel(page, "Account").getByText("Choose what to do with the account"),
      ).toBeVisible();
    });

    await test.step("Picking a department clears its error", async () => {
      // A cleared selection stays cleared: the preferred one isn't refilled.
      await selectFirstAvailableDepartment(page, departments);
      await expect(departmentCards(departments)).toHaveCount(1);
      await expect(
        departments.getByText("At least one department is required"),
      ).toBeHidden();
    });

    await test.step("Cancel asks first, and staying keeps the answers", async () => {
      page.once("dialog", (dialog) => dialog.dismiss());
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(page).toHaveURL(/\/patients\/admission\?/);
      await expect(observation).toBeChecked();
      await expect(readmission).toBeChecked();
    });

    await test.step("Leaving discards them", async () => {
      page.once("dialog", (dialog) => dialog.accept());
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(page).toHaveURL(/\/patients\/home\?/);
      await openAdmission(page);
      await expect(
        encounterType.getByRole("radio", { name: /^Inpatient/ }),
      ).toBeChecked();
      await expect(readmission).not.toBeChecked();
    });

    expect(batches).toHaveLength(0);
  });

  test("blocks admitting while the patient's accounts can't be loaded", async ({
    page,
  }) => {
    // Without the open account, Create New Account would not close it.
    await page.route("**/api/v1/facility/*/account/?*", async (route) => {
      const url = new URL(route.request().url());
      if (url.searchParams.get("billing_status") !== "open") {
        return route.fallback();
      }
      await route.fulfill({ status: 500, json: {} });
    });

    await openPatientHome(page, facilityId, patientId);
    await admissionButton(page).click();
    const accountPanel = panel(page, "Account");
    await expect(accountPanel.getByRole("alert")).toContainText(
      "The patient's accounts could not be loaded",
    );
    await expect(accountPanel.getByRole("radio")).toHaveCount(0);
    await expect(admitButton(page)).toBeDisabled();
  });

  test("opens the encounter with an error when the bed, care team or account link fails", async ({
    page,
    request,
  }) => {
    const openAccount = await createAccount(facilityId, patientId, {
      name: `Admission Account ${faker.string.alphanumeric(8)}`,
    });
    // Let the first batch (accounts and encounter) through and fail the
    // second one (bed, care team and account link).
    let linkAttempts = 0;
    await page.route("**/api/v1/batch_requests/", async (route) => {
      const { requests } = route.request().postDataJSON() as {
        requests: { reference_id: string }[];
      };
      if (!requests.some((r) => r.reference_id === "link-account")) {
        return route.fallback();
      }
      linkAttempts += 1;
      await route.fulfill({
        status: 400,
        json: {
          results: [
            {
              reference_id: "link-account",
              status_code: 400,
              data: { detail: "Account link rejected" },
            },
          ],
        },
      });
    });

    await openPatientHome(page, facilityId, patientId);
    await openAdmission(page);
    await accountChoice(page, "Use Open Account").check();
    await admit(page);

    await expectToast(page, /Patient admitted, but the bed, care team/);
    await expect(
      page.locator("li[data-sonner-toast]").getByText("Patient admitted", {
        exact: true,
      }),
    ).toHaveCount(0);
    expect(linkAttempts).toBe(1);
    // The account stays as it was: the link never reached the backend.
    expect(
      (await getAccount(request, facilityId, openAccount.id)).primary_encounter,
    ).toBeFalsy();
  });
});

test.describe("Patient admission permissions", () => {
  test.use({ storageState: "tests/.auth/facilityAdmin.json" });

  let facilityId: string;
  let patientId: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    patientId = await createTestPatient("Admission Spec");
  });

  test("disables creating an account without the create permission", async ({
    page,
  }) => {
    await createAccount(facilityId, patientId, {
      name: `Admission Account ${faker.string.alphanumeric(8)}`,
    });
    await withoutFacilityPermissions(page, facilityId, ["can_create_account"]);

    await openPatientHome(page, facilityId, patientId);
    // The facility admin can belong to several departments, so none need
    // start selected.
    await openAdmission(page, { preselectsDepartment: false });

    const create = accountChoice(page, "Create New Account");
    await expect(create).toBeDisabled();
    await expect(create).toHaveAccessibleDescription(
      /You don't have permission to make this account change/,
    );
    await expect(accountChoice(page, "Use Open Account")).toBeEnabled();
    await expect(accountChoice(page, "System Default")).toBeEnabled();
  });

  test("hides admission without the account read permission", async ({
    page,
  }) => {
    await withoutFacilityPermissions(page, facilityId, ["can_read_account"]);

    await openPatientHome(page, facilityId, patientId);
    await expect(admissionButton(page)).toHaveCount(0);

    // Opening the page directly shows why it cannot be used.
    await page.goto(
      page.url().replace("/patients/home?", "/patients/admission?"),
    );
    await expect(
      page.getByText("You don't have permission to admit patients."),
    ).toBeVisible();
    await expect(admitButton(page)).toHaveCount(0);
  });
});
