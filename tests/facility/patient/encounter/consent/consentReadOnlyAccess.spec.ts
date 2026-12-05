import { faker } from "@faker-js/faker";
import {
  type BrowserContext,
  expect,
  type Page,
  type Response,
  test,
} from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import { createTestPatient } from "tests/helper/patient";
import {
  apiRequest,
  apiStorageState,
  createRoleUser,
  rolePermissionSlugs,
} from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { type StorageState } from "tests/helper/user";
import { getFacilityId } from "tests/support/facilityId";

/**
 * A user who can read an encounter but cannot write to it must not be able
 * to change its consents. The backend requires
 * "can_write_encounter_clinical_data" to create or edit a consent, or to
 * attach a file to it.
 *
 * The UI still shows "Add Consent", "Edit" and "Add Files" to this user:
 * canWriteSelectedEncounter (EncounterProvider) does not check permissions.
 * So these tests use each action and check that the backend rejects it
 * (403) and that nothing is saved. Once the UI hides these actions for
 * read-only users, change the tests to check that the buttons are absent.
 *
 * No seeded role has encounter read access without write access, so the
 * suite creates one: the Doctor role's read, list and view permissions only.
 * A new user gets this role on the facility root organization. That grants
 * real object-level permissions on the test encounter, so no request stub is
 * needed.
 */

/** Permission slugs that only read data. */
const READ_ONLY_PERMISSION = /^can_(read|list|view)_/;

/** The consent API's message when a write is not allowed. */
const PERMISSION_DENIED = "You do not have permission to update encounter";

const PNG = "tests/fixtures/images/sample_img1.png";

/** The facility Doctor role's read-only permissions. */
async function readOnlyDoctorPermissions(): Promise<string[]> {
  const permissions = (await rolePermissionSlugs("Doctor", "FACILITY")).filter(
    (slug) => READ_ONLY_PERMISSION.test(slug),
  );
  // The premise of the suite: the role can read encounter clinical data.
  if (!permissions.includes("can_read_encounter_clinical_data")) {
    throw new Error(
      "The Doctor role no longer has can_read_encounter_clinical_data",
    );
  }
  return permissions;
}

/** Create an active Treatment consent with a note, as the admin. */
async function createConsent(
  patientId: string,
  encounterId: string,
  note: string,
) {
  const consent = await apiRequest<{ id: string }>(
    `/api/v1/patient/${patientId}/consent/`,
    {
      body: {
        encounter: encounterId,
        status: "active",
        category: "treatment",
        decision: "permit",
        date: new Date().toISOString(),
        period: {},
        note,
      },
    },
  );
  return consent.id;
}

/** Wait for the API response to a request with this method and path. */
function waitForApi(page: Page, method: string, path: string) {
  return page.waitForResponse(
    (response: Response) =>
      response.request().method() === method &&
      new URL(response.url()).pathname === path,
  );
}

test.describe("Consent access for a read-only user", () => {
  // The tests share one user, patient, encounter and consent. Run them in one
  // worker so the setup runs once; failures stay independent (unlike serial).
  test.describe.configure({ mode: "default" });

  let readOnlyState: StorageState;
  let patientId: string;
  let consentId: string;
  let seededNote: string;
  let consentsUrl: string;
  let context: BrowserContext;
  let page: Page;

  test.beforeAll(async () => {
    const suffix = faker.string.alphanumeric(8).toLowerCase();
    const facilityId = getFacilityId();
    const user = await createRoleUser({
      permissions: await readOnlyDoctorPermissions(),
      customRoleName: `Consent Read Only ${suffix}`,
      username: `consent-readonly-${suffix}`,
      firstName: "Consent",
      lastName: `Reader ${suffix}`,
    });
    patientId = await createTestPatient("Consent Read Only");
    const encounterId = await createTestEncounter(facilityId, patientId);
    seededNote = `Seeded note ${suffix}`;
    consentId = await createConsent(patientId, encounterId, seededNote);
    consentsUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/consents`;
    readOnlyState = await apiStorageState(user);
  });

  test.beforeEach(async ({ browser }) => {
    context = await browser.newContext({ storageState: readOnlyState });
    page = await context.newPage();
  });

  test.afterEach(async () => {
    await context.close();
  });

  /** Consent cards on the tab (other cards also use data-slot="card"). */
  function consentCards() {
    return page
      .locator('[data-slot="card"]')
      .filter({ has: page.getByRole("link", { name: "See Details" }) });
  }

  /** Open the Consents tab and wait for the consent list. */
  async function goToConsentsTab() {
    await page.goto(consentsUrl);
    await expect(
      page.getByRole("link", { name: "See Details" }).first(),
    ).toBeVisible();
  }

  /** Open the seeded consent's detail page from its card. */
  async function openConsentDetail() {
    await goToConsentsTab();
    await page.getByRole("link", { name: "See Details" }).click();
    await expect(
      page.getByRole("heading", { name: "Consent Details" }),
    ).toBeVisible();
  }

  test("Add Consent → Save is rejected by the backend and no consent is added", async () => {
    const sheet = page.getByRole("dialog", { name: "Add Consent" });

    await test.step("Open the Add Consent sheet", async () => {
      await goToConsentsTab();
      await page.getByRole("button", { name: /add.*consent/i }).click();
      await expect(sheet).toBeVisible();
    });

    await test.step("Save is rejected with 403", async () => {
      const createResponse = waitForApi(
        page,
        "POST",
        `/api/v1/patient/${patientId}/consent/`,
      );
      await sheet.getByRole("button", { name: "Save" }).click();
      expect((await createResponse).status()).toBe(403);
      await expectToast(page, PERMISSION_DENIED);
      await expectToast(page, "Error creating consent");
      await expect(sheet).toBeVisible();
    });

    await test.step("After reload, only the seeded consent is listed", async () => {
      await goToConsentsTab();
      await expect(consentCards()).toHaveCount(1);
    });
  });

  test("Edit → Save is rejected by the backend and the consent is unchanged", async () => {
    const changedNote = `Changed note ${faker.string.alphanumeric(8)}`;
    const sheet = page.getByRole("dialog", { name: "Edit Consent" });

    await test.step("Open the Edit Consent sheet and change the note", async () => {
      await openConsentDetail();
      await page.getByRole("button", { name: "Edit", exact: true }).click();
      await expect(sheet).toBeVisible();
      await sheet.getByLabel("Note", { exact: true }).fill(changedNote);
    });

    await test.step("Save is rejected with 403", async () => {
      const updateResponse = waitForApi(
        page,
        "PUT",
        `/api/v1/patient/${patientId}/consent/${consentId}/`,
      );
      await sheet.getByRole("button", { name: "Save" }).click();
      expect((await updateResponse).status()).toBe(403);
      await expectToast(page, PERMISSION_DENIED);
      await expectToast(page, "Error updating consent");
      await expect(sheet).toBeVisible();
    });

    await test.step("After reload, the note is still the seeded one", async () => {
      await page.reload();
      await expect(
        page.getByRole("heading", { name: "Consent Details" }),
      ).toBeVisible();
      await expect(page.getByText(seededNote)).toBeVisible();
      await expect(page.getByText(changedNote)).toHaveCount(0);
    });
  });

  test("Add Files → Upload is rejected by the backend and no file is attached", async () => {
    const fileName = `Rejected file ${faker.string.alphanumeric(8)}`;
    const dialog = page.getByRole("dialog", { name: "Upload File" });

    await test.step("Choose a file and name it", async () => {
      await openConsentDetail();
      await page.getByRole("button", { name: "Add Files" }).click();
      const fileChooser = page.waitForEvent("filechooser");
      await page.getByRole("menuitem", { name: "Upload From Device" }).click();
      await (await fileChooser).setFiles(PNG);
      await expect(dialog).toBeVisible();
      await dialog.getByLabel("File Name").fill(fileName);
    });

    await test.step("Upload is rejected with 403", async () => {
      // The files API's message ("Cannot View File") is not specific to
      // uploads, so the test checks the status instead.
      const uploadResponse = waitForApi(page, "POST", "/api/v1/files/");
      await dialog.getByRole("button", { name: "Upload" }).click();
      expect((await uploadResponse).status()).toBe(403);
    });

    await test.step("After reload, the consent still has no files", async () => {
      await page.reload();
      await expect(
        page.getByRole("heading", { name: "No files attached" }),
      ).toBeVisible();
      await expect(page.getByText(fileName)).toHaveCount(0);
    });
  });
});

/**
 * "Can Read encounter related clinical data" lists an encounter's consents,
 * but only "Can view clinical data about patients" (through a role on the
 * patient) opens one: the consent detail API checks the patient permission,
 * since it reads the consent without the encounter filter. This user has the
 * Doctor role's read-only permissions except that one.
 */
test.describe("Consent access for a user who reads only the encounter's clinical data", () => {
  test('the Consents tab lists the consent, but its details show "Consent not found"', async ({
    browser,
  }) => {
    const suffix = faker.string.alphanumeric(8).toLowerCase();
    const facilityId = getFacilityId();
    const permissions = await readOnlyDoctorPermissions();
    // The premise of the test: the role loses only the patient permission.
    expect(permissions).toContain("can_view_clinical_data");
    const user = await createRoleUser({
      permissions: permissions.filter(
        (slug) => slug !== "can_view_clinical_data",
      ),
      customRoleName: `Consent Encounter Reader ${suffix}`,
      username: `consent-encreader-${suffix}`,
      firstName: "Consent",
      lastName: `Encounter Reader ${suffix}`,
    });
    const patientId = await createTestPatient("Consent Encounter Reader");
    const encounterId = await createTestEncounter(facilityId, patientId);
    const note = `Hidden note ${suffix}`;
    const consentId = await createConsent(patientId, encounterId, note);
    const consentsUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/consents`;

    const context = await browser.newContext({
      storageState: await apiStorageState(user),
    });
    const page = await context.newPage();
    try {
      const card = page
        .locator('[data-slot="card"]')
        .filter({ has: page.getByRole("link", { name: "See Details" }) });

      await test.step("The Consents tab lists the consent", async () => {
        await page.goto(consentsUrl);
        await expect(card).toHaveCount(1);
        await expect(
          card.getByText("TREATMENT", { exact: true }),
        ).toBeVisible();
        await expect(card.getByText("Active", { exact: true })).toBeVisible();
      });

      await test.step('See Details shows "Consent not found"', async () => {
        const retrieve = waitForApi(
          page,
          "GET",
          `/api/v1/patient/${patientId}/consent/${consentId}/`,
        );
        await card.getByRole("link", { name: "See Details" }).click();
        expect((await retrieve).status()).toBe(403);
        await expect(
          page.getByRole("heading", { name: "Consent not found" }),
        ).toBeVisible();
        await expect(
          page.getByText(
            "The requested consent document could not be found or you don't have permission to view it.",
          ),
        ).toBeVisible();
        await expect(
          page.getByRole("heading", { name: "Consent Details" }),
        ).toHaveCount(0);
        await expect(page.getByText(note)).toHaveCount(0);
      });

      await test.step("Back returns to the Consents tab", async () => {
        await page.getByRole("link", { name: "Back" }).click();
        await expect(page).toHaveURL(new RegExp(`${consentsUrl}$`));
        await expect(card).toHaveCount(1);
      });
    } finally {
      await context.close();
    }
  });
});
