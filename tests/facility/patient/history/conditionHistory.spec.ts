import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { startOfDay } from "date-fns";
import {
  CLINICAL_VALUE_SETS,
  nthValueSetCoding,
  seedDiagnosis,
  seedSymptom,
} from "tests/helper/clinicalRecords";
import {
  clinicalPanel,
  encounterPath,
  historyTab,
  panelItem,
  updatesUrl,
  visibleText,
} from "tests/helper/clinicalRecordsUi";
import {
  createTestEncounter,
  setEncounterStatus,
} from "tests/helper/encounter";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { apiRequest } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Symptom and diagnosis history", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
  });

  test("Past Symptoms and Past Diagnoses list records from every encounter without entered-in-error or resolved diagnoses", async ({
    page,
  }) => {
    const [pastSymptom, currentSymptom, removedSymptom] = await Promise.all(
      [0, 1, 2].map((index) =>
        nthValueSetCoding(CLINICAL_VALUE_SETS.symptom, index),
      ),
    );
    const [
      pastDiagnosis,
      currentDiagnosis,
      resolvedDiagnosis,
      removedDiagnosis,
    ] = await Promise.all(
      [0, 1, 2, 3].map((index) =>
        nthValueSetCoding(CLINICAL_VALUE_SETS.diagnosis, index),
      ),
    );
    const pastEncounterId = encounterId;
    let currentEncounterId = "";
    let patientName = "";
    const onsetDateTime = startOfDay(new Date()).toISOString();

    await test.step("Record symptoms and diagnoses on two encounters", async () => {
      // Only the records of the earlier encounter carry a note, so their
      // row menus are the ones named "More Actions, Has Note".
      await seedSymptom(patientId, pastEncounterId, {
        code: pastSymptom,
        note: faker.lorem.sentence(),
        onsetDateTime,
      });
      await seedDiagnosis(patientId, pastEncounterId, {
        code: pastDiagnosis,
        note: faker.lorem.sentence(),
        onsetDateTime,
      });
      await seedDiagnosis(patientId, pastEncounterId, {
        code: resolvedDiagnosis,
        clinicalStatus: "resolved",
        onsetDateTime,
      });
      await setEncounterStatus(pastEncounterId, "completed");
      currentEncounterId = await createTestEncounter(facilityId, patientId);
      await seedSymptom(patientId, currentEncounterId, {
        code: currentSymptom,
        onsetDateTime,
      });
      await seedSymptom(patientId, currentEncounterId, {
        code: removedSymptom,
        verificationStatus: "entered_in_error",
        onsetDateTime,
      });
      await seedDiagnosis(patientId, currentEncounterId, {
        code: currentDiagnosis,
        onsetDateTime,
      });
      await seedDiagnosis(patientId, currentEncounterId, {
        code: removedDiagnosis,
        verificationStatus: "entered_in_error",
        onsetDateTime,
      });
      patientName = (
        await apiRequest<{ name: string }>(`/api/v1/patient/${patientId}/`)
      ).name;
    });

    const symptomsTab = historyTab(page, "Past Symptoms");
    const diagnosesTab = historyTab(page, "Past Diagnoses");

    await test.step("The Symptoms panel shows this encounter's symptoms only", async () => {
      await page.goto(
        `${encounterPath(facilityId, patientId, currentEncounterId)}/updates`,
      );
      const panel = clinicalPanel(page, "Symptoms");
      await expect(panelItem(panel, currentSymptom.display)).toBeVisible();
      await expect(
        panel.getByText("1 recorded", { exact: true }),
      ).toBeVisible();
      await expect(panelItem(panel, pastSymptom.display)).toHaveCount(0);
      await panel.getByRole("link", { name: "View History" }).click();
    });

    await test.step("Past Symptoms lists both encounters' symptoms, not the entered-in-error one", async () => {
      await expect(
        page.getByRole("heading", {
          name: `${patientName}'s clinical history`,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("tab", { name: "Past Symptoms", selected: true }),
      ).toBeVisible();
      await expect(visibleText(symptomsTab, pastSymptom.display)).toBeVisible();
      await expect(
        visibleText(symptomsTab, currentSymptom.display),
      ).toBeVisible();
      await expect(
        symptomsTab.getByText(removedSymptom.display, { exact: true }),
      ).toHaveCount(0);
    });

    await test.step("Go to Encounter on a past symptom opens its encounter", async () => {
      await symptomsTab
        .getByRole("button", { name: "More Actions, Has Note" })
        .filter({ visible: true })
        .click();
      const menu = page.getByRole("menu");
      await expect(
        menu.getByRole("menuitem", { name: "See Note" }),
      ).toBeVisible();
      await expect(menu.getByText("Reported by:")).toBeVisible();
      await menu.getByRole("menuitem", { name: "Go to Encounter" }).click();
      await expect(page).toHaveURL(updatesUrl(pastEncounterId));
      await expect(
        panelItem(clinicalPanel(page, "Symptoms"), pastSymptom.display),
      ).toBeVisible();
      await page.goBack();
    });

    await test.step("Past Diagnoses lists active diagnoses of both encounters only", async () => {
      await page.getByRole("tab", { name: "Past Diagnoses" }).click();
      await expect(page).toHaveURL(
        new RegExp(`/patient/${patientId}/history/diagnoses\\?sourceUrl=`),
      );
      await expect(
        visibleText(diagnosesTab, pastDiagnosis.display),
      ).toBeVisible();
      await expect(
        visibleText(diagnosesTab, currentDiagnosis.display),
      ).toBeVisible();
      await expect(
        diagnosesTab.getByText(resolvedDiagnosis.display, { exact: true }),
      ).toHaveCount(0);
      await expect(
        diagnosesTab.getByText(removedDiagnosis.display, { exact: true }),
      ).toHaveCount(0);
    });

    await test.step("Go to Encounter on a past diagnosis opens its encounter", async () => {
      await diagnosesTab
        .getByRole("button", { name: "More Actions, Has Note" })
        .filter({ visible: true })
        .click();
      await page.getByRole("menuitem", { name: "Go to Encounter" }).click();
      await expect(page).toHaveURL(updatesUrl(pastEncounterId));
      await expect(
        panelItem(clinicalPanel(page, "Diagnoses"), pastDiagnosis.display),
      ).toBeVisible();
    });
  });

  test("empty Past Symptoms and Past Diagnoses tabs show their empty states", async ({
    page,
  }) => {
    await test.step("Past Symptoms shows its empty state", async () => {
      await page.goto(
        `/facility/${facilityId}/patient/${patientId}/history/symptoms`,
      );
      const symptomsTab = historyTab(page, "Past Symptoms");
      await expect(
        symptomsTab.getByText("No Symptoms", { exact: true }),
      ).toBeVisible();
      await expect(
        symptomsTab.getByText("No symptoms have been recorded", {
          exact: true,
        }),
      ).toBeVisible();
    });

    await test.step("Past Diagnoses shows its empty state", async () => {
      await page.getByRole("tab", { name: "Past Diagnoses" }).click();
      const diagnosesTab = historyTab(page, "Past Diagnoses");
      await expect(
        diagnosesTab.getByText("No Diagnoses", { exact: true }),
      ).toBeVisible();
      await expect(
        diagnosesTab.getByText("No Diagnoses have been recorded", {
          exact: true,
        }),
      ).toBeVisible();
    });
  });
});
