import { type Page, expect, test } from "@playwright/test";
import { format, startOfDay, subDays } from "date-fns";
import {
  CLINICAL_VALUE_SETS,
  listConditions,
  nthValueSetCoding,
  nthValueSetDisplay,
  seedDiagnosis,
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
  panelItem,
  pickCode,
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
  submitForm,
} from "tests/helper/questionnaire";
import { expectToast, valueSetColumn } from "tests/helper/ui";
import { firstValueSetDisplay } from "tests/helper/valueSet";
import { getFacilityId } from "tests/support/facilityId";

// Use the authenticated state
test.use({ storageState: "tests/.auth/user.json" });
let facilityId: string;
let diagnosisName: string;
let questionnaireUrl: string;
let patientId: string;
let encounterId: string;

// Diagnosis form row cells: diagnosis (with category and body site), onset
// date, status, severity, verification, actions.
const ONSET = 1;
const STATUS = 2;
const SEVERITY = 3;
const VERIFICATION = 4;

async function openForm(page: Page) {
  // The form seeds its rows from this encounter's saved diagnoses; wait for
  // that list so every test edits a fully loaded form.
  const savedDiagnoses = waitForFormRows(
    page,
    "diagnosis",
    patientId,
    encounterId,
  );
  await page.goto(questionnaireUrl);
  await savedDiagnoses;
}

async function addDiagnosis(page: Page, severity?: string) {
  await page
    .getByRole("combobox")
    .filter({ hasText: /Add (another )?Diagnosis/i })
    .click();
  await page.getByPlaceholder(/Add (another )?Diagnosis/i).fill(diagnosisName);
  await valueSetColumn(page.locator("body"), "search")
    .getByRole("option", { name: diagnosisName, exact: true })
    .click();

  if (severity) {
    await chooseOption(
      page,
      rowSelect(formRow(page, diagnosisName), SEVERITY),
      severity,
    );
    await submitAndExpectSuccess(page);
  }
}

/** Waits for the Diagnoses panel's list of active diagnoses. */
function waitForActiveDiagnoses(page: Page) {
  return page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === `/api/v1/patient/${patientId}/diagnosis/` &&
      url.searchParams.get("encounter") === encounterId &&
      url.searchParams.get("clinical_status") === "active,recurrence,relapse"
    );
  });
}

test.describe("Diagnosis", () => {
  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
    diagnosisName = await firstValueSetDisplay(
      "system-condition-code",
      facilityId,
    );

    questionnaireUrl = `${encounterPath(facilityId, patientId, encounterId)}/questionnaire/diagnosis`;
    await openForm(page);
  });

  test("records a diagnosis's status, severity and verification and lists them in the history sheet", async ({
    page,
  }) => {
    const status = "Remission";
    const severity = "Mild";
    const verification = "Differential";
    await addDiagnosis(page);

    const diagnosisRow = formRow(page, diagnosisName);
    await chooseOption(page, rowSelect(diagnosisRow, STATUS), status);
    await chooseOption(page, rowSelect(diagnosisRow, SEVERITY), severity);
    await chooseOption(
      page,
      rowSelect(diagnosisRow, VERIFICATION),
      verification,
    );

    await submitAndExpectSuccess(page);

    await openForm(page);
    await page.getByRole("button", { name: "Diagnosis History" }).click();

    const historyDialog = page.getByRole("dialog", { name: "Past Diagnoses" });
    await historyDialog.waitFor({ state: "visible" });

    // Each date group renders its OWN <tbody data-slot="table-body">
    // (HistoricalRecordSelector/index.tsx) — target the diagnosis's row.
    const diagnosisHistoryRow = historyDialog
      .getByRole("row")
      .filter({ has: page.getByText(diagnosisName, { exact: true }) });

    await expect(diagnosisHistoryRow).toHaveCount(1);
    await expect(
      diagnosisHistoryRow.getByRole("cell", { name: status, exact: true }),
    ).toBeVisible();
    await expect(
      diagnosisHistoryRow.getByRole("cell", { name: severity, exact: true }),
    ).toBeVisible();
    await expect(
      diagnosisHistoryRow.getByRole("cell", {
        name: verification,
        exact: true,
      }),
    ).toBeVisible();
  });

  test("verify duplicate diagnosis cannot be added", async ({ page }) => {
    await addDiagnosis(page);
    await submitAndExpectSuccess(page);

    await openForm(page);
    // The saved diagnosis is back in the form, so the duplicate check has
    // the existing row to compare against.
    await expect(page.getByRole("row", { name: diagnosisName })).toBeVisible();

    await addDiagnosis(page);

    await expect(
      page
        .getByRole("region", { name: "Notifications alt+T" })
        .getByRole("listitem")
        .filter({ hasText: "Diagnosis already exists" }),
    ).toBeVisible();
  });

  test("add and display diagnosis with severity", async ({ page }) => {
    await addDiagnosis(page, "Severe");
    await expect(page).toHaveURL(updatesUrl(encounterId));

    const diagnosisSummary = panelItem(
      clinicalPanel(page, "Diagnoses"),
      diagnosisName,
    );
    await expect(diagnosisSummary).toBeVisible();
    await expect(
      diagnosisSummary.getByText("Severe", { exact: true }),
    ).toBeVisible();
    await expect(diagnosisSummary.getByText(/^Onset\b/)).toBeVisible();

    await openForm(page);
    await page.getByRole("button", { name: "Diagnosis History" }).click();
    const historyRow = page
      .getByRole("dialog", { name: "Past Diagnoses" })
      .getByRole("row")
      .filter({ has: page.getByText(diagnosisName, { exact: true }) });
    await expect(historyRow.getByText("Severe", { exact: true })).toBeVisible();
    await expect(
      historyRow.getByText("Confirmed", { exact: true }),
    ).toBeVisible();
  });

  test("records and changes a body site", async ({ page }) => {
    const [firstSite, secondSite] = BODY_SITES;
    const bodySite = () =>
      savedBodySite("diagnosis", patientId, encounterId, diagnosisName);
    const diagnosisRow = page.getByRole("row", { name: diagnosisName });

    await test.step("Record a body site", async () => {
      await addDiagnosis(page);
      await setBodySite(page, diagnosisRow, firstSite);
      await submitAndExpectSuccess(page);
      await expect.poll(bodySite).toBe(firstSite);
    });

    await test.step("Change the saved body site", async () => {
      await openForm(page);
      // The backend can't clear a saved site, so it offers no remove button.
      await expect(
        diagnosisRow.getByRole("button", { name: "Remove", exact: true }),
      ).toHaveCount(0);
      await changeBodySite(page, diagnosisRow, firstSite, secondSite);
      await submitAndExpectSuccess(page);
      await expect.poll(bodySite).toBe(secondSite);
    });
  });

  test("records a body site from the mobile add sheet", async ({ page }) => {
    const [site] = BODY_SITES;
    await page.setViewportSize({ width: 375, height: 812 });

    await test.step("Pick a body site in the add sheet and save", async () => {
      await addDiagnosis(page);
      const sheet = page.getByRole("dialog", { name: diagnosisName });
      await setBodySite(page, sheet, site);
      await sheet.getByRole("button", { name: "Done" }).click();
      await submitAndExpectSuccess(page);
      await expect
        .poll(() =>
          savedBodySite("diagnosis", patientId, encounterId, diagnosisName),
        )
        .toBe(site);
    });

    await test.step("Show the site on the saved card after reload", async () => {
      await openForm(page);
      await expect(page.getByText(site, { exact: true })).toBeVisible();
    });
  });

  test("lists only Active, Recurrence and Relapse diagnoses on the panel and Past Diagnoses", async ({
    page,
  }) => {
    const active = await nthValueSetDisplay(CLINICAL_VALUE_SETS.diagnosis, 0);
    const resolved = await nthValueSetDisplay(CLINICAL_VALUE_SETS.diagnosis, 1);
    const activeRow = formRow(page, active);
    const resolvedRow = formRow(page, resolved);
    const panel = clinicalPanel(page, "Diagnoses");

    await test.step("Open the form from the Add Diagnosis quick action", async () => {
      await page.goto(
        `${encounterPath(facilityId, patientId, encounterId)}/updates`,
      );
      const rows = waitForFormRows(page, "diagnosis", patientId, encounterId);
      await page
        .getByRole("region", { name: "Quick Actions" })
        .getByRole("link", { name: "Add Diagnosis", exact: true })
        .click();
      await rows;
      await expect(
        page.getByRole("heading", { name: "Diagnosis", level: 2 }),
      ).toBeVisible();
    });

    await test.step("A new diagnosis is active, moderate and confirmed, with onset today", async () => {
      await pickCode(page, "diagnosis", active);
      await expect(rowSelect(activeRow, STATUS)).toHaveText("Active");
      await expect(rowSelect(activeRow, SEVERITY)).toHaveText("Moderate");
      await expect(rowSelect(activeRow, VERIFICATION)).toHaveText("Confirmed");
      const onset = activeRow.getByRole("cell").nth(ONSET).getByRole("button");
      await expect(onset).toHaveText(format(new Date(), "PPP"));
      await expectFutureDaysBlocked(page, onset);

      await rowSelect(activeRow, VERIFICATION).click();
      await expect(
        page.getByRole("option", { name: "Refuted", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("option", { name: "Entered in Error" }),
      ).toHaveCount(0);
      await closePopup(page);
    });

    await test.step("Add a second, resolved diagnosis and save", async () => {
      await pickCode(page, "diagnosis", resolved);
      await chooseOption(page, rowSelect(resolvedRow, STATUS), "Resolved");
      await submitAndExpectSuccess(page);
      await expect(page).toHaveURL(updatesUrl(encounterId));
    });

    await test.step("The panel lists only the active diagnosis and counts the resolved one", async () => {
      await expect(panelItem(panel, active)).toBeVisible();
      await expect(panelItem(panel, resolved)).toHaveCount(0);
      await expect(
        panel.getByText("1 active · 1 resolved", { exact: true }),
      ).toBeVisible();
    });

    await test.step("Past Diagnoses lists only the active diagnosis", async () => {
      await panel.getByRole("link", { name: "View History" }).click();
      const tab = historyTab(page, "Past Diagnoses");
      await expect(visibleText(tab, active)).toBeVisible();
      await expect(tab.getByText(resolved, { exact: true })).toHaveCount(0);
    });

    await test.step("The form and the history sheet still list both", async () => {
      await openForm(page);
      await expect(rowSelect(activeRow, STATUS)).toHaveText("Active");
      await expect(rowSelect(resolvedRow, STATUS)).toHaveText("Resolved");
      await page.getByRole("button", { name: "Diagnosis History" }).click();
      const sheet = page.getByRole("dialog", { name: "Past Diagnoses" });
      const sheetRow = (name: string) =>
        sheet
          .getByRole("row")
          .filter({ has: page.getByText(name, { exact: true }) });
      await expect(
        sheetRow(active).getByRole("cell", { name: "Active", exact: true }),
      ).toBeVisible();
      await expect(
        sheetRow(resolved).getByRole("cell", {
          name: "Resolved",
          exact: true,
        }),
      ).toBeVisible();
    });
  });

  test("resolving a saved diagnosis hides the panel; an unchanged save sends nothing", async ({
    page,
  }) => {
    const code = await nthValueSetCoding(CLINICAL_VALUE_SETS.diagnosis, 0);
    const row = formRow(page, code.display);
    await seedDiagnosis(patientId, encounterId, {
      code,
      severity: "moderate",
      onsetDateTime: startOfDay(subDays(new Date(), 2)).toISOString(),
    });

    await test.step("Saving the form unchanged sends nothing", async () => {
      await openForm(page);
      await expect(rowSelect(row, STATUS)).toHaveText("Active");
      const writes: string[] = [];
      page.on("request", (request) => {
        if (request.method() === "POST") writes.push(request.url());
      });
      await submitForm(page);
      await expectToast(
        page,
        "Nothing to submit yet — answer at least one question",
      );
      expect(writes).toEqual([]);
    });

    await test.step("Resolve it and save", async () => {
      await chooseOption(page, rowSelect(row, STATUS), "Resolved");
      const activeList = waitForActiveDiagnoses(page);
      await submitAndExpectSuccess(page);
      await expect(page).toHaveURL(updatesUrl(encounterId));
      expect((await (await activeList).json()).count).toBe(0);
    });

    await test.step("With nothing active, the Diagnoses panel is hidden", async () => {
      await expect(
        page
          .getByRole("region", { name: "Quick Actions" })
          .getByRole("link", { name: "Add Diagnosis", exact: true }),
      ).toBeVisible();
      await expect(clinicalPanel(page, "Diagnoses")).toHaveCount(0);
      const [saved] = await listConditions(patientId, "diagnosis");
      expect(saved.clinical_status).toBe("resolved");
    });
  });

  test("marks a saved diagnosis entered in error and drops it from the panel, history and the history sheet", async ({
    page,
  }) => {
    const older = await nthValueSetCoding(CLINICAL_VALUE_SETS.diagnosis, 0);
    const newer = await nthValueSetCoding(CLINICAL_VALUE_SETS.diagnosis, 1);
    const newerRow = formRow(page, newer.display);
    const panel = clinicalPanel(page, "Diagnoses");
    await seedDiagnosis(patientId, encounterId, {
      code: older,
      severity: "moderate",
      onsetDateTime: startOfDay(subDays(new Date(), 5)).toISOString(),
    });
    await seedDiagnosis(patientId, encounterId, {
      code: newer,
      severity: "moderate",
      onsetDateTime: startOfDay(new Date()).toISOString(),
    });

    await test.step("Remove Diagnosis marks the saved row Entered in Error", async () => {
      await openForm(page);
      await chooseRowAction(page, newerRow, "Remove Diagnosis");
      // A saved diagnosis stays in the form, marked rather than dropped.
      await expect(rowSelect(newerRow, VERIFICATION)).toHaveText(
        "Entered in Error",
      );
      await submitAndExpectSuccess(page);
      await expect(page).toHaveURL(updatesUrl(encounterId));
    });

    await test.step("The Diagnoses panel lists only the other diagnosis", async () => {
      await expect(panelItem(panel, older.display)).toBeVisible();
      await expect(panelItem(panel, newer.display)).toHaveCount(0);
      await expect(panel.getByText("1 active", { exact: true })).toBeVisible();
    });

    await test.step("Past Diagnoses leaves it out", async () => {
      await panel.getByRole("link", { name: "View History" }).click();
      const tab = historyTab(page, "Past Diagnoses");
      await expect(visibleText(tab, older.display)).toBeVisible();
      await expect(tab.getByText(newer.display, { exact: true })).toHaveCount(
        0,
      );
    });

    await test.step("The Diagnosis History sheet leaves it out", async () => {
      await openForm(page);
      await page.getByRole("button", { name: "Diagnosis History" }).click();
      const sheet = page.getByRole("dialog", { name: "Past Diagnoses" });
      await expect(
        sheet
          .getByRole("row")
          .filter({ has: page.getByText(older.display, { exact: true }) }),
      ).toBeVisible();
      await expect(sheet.getByText(newer.display, { exact: true })).toHaveCount(
        0,
      );
    });

    await test.step("The record is kept as entered in error", async () => {
      const [record, ...others] = await listConditions(patientId, "diagnosis", {
        verification_status: "entered_in_error",
      });
      expect(others).toEqual([]);
      expect(record.code.display).toBe(newer.display);
    });
  });

  test("locks only the diagnosis marked entered in error, also when the rows are sorted by onset", async ({
    page,
  }) => {
    test.fixme(
      true,
      "App bug: expected the entered-in-error row locked and the other editable; actual: the entered-in-error row stays editable (and the other is locked). Rows render from `sortedDiagnoses` (onset order) but the lock reads `patientDiagnoses.results[index]` (server order) — src/components/Questionnaire/QuestionTypes/DiagnosisQuestion.tsx:376, :725, :748",
    );
    const older = await nthValueSetCoding(CLINICAL_VALUE_SETS.diagnosis, 0);
    const newer = await nthValueSetCoding(CLINICAL_VALUE_SETS.diagnosis, 1);
    const olderRow = formRow(page, older.display);
    const newerRow = formRow(page, newer.display);
    // Recorded in this order, the list API returns the newer record first,
    // while the form sorts its rows by onset date, oldest first.
    await seedDiagnosis(patientId, encounterId, {
      code: older,
      severity: "moderate",
      onsetDateTime: startOfDay(subDays(new Date(), 5)).toISOString(),
    });
    await seedDiagnosis(patientId, encounterId, {
      code: newer,
      severity: "moderate",
      verificationStatus: "entered_in_error",
      onsetDateTime: startOfDay(new Date()).toISOString(),
    });

    await openForm(page);
    await expect(rowSelect(newerRow, VERIFICATION)).toHaveText(
      "Entered in Error",
    );
    for (const cell of [STATUS, SEVERITY, VERIFICATION]) {
      await expect(rowSelect(newerRow, cell)).toBeDisabled();
      await expect(rowSelect(olderRow, cell)).toBeEnabled();
    }
    await expect(rowActions(newerRow)).toBeDisabled();
    await expect(rowActions(olderRow)).toBeEnabled();
  });
});
