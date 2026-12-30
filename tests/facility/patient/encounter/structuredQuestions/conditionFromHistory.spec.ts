import { faker } from "@faker-js/faker";
import { startOfDay, subDays } from "date-fns";
import {
  CLINICAL_VALUE_SETS,
  listConditions,
  nthValueSetCoding,
  seedDiagnosis,
  seedSymptom,
} from "tests/helper/clinicalRecords";
import { formRow, openForm } from "tests/helper/clinicalRecordsUi";
import {
  notePreview,
  questionTitle,
  rowField,
} from "tests/helper/conditionQuestion";
import {
  createTestEncounter,
  setEncounterStatus,
} from "tests/helper/encounter";
import {
  createQuestionnaireEncounter,
  submitAndExpectSuccess,
} from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";
import { expect, type Locator, type Page, test } from "tests/test";

test.use({ storageState: "tests/.auth/user.json" });

/** A record's row in the history sheet. */
function sheetRow(page: Page, sheet: Locator, name: string) {
  return sheet
    .getByRole("row")
    .filter({ has: page.getByText(name, { exact: true }) });
}

test.describe("Add a symptom or diagnosis from past records", () => {
  let facilityId: string;
  let patientId: string;
  let pastEncounterId: string;
  let encounterId: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ patientId, encounterId: pastEncounterId } =
      await createQuestionnaireEncounter(facilityId));
  });

  /** Closes the past encounter and opens a new one for the patient. */
  async function startNewEncounter() {
    await setEncounterStatus(pastEncounterId, "completed");
    encounterId = await createTestEncounter(facilityId, patientId);
  }

  test("copies past symptoms into this encounter as new records", async ({
    page,
  }) => {
    const copied = await nthValueSetCoding(CLINICAL_VALUE_SETS.symptom, 0);
    const removed = await nthValueSetCoding(CLINICAL_VALUE_SETS.symptom, 1);
    const note = faker.lorem.sentence();
    const row = formRow(page, copied.display);
    const sheet = page.getByRole("dialog", { name: "Past Symptoms" });
    const past = await seedSymptom(patientId, pastEncounterId, {
      code: copied,
      severity: "severe",
      verificationStatus: "provisional",
      note,
      onsetDateTime: startOfDay(subDays(new Date(), 2)).toISOString(),
    });
    await seedSymptom(patientId, pastEncounterId, {
      code: removed,
      severity: "mild",
      verificationStatus: "entered_in_error",
      onsetDateTime: startOfDay(subDays(new Date(), 2)).toISOString(),
    });
    await startNewEncounter();

    await test.step("Past Symptoms lists the earlier symptom, not the entered-in-error one", async () => {
      await openForm(page, "symptom", { facilityId, patientId, encounterId });
      await expect(row).toHaveCount(0);
      await page.getByRole("button", { name: "Symptom History" }).click();
      const pastRow = sheetRow(page, sheet, copied.display);
      await expect(
        pastRow.getByRole("cell", { name: "Severe", exact: true }),
      ).toBeVisible();
      await expect(
        pastRow.getByRole("cell", { name: "Provisional", exact: true }),
      ).toBeVisible();
      await expect(
        sheet.getByText(removed.display, { exact: true }),
      ).toHaveCount(0);
      await expect(
        sheet.getByText("0 Symptoms Selected", { exact: true }),
      ).toBeVisible();
      await expect(
        sheet.getByRole("button", { name: "Add Selected" }),
      ).toBeDisabled();
    });

    await test.step("Add Selected copies the symptom into the form", async () => {
      await sheetRow(page, sheet, copied.display).getByRole("checkbox").check();
      await expect(
        sheet.getByText("1 Symptoms Selected", { exact: true }),
      ).toBeVisible();
      await sheet.getByRole("button", { name: "Add Selected" }).click();
      await expect(sheet).toHaveCount(0);

      await expect(rowField(row, "Status")).toContainText("Active");
      await expect(rowField(row, "Severity")).toContainText("Severe");
      await expect(rowField(row, "Verification")).toContainText("Provisional");
      // Not saved yet, so its onset date can still be changed.
      const onset = row.getByRole("button", { name: /^Onset\b/ });
      await expect(onset).toBeEnabled();
      await expect(onset).not.toContainText("Pick a date");
      // Off the row, its note reads as text.
      await questionTitle(page, "symptom").click();
      await expect(notePreview(page, copied.display)).toContainText(note);
    });

    await test.step("Saving records a new symptom in this encounter", async () => {
      await submitAndExpectSuccess(page);
      const [saved, ...others] = await listConditions(patientId, "symptom", {
        encounter: encounterId,
      });
      expect(others).toEqual([]);
      expect(saved.id).not.toBe(past.id);
      expect(saved).toMatchObject({
        code: { code: copied.code },
        clinical_status: "active",
        severity: "severe",
        verification_status: "provisional",
        note,
      });
    });

    await test.step("The earlier record is unchanged", async () => {
      const earlier = await listConditions(patientId, "symptom", {
        encounter: pastEncounterId,
        verification_status: "provisional",
      });
      expect(earlier).toHaveLength(1);
      expect(earlier[0]).toMatchObject({
        id: past.id,
        modified_date: past.modified_date,
        note,
      });
    });
  });

  test("diagnosis history lists resolved records, skips duplicates and clears on Cancel", async ({
    page,
  }) => {
    const resolved = await nthValueSetCoding(CLINICAL_VALUE_SETS.diagnosis, 0);
    const repeated = await nthValueSetCoding(CLINICAL_VALUE_SETS.diagnosis, 1);
    const sheet = page.getByRole("dialog", { name: "Past Diagnoses" });
    const onsetDateTime = startOfDay(subDays(new Date(), 1)).toISOString();
    await seedDiagnosis(patientId, pastEncounterId, {
      code: resolved,
      clinicalStatus: "resolved",
      severity: "mild",
      onsetDateTime,
    });
    await seedDiagnosis(patientId, pastEncounterId, {
      code: repeated,
      severity: "mild",
      onsetDateTime,
    });
    await startNewEncounter();
    await seedDiagnosis(patientId, encounterId, {
      code: repeated,
      severity: "mild",
      onsetDateTime,
    });

    await test.step("Past Diagnoses lists every record, a resolved one too", async () => {
      await openForm(page, "diagnosis", { facilityId, patientId, encounterId });
      await expect(formRow(page, repeated.display)).toHaveCount(1);
      await page.getByRole("button", { name: "Diagnosis History" }).click();
      await expect(
        sheetRow(page, sheet, resolved.display).getByRole("cell", {
          name: "Resolved",
          exact: true,
        }),
      ).toBeVisible();
      await expect(sheetRow(page, sheet, repeated.display)).toHaveCount(2);
    });

    await test.step("Cancel clears the selection", async () => {
      await sheetRow(page, sheet, resolved.display)
        .getByRole("checkbox")
        .check();
      await expect(
        sheet.getByText("1 Diagnoses Selected", { exact: true }),
      ).toBeVisible();
      await sheet.getByRole("button", { name: "Cancel" }).click();
      await expect(sheet).toHaveCount(0);
      await page.getByRole("button", { name: "Diagnosis History" }).click();
      await expect(
        sheet.getByText("0 Diagnoses Selected", { exact: true }),
      ).toBeVisible();
      await expect(
        sheetRow(page, sheet, resolved.display).getByRole("checkbox"),
      ).not.toBeChecked();
    });

    await test.step("Selecting the whole day adds only what the form does not have", async () => {
      await expect(sheetRow(page, sheet, repeated.display)).toHaveCount(2);
      await sheet.getByRole("columnheader").getByRole("checkbox").check();
      await expect(
        sheet.getByText("3 Diagnoses Selected", { exact: true }),
      ).toBeVisible();
      await sheet.getByRole("button", { name: "Add Selected" }).click();
      await expect(
        page
          .locator(".toaster.group [data-sonner-toast]")
          .filter({ hasText: "Diagnosis already exists!" })
          .first(),
      ).toBeVisible();
      await expect(formRow(page, repeated.display)).toHaveCount(1);
      await expect(
        rowField(formRow(page, resolved.display), "Status"),
      ).toContainText("Resolved");
    });
  });

  test("diagnosis history shows No Records Found for a patient without diagnoses", async ({
    page,
  }) => {
    encounterId = pastEncounterId;
    await openForm(page, "diagnosis", { facilityId, patientId, encounterId });
    await page.getByRole("button", { name: "Diagnosis History" }).click();
    const sheet = page.getByRole("dialog", { name: "Past Diagnoses" });
    await expect(
      sheet.getByText("No Records Found", { exact: true }),
    ).toBeVisible();
    await expect(
      sheet.getByText("0 Diagnoses Selected", { exact: true }),
    ).toBeVisible();
    await expect(
      sheet.getByRole("button", { name: "Add Selected" }),
    ).toBeDisabled();
  });
});
