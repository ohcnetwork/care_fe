import { expect, type Page, test } from "@playwright/test";
import {
  createTestEncounter,
  setEncounterStatus,
} from "tests/helper/encounter";
import { openPatientHome, patientHomePath } from "tests/helper/patientHome";
import {
  assignUserToPatient,
  createSeededPatient,
  type SeededPatient,
} from "tests/helper/patientSeed";
import { apiRequest, userIdByUsername } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

// Patient Home: the patient card, the actions the user's role allows, and the
// patient's encounters, opened the way a patient search opens it (phone
// number, year of birth and the start of the patient's id).

const patientCardName = (page: Page, name: string) =>
  page.getByRole("heading", { level: 5, name, exact: true });
// Each action's name starts with its keyboard shortcut ("E Create Encounter").
const createEncounterAction = (page: Page) =>
  page.getByRole("button", { name: "E Create Encounter", exact: true });
const admissionAction = (page: Page) =>
  page.getByRole("button", { name: "I Admission", exact: true });
const scheduleAction = (page: Page) =>
  page.getByRole("button", { name: "S Schedule Appointment", exact: true });
const viewAccountsAction = (page: Page) =>
  page.getByRole("link", { name: "A View Accounts", exact: true });
const encounterListTab = (page: Page, name: "Active" | "Completed") =>
  page.getByRole("tab", { name, exact: true });
/** The encounter cards of the selected Active/Completed list. */
const encounterCards = (page: Page) =>
  page
    .getByRole("tabpanel")
    .locator('[data-slot="card"]')
    .filter({ hasText: "View Encounter" });

test.describe("Open Patient Home", () => {
  let facilityId: string;
  let patient: SeededPatient;
  let encounterId: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    patient = await createSeededPatient();
    encounterId = await createTestEncounter(facilityId, patient.id);
  });

  test.describe("as a nurse", () => {
    test.use({ storageState: "tests/.auth/nurse.json" });

    test("shows the card, the actions and the encounter lists", async ({
      page,
    }) => {
      await test.step("The card shows the patient with no tags", async () => {
        await openPatientHome(page, facilityId, patient.id);
        await expect(patientCardName(page, patient.name)).toBeVisible();
        await expect(
          page.getByText("No tags assigned", { exact: true }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Add Tags", exact: true }),
        ).toBeVisible();
      });

      await test.step("The nurse's actions are offered", async () => {
        await expect(createEncounterAction(page)).toBeVisible();
        await expect(admissionAction(page)).toBeVisible();
        await expect(scheduleAction(page)).toBeVisible();
        const viewAccounts = viewAccountsAction(page);
        await expect(viewAccounts).toBeVisible();
        const href = new URL(
          (await viewAccounts.getAttribute("href"))!,
          "http://care.test",
        );
        expect(href.pathname).toBe(`/facility/${facilityId}/billing/account`);
        expect(href.searchParams.get("status")).toBe("active");
        expect(href.searchParams.get("patient_filter")).toBe(patient.id);
      });

      await test.step("Active lists the open encounter, Completed is empty", async () => {
        await expect(encounterListTab(page, "Active")).toHaveAttribute(
          "aria-selected",
          "true",
        );
        const viewEncounter = page.getByRole("link", {
          name: "View Encounter",
        });
        await expect(viewEncounter).toHaveCount(1);
        await expect(viewEncounter).toHaveAttribute(
          "href",
          `/facility/${facilityId}/patient/${patient.id}/encounter/${encounterId}/updates`,
        );
        // The card's own actions (undocumented): complete it from here.
        await page
          .getByRole("button", { name: "Encounter Actions", exact: true })
          .click();
        await expect(
          page.getByRole("menuitem", { name: "Complete Encounter" }),
        ).toBeVisible();
        await page.keyboard.press("Escape");

        await encounterListTab(page, "Completed").click();
        await expect(
          page.getByText("No completed encounters found", { exact: true }),
        ).toBeVisible();
        await expect(viewEncounter).toHaveCount(0);
      });

      await test.step("A completed encounter moves to Completed", async () => {
        // A facility user reaches the patient's records through an open
        // encounter: once it closes, the encounter list refuses them (and
        // Patient Home shows the empty lists). A user assigned to the patient
        // keeps that access.
        await assignUserToPatient(
          patient.id,
          await userIdByUsername("care-nurse"),
          "Nurse",
        );
        await setEncounterStatus(encounterId, "completed");
        await openPatientHome(page, facilityId, patient.id);
        await expect(
          page.getByText("No active encounters found", { exact: true }),
        ).toBeVisible();
        await encounterListTab(page, "Completed").click();
        const viewEncounter = page.getByRole("link", {
          name: "View Encounter",
        });
        await expect(viewEncounter).toHaveCount(1);
        await expect(viewEncounter).toHaveAttribute(
          "href",
          new RegExp(`/encounter/${encounterId}/updates$`),
        );
      });
    });

    test("keyboard shortcuts open the actions", async ({ page }) => {
      await openPatientHome(page, facilityId, patient.id);

      await test.step("E opens the encounter form", async () => {
        await page.keyboard.press("e");
        const form = page.getByRole("dialog", {
          name: "Initiate Patient Encounter",
        });
        await expect(form).toBeVisible();
        await expect(
          form.getByText(patient.name, { exact: true }),
        ).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(form).toBeHidden();
      });

      await test.step("S opens Book Appointment", async () => {
        await page.keyboard.press("s");
        const sheet = page.getByRole("dialog", { name: "Book Appointment" });
        await expect(sheet).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(sheet).toBeHidden();
      });

      await test.step("I opens the admission form (undocumented)", async () => {
        await page.keyboard.press("i");
        await expect(page).toHaveURL(
          (url) =>
            url.pathname === `/facility/${facilityId}/patients/admission` &&
            url.searchParams.get("partial_id") === patient.id.slice(0, 5),
        );
        await expect(
          page.getByRole("heading", { name: "Admit Patient", exact: true }),
        ).toBeVisible();
      });

      await test.step("A opens the patient's active accounts", async () => {
        await openPatientHome(page, facilityId, patient.id);
        await page.keyboard.press("a");
        await expect(page).toHaveURL(
          (url) =>
            url.pathname === `/facility/${facilityId}/billing/account` &&
            url.searchParams.get("status") === "active" &&
            url.searchParams.get("patient_filter") === patient.id,
        );
      });
    });
  });

  test.describe("as staff", () => {
    test.use({ storageState: "tests/.auth/staff.json" });

    test("has no Create Encounter, no Admission and no encounter list", async ({
      page,
    }) => {
      // Staff can book appointments but neither create nor list encounters.
      await page.goto(patientHomePath(facilityId, patient));
      await expect(patientCardName(page, patient.name)).toBeVisible();
      await expect(scheduleAction(page)).toBeVisible();
      await expect(viewAccountsAction(page)).toBeVisible();
      await expect(createEncounterAction(page)).toHaveCount(0);
      await expect(admissionAction(page)).toHaveCount(0);

      await expect(
        page.getByRole("tab", { name: "Encounters", exact: true }),
      ).toBeVisible();
      await expect(encounterListTab(page, "Active")).toHaveCount(0);
      await expect(encounterListTab(page, "Completed")).toHaveCount(0);
      // The patient has an open encounter, but it is not listed.
      await expect(
        page.getByRole("link", { name: "View Encounter" }),
      ).toHaveCount(0);
      await expect(
        page.getByText("No active encounters found", { exact: true }),
      ).toHaveCount(0);
    });
  });

  test.describe("as the admin", () => {
    test.use({ storageState: "tests/.auth/user.json" });

    test("a wrong year of birth shows Verification Failed and Go Back opens Search patients", async ({
      page,
    }) => {
      await page.goto(
        patientHomePath(facilityId, patient, { year_of_birth: "1985" }),
      );
      await expect(
        page.getByRole("heading", { name: "Verification Failed" }),
      ).toBeVisible();
      await expect(
        page.getByText(
          "Please enter the correct birth year to verify the patient details.",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(patientCardName(page, patient.name)).toHaveCount(0);
      await expect(createEncounterAction(page)).toHaveCount(0);

      // Opened directly, there is no page to go back to.
      await page.getByRole("button", { name: "Go Back", exact: true }).click();
      await expect(page).toHaveURL(`/facility/${facilityId}/patients`);
      await expect(
        page.getByRole("heading", { name: "Search patients", exact: true }),
      ).toBeVisible();
    });

    test("a link without the year of birth cannot be verified", async ({
      page,
    }) => {
      await page.goto(
        patientHomePath(facilityId, patient, { year_of_birth: undefined }),
      );
      await expect(
        page.getByText("Missing required parameters for patient verification", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(patientCardName(page, patient.name)).toHaveCount(0);
      await expect(
        page.getByRole("heading", { name: "Verification Failed" }),
      ).toHaveCount(0);
    });

    // Expected "Missing required parameters for patient verification"; the
    // page shows its loading skeleton forever instead. The verify query is
    // disabled without `partial_id`, so it never leaves `isPending`
    // (src/pages/Patient/PatientHome.tsx:91,103,134).
    test.fixme("a link without the start of the ID cannot be verified", async ({
      page,
    }) => {
      await page.goto(
        patientHomePath(facilityId, patient, { partial_id: undefined }),
      );
      await expect(
        page.getByText("Missing required parameters for patient verification", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(patientCardName(page, patient.name)).toHaveCount(0);
    });

    test("lists the patient's encounters at other facilities", async ({
      page,
    }) => {
      const { results } = await apiRequest<{
        results: { id: string; name: string }[];
      }>("/api/v1/facility/?limit=50");
      const other = results.find(
        (facility) => facility.name === "SECONDARY FACILITY",
      );
      expect(other, "The fixture's second facility").toBeDefined();
      await createTestEncounter(other!.id, patient.id, {
        encounterClass: "emer",
      });

      await openPatientHome(page, facilityId, patient.id);
      await expect(encounterCards(page)).toHaveCount(2);
      const otherCard = page
        .getByRole("tabpanel")
        .locator('[data-slot="card"]')
        .filter({ hasText: "SECONDARY FACILITY" });
      await expect(otherCard).toHaveCount(1);
      await expect(otherCard).toContainText("Emergency");
    });
  });
});
