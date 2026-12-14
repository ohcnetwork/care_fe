import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { format, startOfDay, subDays } from "date-fns";
import { FACILITY_TIME_ZONE } from "tests/helper/appointments";
import {
  CLINICAL_VALUE_SETS,
  listConditions,
  nthValueSetCoding,
  seedSymptom,
} from "tests/helper/clinicalRecords";
import {
  chooseOption,
  chooseRowAction,
  clinicalPanel,
  closePopup,
  encounterPath,
  expectFutureDaysBlocked,
  formRow,
  historyTab,
  openRowMenu,
  panelItem,
  rowActions,
  rowSelect,
  updatesUrl,
  visibleText,
  waitForFormRows,
} from "tests/helper/clinicalRecordsUi";
import {
  BODY_SITES,
  changeBodySite,
  savedBodySite,
  setBodySite,
} from "tests/helper/conditionBodySite";
import {
  createQuestionnaireEncounter,
  submitAndExpectSuccess,
} from "tests/helper/questionnaire";
import { valueSetColumn } from "tests/helper/ui";
import { firstValueSetDisplay } from "tests/helper/valueSet";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// Symptom form row cells: symptom (with body site), onset date, status,
// severity, verification, actions.
const ONSET = 1;
const STATUS = 2;
const SEVERITY = 3;
const VERIFICATION = 4;

async function selectSymptom(page: Page, name: string) {
  await page
    .getByRole("combobox")
    .filter({ hasText: /Add (another )?Symptom/i })
    .click();
  await page.getByPlaceholder(/Add (another )?Symptom/i).fill(name);
  await valueSetColumn(page.locator("body"), "search")
    .getByRole("option", { name, exact: true })
    .click();
}

test.describe("Symptom Questionnaire", () => {
  let facilityId: string;
  let questionnaireUrl: string;
  let patientId: string;
  let encounterId: string;
  let symptomName: string;

  async function openForm(page: Page) {
    // The form seeds its rows from this encounter's saved symptoms; wait for
    // that list so every test edits a fully loaded form.
    const savedSymptoms = waitForFormRows(
      page,
      "symptom",
      patientId,
      encounterId,
    );
    await page.goto(questionnaireUrl);
    await savedSymptoms;
  }

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
    symptomName = await firstValueSetDisplay("system-symptom-code", facilityId);
    questionnaireUrl = `${encounterPath(facilityId, patientId, encounterId)}/questionnaire/symptom`;
  });

  test("records a symptom's status, severity and verification and lists them in the history sheet", async ({
    page,
  }) => {
    const status = "Recurrence";
    const severity = "Severe";
    const verification = "Provisional";
    await openForm(page);
    await selectSymptom(page, symptomName);
    const symptomRow = formRow(page, symptomName);

    await chooseOption(page, rowSelect(symptomRow, STATUS), status);
    await chooseOption(page, rowSelect(symptomRow, SEVERITY), severity);
    await chooseOption(page, rowSelect(symptomRow, VERIFICATION), verification);

    await submitAndExpectSuccess(page);

    await openForm(page);
    await page.getByRole("button", { name: "Symptom History" }).click();

    const symptomHistoryDialog = page.getByRole("dialog", {
      name: "Past Symptoms",
    });
    await symptomHistoryDialog.waitFor({ state: "visible" });

    // Each date group renders its OWN <tbody data-slot="table-body">
    // (HistoricalRecordSelector/index.tsx) — target the symptom's row.
    const symptomHistoryRow = symptomHistoryDialog
      .getByRole("row")
      .filter({ has: page.getByText(symptomName, { exact: true }) });

    await expect(symptomHistoryRow).toHaveCount(1);
    await expect(
      symptomHistoryRow.getByRole("cell", { name: status, exact: true }),
    ).toBeVisible();
    await expect(
      symptomHistoryRow.getByRole("cell", { name: severity, exact: true }),
    ).toBeVisible();
    await expect(
      symptomHistoryRow.getByRole("cell", { name: verification, exact: true }),
    ).toBeVisible();
  });

  test("verify duplicate symptom cannot be added", async ({ page }) => {
    await openForm(page);
    await selectSymptom(page, symptomName);
    await submitAndExpectSuccess(page);

    await openForm(page);
    // The saved symptom is back in the form, so the duplicate check has the
    // existing row to compare against.
    await expect(page.getByRole("row", { name: symptomName })).toBeVisible();

    await selectSymptom(page, symptomName);

    await expect(
      page
        .getByRole("region", { name: "Notifications alt+T" })
        .getByRole("listitem")
        .filter({ hasText: "Symptom already exists!" }),
    ).toBeVisible();
  });

  test("records and changes a body site", async ({ page }) => {
    const [firstSite, secondSite] = BODY_SITES;
    const bodySite = () =>
      savedBodySite("symptom", patientId, encounterId, symptomName);
    const symptomRow = page.getByRole("row", { name: symptomName });

    await test.step("Record a body site", async () => {
      await openForm(page);
      await selectSymptom(page, symptomName);
      await setBodySite(page, symptomRow, firstSite);
      await submitAndExpectSuccess(page);
      await expect.poll(bodySite).toBe(firstSite);
    });

    await test.step("Change the saved body site", async () => {
      await openForm(page);
      // The backend can't clear a saved site, so it offers no remove button.
      await expect(
        symptomRow.getByRole("button", { name: "Remove", exact: true }),
      ).toHaveCount(0);
      await changeBodySite(page, symptomRow, firstSite, secondSite);
      await submitAndExpectSuccess(page);
      await expect.poll(bodySite).toBe(secondSite);
    });
  });

  test("records a body site from the mobile add sheet", async ({ page }) => {
    const [site] = BODY_SITES;
    await page.setViewportSize({ width: 375, height: 812 });

    await test.step("Pick a body site in the add sheet and save", async () => {
      await openForm(page);
      await selectSymptom(page, symptomName);
      const sheet = page.getByRole("dialog", { name: symptomName });
      await setBodySite(page, sheet, site);
      await sheet.getByRole("button", { name: "Done" }).click();
      await submitAndExpectSuccess(page);
      await expect
        .poll(() =>
          savedBodySite("symptom", patientId, encounterId, symptomName),
        )
        .toBe(site);
    });

    await test.step("Show the site on the saved card after reload", async () => {
      await openForm(page);
      await expect(
        page.getByText(new RegExp(`^${site} · Onset`)),
      ).toBeVisible();
    });
  });

  test("a saved symptom shows on the Symptoms panel and Past Symptoms", async ({
    page,
  }) => {
    const note = faker.lorem.sentence();
    const row = formRow(page, symptomName);
    const panel = clinicalPanel(page, "Symptoms");

    await test.step("Open the form from the Add Symptom quick action", async () => {
      await page.goto(
        `${encounterPath(facilityId, patientId, encounterId)}/updates`,
      );
      const rows = waitForFormRows(page, "symptom", patientId, encounterId);
      await page
        .getByRole("region", { name: "Quick Actions" })
        .getByRole("link", { name: "Add Symptom", exact: true })
        .click();
      await rows;
      await expect(
        page.getByRole("heading", { name: "Symptom", level: 2 }),
      ).toBeVisible();
    });

    await test.step("A new symptom is active, moderate and confirmed, with onset today", async () => {
      await selectSymptom(page, symptomName);
      await expect(rowSelect(row, STATUS)).toHaveText("Active");
      await expect(rowSelect(row, SEVERITY)).toHaveText("Moderate");
      await expect(rowSelect(row, VERIFICATION)).toHaveText("Confirmed");
      const onset = row.getByRole("cell").nth(ONSET).getByRole("button");
      await expect(onset).toHaveText(format(new Date(), "PPP"));
      await expectFutureDaysBlocked(page, onset);

      await rowSelect(row, VERIFICATION).click();
      await expect(
        page.getByRole("option", { name: "Refuted", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("option", { name: "Entered in Error" }),
      ).toHaveCount(0);
      await closePopup(page);
    });

    await test.step("Add a note and save", async () => {
      await chooseRowAction(page, row, "Add notes");
      await page
        .getByRole("textbox", { name: "Enter additional notes" })
        .fill(note);
      await submitAndExpectSuccess(page);
      await expect(page).toHaveURL(updatesUrl(encounterId));
    });

    await test.step("The Symptoms panel lists it with its note", async () => {
      const item = panelItem(panel, symptomName);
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
      await expect(visibleText(tab, symptomName)).toBeVisible();
      await expect(visibleText(tab, "Active")).toBeVisible();
      await expect(visibleText(tab, "Moderate")).toBeVisible();
      await expect(visibleText(tab, "Confirmed")).toBeVisible();
    });

    await test.step("The saved record has the defaults and the note", async () => {
      const [saved, ...others] = await listConditions(patientId, "symptom");
      expect(others).toEqual([]);
      expect(saved).toMatchObject({
        encounter: encounterId,
        clinical_status: "active",
        severity: "moderate",
        verification_status: "confirmed",
        note,
      });
      expect(saved.onset?.onset_datetime?.slice(0, 10)).toBe(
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
    const row = formRow(page, code.display);
    const seeded = await seedSymptom(patientId, encounterId, {
      code,
      severity: "moderate",
      note: oldNote,
      onsetDateTime: startOfDay(subDays(new Date(), 3)).toISOString(),
    });

    await test.step("The saved row is prefilled and its onset date is locked", async () => {
      await openForm(page);
      await expect(rowSelect(row, STATUS)).toHaveText("Active");
      await expect(rowSelect(row, SEVERITY)).toHaveText("Moderate");
      await expect(rowSelect(row, VERIFICATION)).toHaveText("Confirmed");
      const onset = row.getByRole("cell").nth(ONSET).getByRole("button");
      await expect(onset).toBeDisabled();
      await expect(onset).not.toHaveText("Pick a date");
      await expect(
        page.getByRole("textbox", { name: "Enter additional notes" }),
      ).toHaveValue(oldNote);
    });

    await test.step("Change status, severity, verification and note; save", async () => {
      await chooseOption(page, rowSelect(row, STATUS), "Recurrence");
      await chooseOption(page, rowSelect(row, SEVERITY), "Severe");
      await chooseOption(page, rowSelect(row, VERIFICATION), "Differential");
      await page
        .getByRole("textbox", { name: "Enter additional notes" })
        .fill(newNote);
      await submitAndExpectSuccess(page);
    });

    await test.step("The changes show after a reload", async () => {
      await openForm(page);
      await expect(rowSelect(row, STATUS)).toHaveText("Recurrence");
      await expect(rowSelect(row, SEVERITY)).toHaveText("Severe");
      await expect(rowSelect(row, VERIFICATION)).toHaveText("Differential");
      await expect(
        page.getByRole("textbox", { name: "Enter additional notes" }),
      ).toHaveValue(newNote);
    });

    await test.step("The Symptoms panel shows the new values", async () => {
      await page.goto(
        `${encounterPath(facilityId, patientId, encounterId)}/updates`,
      );
      const item = panelItem(clinicalPanel(page, "Symptoms"), code.display);
      await expect(item.getByText("Severe", { exact: true })).toBeVisible();
      await expect(
        item.getByText("Differential", { exact: true }),
      ).toBeVisible();
      await expect(item.getByText("Recurrence", { exact: true })).toBeVisible();
    });

    await test.step("The record changed; its onset did not", async () => {
      const [saved] = await listConditions(patientId, "symptom");
      expect(saved).toMatchObject({
        id: seeded.id,
        clinical_status: "recurrence",
        severity: "severe",
        verification_status: "differential",
        note: newNote,
      });
      // The form saves the onset as a day, which the backend stores at
      // midnight in the facility's time zone: compare the day there.
      const onsetDay = (onset?: string) =>
        new Date(onset ?? "").toLocaleDateString("en-CA", {
          timeZone: FACILITY_TIME_ZONE,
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
    const removedRow = formRow(page, removed.display);
    const keptRow = formRow(page, kept.display);
    const panel = clinicalPanel(page, "Symptoms");
    // The form sends every saved row back, so seed them as the form would
    // save them: with an onset date and a severity.
    const onsetDateTime = startOfDay(new Date()).toISOString();
    await seedSymptom(patientId, encounterId, {
      code: removed,
      severity: "mild",
      onsetDateTime,
    });
    await seedSymptom(patientId, encounterId, {
      code: kept,
      severity: "mild",
      onsetDateTime,
    });

    await test.step("Remove Symptom marks the saved row Entered in Error", async () => {
      await openForm(page);
      await chooseRowAction(page, removedRow, "Remove Symptom");
      // A saved symptom stays in the form, marked rather than dropped.
      await expect(rowSelect(removedRow, VERIFICATION)).toHaveText(
        "Entered in Error",
      );
      await openRowMenu(page, removedRow);
      await expect(
        page.getByRole("menuitem", { name: "Already marked as error" }),
      ).toBeDisabled();
      await closePopup(page);
      await submitAndExpectSuccess(page);
      await expect(page).toHaveURL(updatesUrl(encounterId));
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
      await expect(rowSelect(removedRow, VERIFICATION)).toHaveText(
        "Entered in Error",
      );
      for (const cell of [STATUS, SEVERITY, VERIFICATION]) {
        await expect(rowSelect(removedRow, cell)).toBeDisabled();
        await expect(rowSelect(keptRow, cell)).toBeEnabled();
      }
      await expect(rowActions(removedRow)).toBeDisabled();
    });

    await test.step("The Symptom History sheet leaves it out", async () => {
      await page.getByRole("button", { name: "Symptom History" }).click();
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
      const [record] = await listConditions(patientId, "symptom", {
        verification_status: "entered_in_error",
      });
      expect(record.code.display).toBe(removed.display);
    });
  });
});
