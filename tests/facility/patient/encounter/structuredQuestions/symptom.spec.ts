import { faker } from "@faker-js/faker";
import { type Page, expect, test } from "@playwright/test";
import { format, startOfDay, subDays } from "date-fns";
import { FACILITY_TIME_ZONE } from "tests/helper/appointments";
import {
  CLINICAL_VALUE_SETS,
  listConditions,
  nthValueSetCoding,
  nthValueSetDisplay,
  seedSymptom,
} from "tests/helper/clinicalRecords";
import {
  clinicalPanel,
  encounterPath,
  historyTab,
  panelItem,
  updatesUrl,
  visibleText,
  waitForFormRows,
} from "tests/helper/clinicalRecordsUi";
import {
  addField,
  conditionRow,
  noteField,
  notePreview,
  openConditionForm,
  optionByLabel,
  pickCondition,
  rowActions,
  rowField,
} from "tests/helper/conditionQuestion";
import {
  createQuestionnaireEncounter,
  submitAndExpectSuccess,
} from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";

import { conditionQuestionSuite } from "./conditionQuestionSuite";

test.use({ storageState: "tests/.auth/user.json" });

// The Diagnosis question shares this layout and suite (diagnosis.spec.ts).
conditionQuestionSuite("symptom");

/**
 * The day of a saved onset. The form saves the onset as a day, which the
 * backend stores at midnight in the facility's time zone: read the day there.
 */
const onsetDay = (onset?: string | null) =>
  new Date(onset ?? "").toLocaleDateString("en-CA", {
    timeZone: FACILITY_TIME_ZONE,
  });

test.describe("Symptoms on the encounter", () => {
  let facilityId: string;
  let ids: { patientId: string; encounterId: string };
  let url: string;

  const openForm = (page: Page) => openConditionForm(page, "symptom", url, ids);

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ids = await createQuestionnaireEncounter(facilityId);
    url = `${encounterPath(facilityId, ids.patientId, ids.encounterId)}/questionnaire/symptom`;
  });

  test("a saved symptom shows on the Symptoms panel and Past Symptoms", async ({
    page,
  }) => {
    const symptom = await nthValueSetDisplay(CLINICAL_VALUE_SETS.symptom, 0);
    const note = faker.lorem.sentence();
    const panel = clinicalPanel(page, "Symptoms");

    await test.step("Open the form from the Add Symptom quick action", async () => {
      await page.goto(
        `${encounterPath(facilityId, ids.patientId, ids.encounterId)}/updates`,
      );
      const rows = waitForFormRows(
        page,
        "symptom",
        ids.patientId,
        ids.encounterId,
      );
      await page
        .getByRole("region", { name: "Quick Actions" })
        .getByRole("link", { name: "Add Symptom", exact: true })
        .click();
      await rows;
      await expect(addField(page, "symptom")).toBeVisible();
    });

    await test.step("Add a symptom with a note and save", async () => {
      await pickCondition(page, "symptom", symptom);
      await noteField(page, symptom).fill(note);
      await submitAndExpectSuccess(page);
      await expect(page).toHaveURL(updatesUrl(ids.encounterId));
    });

    await test.step("The Symptoms panel lists it with its note", async () => {
      const item = panelItem(panel, symptom);
      await expect(item.getByText("Moderate", { exact: true })).toBeVisible();
      await expect(item.getByText(/^Onset /)).toBeVisible();
      await expect(
        panel.getByText("1 recorded", { exact: true }),
      ).toBeVisible();
      await item
        .getByRole("button", { name: "More Actions, Has Note" })
        .click();
      await page.getByRole("menuitem", { name: "See Note" }).click();
      await expect(item.getByText(note, { exact: true })).toBeVisible();
    });

    await test.step("Past Symptoms lists it", async () => {
      await panel.getByRole("link", { name: "View History" }).click();
      const tab = historyTab(page, "Past Symptoms");
      await expect(visibleText(tab, symptom)).toBeVisible();
      await expect(visibleText(tab, "Active")).toBeVisible();
      await expect(visibleText(tab, "Moderate")).toBeVisible();
      await expect(visibleText(tab, "Confirmed")).toBeVisible();
    });

    await test.step("The saved record has the defaults, today's onset and the note", async () => {
      const [saved, ...others] = await listConditions(ids.patientId, "symptom");
      expect(others).toEqual([]);
      expect(saved).toMatchObject({
        encounter: ids.encounterId,
        clinical_status: "active",
        severity: "moderate",
        verification_status: "confirmed",
        note,
      });
      expect(onsetDay(saved.onset?.onset_datetime)).toBe(
        format(new Date(), "yyyy-MM-dd"),
      );
    });
  });

  test("updates a saved symptom; its onset date is locked", async ({
    page,
  }) => {
    const code = await nthValueSetCoding(CLINICAL_VALUE_SETS.symptom, 0);
    const oldNote = faker.lorem.sentence();
    const newNote = faker.lorem.sentence();
    const row = conditionRow(page, code.display);
    const seeded = await seedSymptom(ids.patientId, ids.encounterId, {
      code,
      severity: "moderate",
      note: oldNote,
      onsetDateTime: startOfDay(subDays(new Date(), 3)).toISOString(),
    });

    await test.step("The saved row is prefilled and its onset date is locked", async () => {
      await openForm(page);
      await expect(rowField(row, "Status")).toContainText("Active");
      await expect(rowField(row, "Severity")).toContainText("Moderate");
      await expect(rowField(row, "Verification")).toContainText("Confirmed");
      const onset = row.locator('[data-col="onset"]');
      await expect(onset.getByRole("button")).toHaveCount(0);
      await expect(onset).toContainText("Recorded earlier, can't be changed");
      await expect(notePreview(page, code.display)).toContainText(oldNote);
    });

    await test.step("Change the note, status, severity and verification; save", async () => {
      await notePreview(page, code.display).click();
      await noteField(page, code.display).fill(newNote);

      await rowField(row, "Status").click();
      await optionByLabel(page, "Recurrence").click();
      await expect(rowField(row, "Status")).toContainText("Recurrence");

      await rowField(row, "Severity").click();
      await page.getByRole("option", { name: "Severe", exact: true }).click();
      await expect(rowField(row, "Severity")).toContainText("Severe");

      await rowField(row, "Verification").click();
      await optionByLabel(page, "Differential").click();
      await expect(rowField(row, "Verification")).toContainText("Differential");

      await submitAndExpectSuccess(page);
    });

    await test.step("The changes show after a reload", async () => {
      await openForm(page);
      await expect(rowField(row, "Status")).toContainText("Recurrence");
      await expect(rowField(row, "Severity")).toContainText("Severe");
      await expect(rowField(row, "Verification")).toContainText("Differential");
      await expect(notePreview(page, code.display)).toContainText(newNote);
    });

    await test.step("The Symptoms panel shows the new values", async () => {
      await page.goto(
        `${encounterPath(facilityId, ids.patientId, ids.encounterId)}/updates`,
      );
      const item = panelItem(clinicalPanel(page, "Symptoms"), code.display);
      await expect(item.getByText("Severe", { exact: true })).toBeVisible();
      await expect(
        item.getByText("Differential", { exact: true }),
      ).toBeVisible();
      await expect(item.getByText("Recurrence", { exact: true })).toBeVisible();
    });

    await test.step("The record changed; its onset did not", async () => {
      const [saved] = await listConditions(ids.patientId, "symptom");
      expect(saved).toMatchObject({
        id: seeded.id,
        clinical_status: "recurrence",
        severity: "severe",
        verification_status: "differential",
        note: newNote,
      });
      expect(onsetDay(saved.onset?.onset_datetime)).toBe(
        onsetDay(seeded.onset?.onset_datetime),
      );
    });
  });

  test("marks a saved symptom entered in error and drops it from the panel, history and the history sheet", async ({
    page,
  }) => {
    const removed = await nthValueSetCoding(CLINICAL_VALUE_SETS.symptom, 0);
    const kept = await nthValueSetCoding(CLINICAL_VALUE_SETS.symptom, 1);
    const removedRow = conditionRow(page, removed.display);
    const keptRow = conditionRow(page, kept.display);
    const panel = clinicalPanel(page, "Symptoms");
    // The form sends every saved row back, so seed them as the form would
    // save them: with an onset date and a severity.
    const onsetDateTime = startOfDay(new Date()).toISOString();
    await seedSymptom(ids.patientId, ids.encounterId, {
      code: removed,
      severity: "mild",
      onsetDateTime,
    });
    await seedSymptom(ids.patientId, ids.encounterId, {
      code: kept,
      severity: "mild",
      onsetDateTime,
    });

    await test.step("Mark the saved symptom entered in error and save", async () => {
      await openForm(page);
      await rowActions(removedRow).click();
      await page
        .getByRole("menuitem", { name: "Mark as entered in error" })
        .click();
      // A saved symptom stays in the form, marked rather than dropped.
      await expect(rowField(removedRow, "Verification")).toContainText(
        "Entered in Error",
      );
      await expect(rowActions(removedRow)).toBeDisabled();
      await submitAndExpectSuccess(page);
      await expect(page).toHaveURL(updatesUrl(ids.encounterId));
    });

    await test.step("The Symptoms panel lists only the other symptom", async () => {
      await expect(panelItem(panel, kept.display)).toBeVisible();
      await expect(panelItem(panel, removed.display)).toHaveCount(0);
      await expect(
        panel.getByText("1 recorded", { exact: true }),
      ).toBeVisible();
    });

    await test.step("Past Symptoms leaves it out", async () => {
      await panel.getByRole("link", { name: "View History" }).click();
      const tab = historyTab(page, "Past Symptoms");
      await expect(visibleText(tab, kept.display)).toBeVisible();
      await expect(tab.getByText(removed.display, { exact: true })).toHaveCount(
        0,
      );
    });

    await test.step("The reopened form keeps the row, locked", async () => {
      await openForm(page);
      await expect(rowField(removedRow, "Verification")).toContainText(
        "Entered in Error",
      );
      for (const field of ["Status", "Severity", "Verification"] as const) {
        await expect(rowField(removedRow, field)).toBeDisabled();
        await expect(rowField(keptRow, field)).toBeEnabled();
      }
      await expect(rowActions(removedRow)).toBeDisabled();
    });

    await test.step("The Symptom History sheet leaves it out", async () => {
      await page
        .getByRole("button", { name: "Symptom History", exact: true })
        .click();
      const sheet = page.getByRole("dialog", { name: "Past Symptoms" });
      await expect(
        sheet
          .getByRole("row")
          .filter({ has: page.getByText(kept.display, { exact: true }) }),
      ).toBeVisible();
      await expect(
        sheet.getByText(removed.display, { exact: true }),
      ).toHaveCount(0);
    });

    await test.step("The record is kept as entered in error", async () => {
      const [record] = await listConditions(ids.patientId, "symptom", {
        verification_status: "entered_in_error",
      });
      expect(record.code.display).toBe(removed.display);
    });
  });
});
