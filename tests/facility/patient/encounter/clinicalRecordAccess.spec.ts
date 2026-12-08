import { expect, type Page, test } from "@playwright/test";
import { startOfDay } from "date-fns";
import {
  CLINICAL_VALUE_SETS,
  listAllergies,
  listConditions,
  nthValueSetCoding,
  nthValueSetDisplay,
  seedAllergy,
  seedDiagnosis,
  seedSymptom,
} from "tests/helper/clinicalRecords";
import {
  chooseOption,
  type ClinicalKind,
  clinicalPanel,
  encounterPath,
  expectSubmitRefused,
  formRow,
  openForm,
  panelItem,
  pickCode,
  rowSelect,
  updatesUrl,
  waitForFormRows,
} from "tests/helper/clinicalRecordsUi";
import {
  createTestEncounter,
  setEncounterStatus,
} from "tests/helper/encounter";
import { createTestPatient } from "tests/helper/patient";
import {
  createQuestionnaireEncounter,
  submitAndExpectSuccess,
  submitForm,
} from "tests/helper/questionnaire";
import { questionBlock } from "tests/helper/questionnaireV2";
import { deleteRoles } from "tests/helper/rbac";
import {
  apiRequest,
  createRoleUser,
  newSignedInPage,
} from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

// Symptom and diagnosis form row cells: name, onset date, status, severity,
// verification, actions.
const STATUS = 2;
const SEVERITY = 3;

/** The quick action that opens each kind's form on the encounter Overview. */
const QUICK_ACTION: Record<ClinicalKind, string> = {
  allergy: "Add Allergy",
  symptom: "Add Symptom",
  diagnosis: "Add Diagnosis",
};

/** The question each kind's form asks. */
const QUESTION: Record<ClinicalKind, string> = {
  allergy: "Allergy Intolerance",
  symptom: "Symptom",
  diagnosis: "Diagnosis",
};

/** Opens a form from its quick action on the encounter Overview. */
async function openFromQuickAction(
  page: Page,
  kind: ClinicalKind,
  patientId: string,
  encounterId: string,
) {
  const rows = waitForFormRows(page, kind, patientId, encounterId);
  await page
    .getByRole("region", { name: "Quick Actions" })
    .getByRole("link", { name: QUICK_ACTION[kind], exact: true })
    .click();
  await rows;
  await expect(
    page.getByRole("heading", { name: QUESTION[kind], level: 2 }),
  ).toBeVisible();
}

/**
 * Asserts the refused save: the toast, the red panel, and the same message
 * under the question. For a refused permission both say only "Validation
 * failed", not the missing permission.
 */
async function expectRefusedAsValidationFailed(page: Page, kind: ClinicalKind) {
  await expectSubmitRefused(page);
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Failed to submit questionnaire" })
      .getByRole("listitem"),
  ).toHaveText("Validation failed");
  await expect(
    questionBlock(page, QUESTION[kind]).getByText("Validation failed"),
  ).toBeVisible();
}

/** Leaves a form with unsaved answers through Cancel → Discard. */
async function discardForm(page: Page, encounterId: string) {
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page
    .getByRole("alertdialog", { name: "Close and discard draft" })
    .getByRole("button", { name: "Discard" })
    .click();
  await expect(page).toHaveURL(updatesUrl(encounterId));
}

test.describe("Clinical records as Staff", () => {
  test.use({ storageState: "tests/.auth/staff.json" });

  let facilityId: string;
  let patientId: string;
  let encounterId: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
  });

  test("Staff can fill but not save symptoms and diagnoses", async ({
    page,
  }) => {
    const symptom = await nthValueSetDisplay(CLINICAL_VALUE_SETS.symptom, 0);
    const diagnosis = await nthValueSetDisplay(
      CLINICAL_VALUE_SETS.diagnosis,
      0,
    );

    await test.step("Staff sees the Symptoms and Diagnosis quick actions", async () => {
      await page.goto(
        `${encounterPath(facilityId, patientId, encounterId)}/updates`,
      );
      const quickActions = page.getByRole("region", { name: "Quick Actions" });
      await expect(
        quickActions.getByRole("link", { name: "Add Symptom", exact: true }),
      ).toBeVisible();
      await expect(
        quickActions.getByRole("link", { name: "Add Diagnosis", exact: true }),
      ).toBeVisible();
    });

    await test.step("Staff fills the Symptom form; Care refuses the save", async () => {
      await openFromQuickAction(page, "symptom", patientId, encounterId);
      await pickCode(page, "symptom", symptom);
      await chooseOption(
        page,
        rowSelect(formRow(page, symptom), SEVERITY),
        "Severe",
      );
      await submitForm(page);
      await expectRefusedAsValidationFailed(page, "symptom");
      expect(await listConditions(patientId, "symptom")).toEqual([]);
      await discardForm(page, encounterId);
    });

    await test.step("Staff fills the Diagnosis form; Care refuses the save", async () => {
      await openFromQuickAction(page, "diagnosis", patientId, encounterId);
      await pickCode(page, "diagnosis", diagnosis);
      await expect(rowSelect(formRow(page, diagnosis), STATUS)).toHaveText(
        "Active",
      );
      await submitForm(page);
      await expectRefusedAsValidationFailed(page, "diagnosis");
      expect(await listConditions(patientId, "diagnosis")).toEqual([]);
    });
  });

  test("Staff can save a first allergy but not when the patient already has one", async ({
    page,
  }) => {
    const first = await nthValueSetDisplay(CLINICAL_VALUE_SETS.allergy, 0);
    const second = await nthValueSetDisplay(CLINICAL_VALUE_SETS.allergy, 1);
    const panel = clinicalPanel(page, "Allergies");

    await test.step("Staff records the patient's first allergy", async () => {
      await page.goto(
        `${encounterPath(facilityId, patientId, encounterId)}/updates`,
      );
      await openFromQuickAction(page, "allergy", patientId, encounterId);
      await pickCode(page, "allergy", first);
      await submitAndExpectSuccess(page);
      await expect(page).toHaveURL(updatesUrl(encounterId));
      await expect(panelItem(panel, first)).toBeVisible();
      await expect(
        panel.getByText("1 recorded", { exact: true }),
      ).toBeVisible();
    });

    const [saved] = await listAllergies(patientId);

    await test.step("A second allergy is refused: the save also updates the first", async () => {
      const rows = waitForFormRows(page, "allergy", patientId, encounterId);
      await panel.getByRole("link", { name: "Edit", exact: true }).click();
      await rows;
      await expect(formRow(page, first)).toBeVisible();
      await pickCode(page, "allergy", second);
      await expect(formRow(page, second)).toBeVisible();
      await submitForm(page);
      await expectRefusedAsValidationFailed(page, "allergy");
    });

    await test.step("Nothing was saved", async () => {
      const allergies = await listAllergies(patientId);
      expect(allergies).toHaveLength(1);
      expect(allergies[0]).toMatchObject({
        id: saved.id,
        code: { display: first },
        modified_date: saved.modified_date,
      });
    });
  });
});

test.describe("Clinical records on a closed encounter", () => {
  test.use({ storageState: "tests/.auth/user.json" });

  test("closed encounter hides quick actions and Edit pencils, and refuses a save", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    const allergy = await nthValueSetCoding(CLINICAL_VALUE_SETS.allergy, 0);
    const symptom = await nthValueSetCoding(CLINICAL_VALUE_SETS.symptom, 0);
    const diagnosis = await nthValueSetCoding(CLINICAL_VALUE_SETS.diagnosis, 0);
    const onsetDateTime = startOfDay(new Date()).toISOString();

    await test.step("Record an allergy, a symptom and a diagnosis, then close the encounter", async () => {
      await seedAllergy(patientId, encounterId, { code: allergy });
      await seedSymptom(patientId, encounterId, {
        code: symptom,
        severity: "mild",
        onsetDateTime,
      });
      await seedDiagnosis(patientId, encounterId, {
        code: diagnosis,
        severity: "mild",
        onsetDateTime,
      });
      await setEncounterStatus(encounterId, "completed");
    });

    await test.step("The Overview lists them read-only", async () => {
      await page.goto(
        `${encounterPath(facilityId, patientId, encounterId)}/updates`,
      );
      await expect(
        page.getByRole("button", { name: "Status History: Completed" }),
      ).toBeVisible();
      for (const [title, name] of [
        ["Allergies", allergy.display],
        ["Symptoms", symptom.display],
        ["Diagnoses", diagnosis.display],
      ]) {
        const panel = clinicalPanel(page, title);
        await expect(panelItem(panel, name)).toBeVisible();
        await expect(
          panel.getByRole("link", { name: "View History" }),
        ).toBeVisible();
        await expect(
          panel.getByRole("link", { name: "Edit", exact: true }),
        ).toHaveCount(0);
      }
      await expect(
        page.getByRole("region", { name: "Quick Actions" }),
      ).toHaveCount(0);
      for (const action of Object.values(QUICK_ACTION)) {
        await expect(
          page.getByRole("link", { name: action, exact: true }),
        ).toHaveCount(0);
      }
    });

    await test.step("A form opened by its address cannot save", async () => {
      await openForm(page, "symptom", { facilityId, patientId, encounterId });
      const row = formRow(page, symptom.display);
      await chooseOption(page, rowSelect(row, SEVERITY), "Severe");
      await submitForm(page);
      await expectSubmitRefused(page);
      const [saved] = await listConditions(patientId, "symptom");
      expect(saved.severity).toBe("mild");
    });
  });
});

test.describe("Clinical history access", () => {
  test("clinical history without patient clinical permission shows the access message", async ({
    browser,
  }) => {
    const facilityId = getFacilityId();
    // The user's only grant is "Can list patients", in the government
    // organization the patient belongs to.
    const {
      results: [geoOrganization],
    } = await apiRequest<{ results: { id: string }[] }>(
      "/api/v1/organization/?org_type=govt&limit=1",
    );
    const patientId = await createTestPatient(
      "Clinical Access",
      geoOrganization.id,
    );
    const encounterId = await createTestEncounter(facilityId, patientId);
    const symptom = await nthValueSetCoding(CLINICAL_VALUE_SETS.symptom, 0);
    await seedSymptom(patientId, encounterId, {
      code: symptom,
      onsetDateTime: startOfDay(new Date()).toISOString(),
    });
    const user = await createRoleUser({
      permissions: ["can_list_patients"],
      governmentOrganizationId: geoOrganization.id,
    });
    const { context, page } = await newSignedInPage(browser, user);
    try {
      await page.goto(`/patient/${patientId}/history/symptoms`);
      await expect(
        page.getByText(
          "You do not have permission to view this patient's clinical history",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(
        page.getByText("Contact your administrator to grant you access.", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("tab", { name: "Past Symptoms" }),
      ).toHaveCount(0);
      await expect(page.getByText(symptom.display)).toHaveCount(0);
    } finally {
      await context.close();
      // Other specs count the roles a government organization offers.
      await deleteRoles([user.role.id]);
    }
  });
});
