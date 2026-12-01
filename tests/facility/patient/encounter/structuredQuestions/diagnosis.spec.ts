import { faker } from "@faker-js/faker";
import { type Page, expect, test } from "@playwright/test";
import {
  addBodySite,
  BODY_SITES,
  removeBodySite,
  savedBodySites,
} from "tests/helper/conditionBodySite";
import {
  createQuestionnaireEncounter,
  submitAndExpectSuccess,
} from "tests/helper/questionnaire";
import { valueSetColumn } from "tests/helper/ui";
import { firstValueSetDisplay } from "tests/helper/valueSet";
import { getFacilityId } from "tests/support/facilityId";

// Use the authenticated state
test.use({ storageState: "tests/.auth/user.json" });
let diagnosisName: string;
let questionnaireUrl: string;
let patientId: string;
let encounterId: string;
let status: string;
let verification: string;
let severity: string;

const DIAGNOSIS_CLINICAL_STATUS = [
  "Active",
  "Recurrence",
  "Relapse",
  "Inactive",
  "Remission",
  "Resolved",
];

const DIAGNOSIS_VERIFICATION_STATUS = [
  "Unconfirmed",
  "Provisional",
  "Differential",
  "Confirmed",
  "Refuted",
];

const DIAGNOSIS_SEVERITY = ["Mild", "Moderate", "Severe"];

async function openForm(page: Page) {
  // The form seeds its rows from this encounter's saved diagnoses; wait for
  // that list so every test edits a fully loaded form.
  const savedDiagnoses = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === `/api/v1/patient/${patientId}/diagnosis/` &&
      url.searchParams.get("encounter") === encounterId
    );
  });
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

  const diagnosisRow = page.getByRole("row", { name: diagnosisName });

  if (severity) {
    await diagnosisRow.getByRole("cell").nth(3).click();
    await page.getByRole("option", { name: severity }).click();
    await page.getByRole("button", { name: "Save Changes" }).click();
  }
}

test.describe("Diagnosis", () => {
  test.beforeEach(async ({ page }) => {
    const facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
    diagnosisName = await firstValueSetDisplay(
      "system-condition-code",
      facilityId,
    );

    status = faker.helpers.arrayElement(DIAGNOSIS_CLINICAL_STATUS);
    verification = faker.helpers.arrayElement(DIAGNOSIS_VERIFICATION_STATUS);
    severity = faker.helpers.arrayElement(DIAGNOSIS_SEVERITY);

    questionnaireUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/questionnaire/diagnosis`;
    await openForm(page);
  });

  test("should add diagnosis with all fields and verify it appears in diagnosis history", async ({
    page,
  }) => {
    await addDiagnosis(page);

    const diagnosisRow = page.getByRole("row", { name: diagnosisName });

    await diagnosisRow.getByRole("cell").nth(2).click();
    await page.getByRole("option", { name: status, exact: true }).click();

    await diagnosisRow.getByRole("cell").nth(3).click();
    await page.getByRole("option", { name: severity, exact: true }).click();

    await diagnosisRow.getByRole("cell").nth(4).click();
    await page.getByRole("option", { name: verification, exact: true }).click();
    await expect(diagnosisRow.getByRole("cell").nth(4)).toContainText(
      verification,
    );

    await page.getByRole("button", { name: "Save Changes" }).click();

    await expect(
      page.getByText("Questionnaire submitted successfully"),
    ).toBeVisible();

    await page.goto(questionnaireUrl);
    await page.getByRole("button", { name: "Diagnosis History" }).click();

    const historyDialog = page.getByRole("dialog", { name: "Past Diagnoses" });
    await historyDialog.waitFor({ state: "visible" });

    // Each date group renders its OWN <tbody data-slot="table-body">
    // (HistoricalRecordSelector/index.tsx) — a locator over that selector
    // alone strict-mode-violates the moment records span more than one
    // day. Target the specific row for the diagnosis JUST added instead.
    const diagnosisHistoryRow = historyDialog
      .locator("tr")
      .filter({ hasText: diagnosisName })
      .filter({ hasText: status });

    await expect(diagnosisHistoryRow.first()).toBeVisible();
    await expect(diagnosisHistoryRow.first()).toContainText(diagnosisName);
    await expect(diagnosisHistoryRow.first()).toContainText(status);
    await expect(diagnosisHistoryRow.first()).toContainText(severity);
    await expect(diagnosisHistoryRow.first()).toContainText(verification);
  });

  test("verify duplicate diagnosis cannot be added", async ({ page }) => {
    await addDiagnosis(page);
    await page.getByRole("button", { name: "Save Changes" }).click();

    await expect(
      page.getByText("Questionnaire submitted successfully"),
    ).toBeVisible();

    await page.goto(questionnaireUrl);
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
    await addDiagnosis(page, "severe");

    const diagnosisSummary = page
      .getByRole("region", { name: "Diagnoses", exact: true })
      .getByRole("listitem")
      .filter({ has: page.getByText(diagnosisName, { exact: true }) });
    await expect(diagnosisSummary).toBeVisible();
    await expect(
      diagnosisSummary.getByText("Severe", { exact: true }),
    ).toBeVisible();
    await expect(diagnosisSummary.getByText(/^Onset\b/)).toBeVisible();

    await page.goto(questionnaireUrl);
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

  test("records, changes and clears body sites", async ({ page }) => {
    const [firstSite, secondSite] = BODY_SITES;
    const bodySites = () =>
      savedBodySites("diagnosis", patientId, encounterId, diagnosisName);
    const diagnosisRow = page.getByRole("row", { name: diagnosisName });

    await addDiagnosis(page);
    await addBodySite(page, diagnosisRow, firstSite);
    await addBodySite(page, diagnosisRow, secondSite);
    await submitAndExpectSuccess(page);
    await expect.poll(bodySites).toEqual([firstSite, secondSite]);

    // Saved sites load back into the row; removing one updates the record.
    await openForm(page);
    await removeBodySite(diagnosisRow, firstSite);
    await submitAndExpectSuccess(page);
    await expect.poll(bodySites).toEqual([secondSite]);

    // Removing the last site clears it instead of keeping the stored value.
    await openForm(page);
    await removeBodySite(diagnosisRow, secondSite);
    await submitAndExpectSuccess(page);
    await expect.poll(bodySites).toEqual([]);
  });

  test("records a body site from the mobile add sheet", async ({ page }) => {
    const [bodySite] = BODY_SITES;
    await page.setViewportSize({ width: 375, height: 812 });

    await addDiagnosis(page);
    const sheet = page.getByRole("dialog", { name: diagnosisName });
    await addBodySite(page, sheet, bodySite);
    await sheet.getByRole("button", { name: "Done" }).click();
    await submitAndExpectSuccess(page);

    await expect
      .poll(() =>
        savedBodySites("diagnosis", patientId, encounterId, diagnosisName),
      )
      .toEqual([bodySite]);

    // The collapsed card of the saved diagnosis lists its site.
    await openForm(page);
    await expect(page.getByText(bodySite, { exact: true })).toBeVisible();
  });
});
