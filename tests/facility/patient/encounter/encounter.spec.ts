import { faker } from "@faker-js/faker";
import { ENCOUNTER_CLASSES } from "tests/facility/patient/encounter/encounterClasses";
import { getEncounterCreateDialog } from "tests/facility/patient/encounter/encounterFormHelpers";
import {
  departmentCards,
  selectDepartment,
} from "tests/helper/departmentSelect";
import {
  createTestEncounter,
  setEncounterStatus,
} from "tests/helper/encounter";
import { createTestPatient } from "tests/helper/patient";
import { openPatientHome } from "tests/helper/patientHome";
import { apiRequest } from "tests/helper/roleUser";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import {
  expect,
  type Locator,
  type Page,
  type Response,
  test,
} from "tests/test";

import type { EncounterRead } from "@/types/emr/encounter/encounter";

test.use({ storageState: "tests/.auth/user.json" });

const encounterStatuses = ["In Progress", "Planned", "On Hold"];

/** A department of the fixture facility. */
const DEPARTMENT = "General Medicine";

const encounterPriorities = [
  "Stat",
  "ASAP",
  "Emergency",
  "Urgent",
  "Routine",
  "Elective",
  "Rush reporting",
  "Timing critical",
  "Callback results",
  "Callback for scheduling",
  "Pre-op",
  "As needed",
  "Use as directed",
];

test.describe("Create an Encounter", () => {
  let randomEncounterClass: string;
  let randomEncounterStatus: string;
  let randomEncounterPriority: string;

  test.beforeEach(async ({ page }) => {
    const facilityId = getFacilityId();

    // Select random values for this test run. Not Virtual, On Hold and Use
    // as directed together: while actionConfigurationEncounterRuns.spec.ts
    // runs, an action configuration tags every new encounter that is all
    // three (its conditions can't name a patient).
    do {
      randomEncounterClass = faker.helpers.arrayElement(ENCOUNTER_CLASSES);
      randomEncounterStatus = faker.helpers.arrayElement(encounterStatuses);
      randomEncounterPriority = faker.helpers.arrayElement(encounterPriorities);
    } while (
      randomEncounterClass === "Virtual" &&
      randomEncounterStatus === "On Hold" &&
      randomEncounterPriority === "Use as directed"
    );

    // A patient of its own, listed through an encounter in progress. The
    // newest rows of the unfiltered list belong to specs running in
    // parallel, and an encounter added to one of their patients breaks their
    // counts (encounterClassFilter.spec).
    const patientId = await createTestPatient("Encounter Spec");
    await createTestEncounter(facilityId, patientId);
    await page.goto(
      `/facility/${facilityId}/encounters/patients/all?patient_filter=${patientId}`,
    );
  });

  test("through patient home", async ({ page }) => {
    // Wait for page load after navigation
    await page.getByRole("link", { name: "Patient Home" }).first().click();

    await expect(
      page.getByRole("button", { name: "Create Encounter" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Create Encounter" }).click();

    // Use the random encounter type selected in beforeEach
    await page.getByRole("button", { name: randomEncounterClass }).click();
    await chooseDepartment(page);

    await createEncounterRetryingLock(
      page,
      page.getByRole("button", { name: "Create Encounter" }),
    );

    // Wait for success message and verify on encounter page
    await expect(
      page.getByText("Encounter created successfully"),
    ).toBeVisible();
    await expect(
      page
        .getByRole("region", { name: "Encounter", exact: true })
        .getByText(randomEncounterClass, { exact: true }),
    ).toBeVisible();
  });

  test("through phone number + year", async ({ page }) => {
    // Wait for the first patient entry to be visible and click
    await page.getByRole("link", { name: "Patient Home" }).first().click();

    // Click the first patient profile button and view profile
    await page
      .locator('[data-slot="patient-info-hover-card-trigger"]:visible')
      .first()
      .click();
    await page.getByRole("link", { name: "View Profile" }).click();

    //find phone number and year of birth
    const phoneNumber = await page
      .locator('a[href^="tel:"]')
      .first()
      .textContent();
    const dobLabel = page.getByText("Date of Birth");
    const dobText = await dobLabel
      .locator("xpath=following-sibling::*[1]")
      .textContent();

    // Store the phone number for future use (remove any whitespace and special characters)
    // To do: make it country code agnostic
    const cleanPhoneNumber = phoneNumber?.replace(/\D/g, "").slice(2);
    expect(cleanPhoneNumber).toMatch(/^\d+$/);
    const yearOfBirth = dobText?.match(/\d{4}/)?.[0];

    // Navigate to encounter creation using phone number and year of birth.
    // The search recognises a full phone number (and looks it up at once)
    // only with the facility's identifier configs loaded; typed earlier, it
    // offers a "Look up a patient" row instead.
    const facilityLoaded = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          `/api/v1/facility/${getFacilityId()}/` && response.ok(),
    );
    await page.goto(`/facility/${getFacilityId()}/patients`);
    await facilityLoaded;
    await page
      .getByRole("combobox", { name: "Search patients", exact: true })
      .fill(cleanPhoneNumber || "");

    //select the first result - wait for table body and click the first row
    const firstRow = page.locator('tbody[data-slot="table-body"] tr').first();
    await firstRow.waitFor({ state: "visible" });
    await firstRow.click();

    await page
      .getByRole("textbox", { name: "Year of Birth (YYYY)" })
      .fill(yearOfBirth || "");

    await page.getByRole("button", { name: "Verify" }).click();

    await expect(
      page.getByRole("button", { name: "Create Encounter" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Create Encounter" }).click();

    // Use the random encounter type selected in beforeEach
    await page.getByRole("button", { name: randomEncounterClass }).click();

    await page.getByRole("combobox", { name: "Status" }).click();
    await page.getByRole("option", { name: randomEncounterStatus }).click();
    await page.getByRole("combobox", { name: "Priority" }).click();
    await page.getByRole("option", { name: randomEncounterPriority }).click();
    await chooseDepartment(page);
    await createEncounterRetryingLock(
      page,
      page.getByRole("button", { name: "Create Encounter" }),
    );
    //wait for success message
    await expect(
      page.getByText("Encounter created successfully"),
    ).toBeVisible();

    //verify on encounter page
    await expect(
      page
        .getByRole("region", { name: "Encounter", exact: true })
        .getByText(randomEncounterClass, { exact: true }),
    ).toBeVisible();

    // Verify the encounter details through the header's edit link
    await page
      .getByRole("link", { name: "Edit encounter", exact: true })
      .click();

    // Verify encounter status and priority are displayed correctly.
    await expect(
      page.getByRole("combobox").filter({ hasText: randomEncounterStatus }),
    ).toBeVisible();
    await expect(
      page.getByRole("combobox").filter({ hasText: randomEncounterPriority }),
    ).toBeVisible();
  });
});

/**
 * Clicks Create Encounter. The backend serializes encounter creation per
 * facility and refuses a create that meets another one ("Encounter creation
 * failed, try again after a while"); as the doc says, save again then. Specs
 * running in parallel create encounters at the same facility.
 */
async function createEncounterRetryingLock(page: Page, create: Locator) {
  const locked = "Encounter creation failed, try again after a while";
  let created: Response | undefined;
  // Saves again after a pause, until the create is not refused for the lock.
  await expect(async () => {
    const response = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/v1/encounter/" &&
        response.request().method() === "POST",
    );
    await create.click();
    created = await response;
    if (!created.ok() && (await created.text()).includes(locked)) {
      await expectAndDismissToast(page, locked);
      throw new Error(locked);
    }
  }).toPass({ intervals: [500, 1_000, 2_000], timeout: 30_000 });
  expect(created!.status(), "encounter create response").toBe(200);
}

/**
 * Chooses a department in the encounter form. The form may preselect one
 * (the user's preferred or only department), but whether it does depends on
 * the user's departments, which other specs change.
 */
async function chooseDepartment(page: Page) {
  await selectDepartment(page, getEncounterCreateDialog(page), DEPARTMENT, {
    multiple: true,
  });
}

/**
 * How many departments the encounter form preselects: the user's preferred
 * ones, else their only department. Read from the lists the form loads
 * (call it before opening the form), as other specs can change them.
 */
async function preselectedDepartments(page: Page, facilityId: string) {
  const organizations = `/api/v1/facility/${facilityId}/organizations/`;
  const listed = async (matches: (url: URL) => boolean) => {
    const response = await page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        matches(new URL(response.url())),
    );
    return ((await response.json()) as { results: unknown[] }).results.length;
  };
  const [preferred, mine] = await Promise.all([
    listed(
      (url) =>
        url.pathname === organizations &&
        url.searchParams.get("favorite_list") === "encounter_departments",
    ),
    listed((url) => url.pathname === `${organizations}mine/`),
  ]);
  return preferred > 0 ? preferred : mine === 1 ? 1 : 0;
}

test.describe("Create an Encounter: limits and fields", () => {
  /** How many encounters the patient has, at any facility. */
  const countEncounters = async (patientId: string) =>
    (
      await apiRequest<{ count: number }>(
        `/api/v1/encounter/?patient=${patientId}&limit=1`,
      )
    ).count;

  test("refuses a sixth open encounter, counting discharged ones", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const patientId = await createTestPatient("Encounter Limit");

    await test.step("Give the patient five open encounters and a completed one", async () => {
      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
      // A completed encounter does not count toward the limit.
      await createTestEncounter(facilityId, patientId, {
        status: "completed",
        period: {
          start: yesterday.toISOString(),
          end: yesterday.toISOString(),
        },
      });
      for (const status of [
        "in_progress",
        "planned",
        "on_hold",
        "in_progress",
      ]) {
        await createTestEncounter(facilityId, patientId, { status });
      }
      // Discharged encounters count.
      const discharged = await createTestEncounter(facilityId, patientId, {
        encounterClass: "imp",
      });
      await setEncounterStatus(discharged, "discharged");
      expect(await countEncounters(patientId)).toBe(6);
    });

    await test.step("Creating another one is refused and the form stays open", async () => {
      await openPatientHome(page, facilityId, patientId);
      await page.getByRole("button", { name: "Create Encounter" }).click();
      const dialog = getEncounterCreateDialog(page);
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: "Ambulatory" }).click();
      await dialog.getByRole("button", { name: /^Create Encounter/ }).click();
      await expectToast(
        page,
        "Patient already has maximum number of active encounters (5) in the facility",
      );
      await expect(dialog).toBeVisible();
      await expect(
        page.getByText("Encounter created successfully"),
      ).toHaveCount(0);
      expect(await countEncounters(patientId)).toBe(6);
    });
  });

  test("requires a department, and applies the chosen department and tag", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const patientId = await createTestPatient("Encounter Fields");
    const tagName = `Encounter Tag ${faker.string.alphanumeric(8)}`;
    await apiRequest("/api/v1/tag_config/", {
      body: {
        display: tagName,
        description: "E2E encounter tag",
        category: "admin",
        status: "active",
        resource: "encounter",
        facility: facilityId,
      },
    });
    const department = "General Medicine";

    await openPatientHome(page, facilityId, patientId);
    const preselected = preselectedDepartments(page, facilityId);
    await page.getByRole("button", { name: "Create Encounter" }).click();
    const dialog = getEncounterCreateDialog(page);
    const create = dialog.getByRole("button", { name: /^Create Encounter/ });
    await dialog.getByRole("button", { name: "Ambulatory" }).click();

    await test.step("Without a department, Create Encounter is disabled", async () => {
      const cards = departmentCards(dialog);
      // Clear the preselected departments once they are in, not before.
      await expect(cards).toHaveCount(await preselected);
      while ((await cards.count()) > 0) {
        await cards
          .first()
          .getByRole("button", { name: /^Remove / })
          .click();
      }
      await expect(cards).toHaveCount(0);
      await expect(create).toBeDisabled();
    });

    await test.step("Choose a department and a tag", async () => {
      await selectDepartment(page, dialog, department, { multiple: true });
      await expect(departmentCards(dialog)).toHaveCount(1);
      await expect(departmentCards(dialog)).toContainText(department);
      await expect(create).toBeEnabled();

      await dialog.getByRole("button", { name: "Add Tags" }).click();
      await page.getByPlaceholder("Search tags").fill(tagName);
      const tag = page.getByRole("menuitemcheckbox", { name: tagName });
      await tag.click();
      await expect(tag).toBeChecked();
      await page.keyboard.press("Escape");
      await expect(tag).toBeHidden();
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText(tagName, { exact: true })).toBeVisible();
    });

    await test.step("The new encounter has the department and the tag", async () => {
      await createEncounterRetryingLock(page, create);
      await expectToast(page, "Encounter created successfully");
      await expect(page).toHaveURL(/\/encounter\/[^/]+\/updates/);
      const encounterId = page.url().match(/\/encounter\/([^/]+)\//)![1];
      await expect(
        page
          .getByRole("region", { name: "Encounter Tags", exact: true })
          .getByText(tagName, { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("region", {
          name: "Departments and Teams",
          exact: true,
        }),
      ).toContainText(department);

      const saved = await apiRequest<EncounterRead>(
        `/api/v1/encounter/${encounterId}/`,
      );
      expect(saved.tags.map((tag) => tag.display)).toEqual([tagName]);
      expect(saved.organizations.map((org) => org.name)).toContain(department);
    });
  });

  test("Cancel closes the form without creating an encounter", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const patientId = await createTestPatient("Encounter Cancel");
    const dialog = getEncounterCreateDialog(page);

    await test.step("Open the encounter form and choose Ambulatory", async () => {
      await openPatientHome(page, facilityId, patientId);
      await page.getByRole("button", { name: "Create Encounter" }).click();
      await expect(dialog).toContainText("Begin a new clinical encounter for");
      await dialog.getByRole("button", { name: "Ambulatory" }).click();
    });

    await test.step("Cancel closes the form without creating an encounter", async () => {
      await dialog.getByRole("button", { name: /^Cancel/ }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page).toHaveURL(/\/patients\/home/);
      expect(await countEncounters(patientId)).toBe(0);
    });
  });
});
