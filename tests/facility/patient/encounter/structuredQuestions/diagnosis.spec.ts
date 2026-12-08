import { faker } from "@faker-js/faker";
import { type Locator, type Page, expect, test } from "@playwright/test";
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

/** A select option by its exact label. Status and verification options also
 *  carry a description line, which is part of their accessible name, so the
 *  name alone can't match exactly; the label text is matched exactly instead,
 *  so "Active" doesn't also find "Inactive". */
function optionByLabel(page: Page, label: string) {
  return page
    .getByRole("option")
    .filter({ has: page.getByText(label, { exact: true }) });
}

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

/** The row's Status, Severity or Verification picker, named "<field> <value>". */
function rowField(row: Locator, field: "Status" | "Severity" | "Verification") {
  return row.getByRole("combobox", { name: new RegExp(`^${field}\\b`) });
}

async function addDiagnosis(
  page: Page,
  severity?: string,
  { duplicate = false } = {},
) {
  const search = page.getByPlaceholder(/Add (another )?Diagnosis/i);
  // On desktop the add field is the search, and typing opens its list; on
  // mobile a button opens the picker's drawer.
  if (!(await search.isVisible())) {
    await page
      .getByRole("combobox")
      .filter({ hasText: /Add (another )?Diagnosis/i })
      .click();
  }
  await search.fill(diagnosisName);
  await valueSetColumn(page.locator("body"), "search")
    .getByRole("option", { name: diagnosisName, exact: true })
    .click();
  if (duplicate) return;

  // On desktop, the new row's body site picker opens; Esc dismisses it.
  // (Mobile opens the diagnosis's card instead.)
  if ((page.viewportSize()?.width ?? 1280) >= 768) {
    const siteSearch = page.getByPlaceholder("Select Body Site");
    await expect(siteSearch).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(siteSearch).toBeHidden();
  }

  const diagnosisRow = page.getByRole("row", { name: diagnosisName });

  if (severity) {
    await rowField(diagnosisRow, "Severity").click();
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
    // The new encounter has no diagnoses, so the add picker opens by itself.
    await expect(page.getByPlaceholder(/Add Diagnosis/i)).toBeFocused();
  });

  test("opens the add picker on an empty form", async ({ page }) => {
    // The add field is the search: Escape closes its list and leaves focus
    // in the field.
    const search = page.getByPlaceholder(/Add Diagnosis/i);
    await expect(page.getByRole("listbox")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox")).toBeHidden();
    await expect(search).toBeFocused();
    await expect(search).toHaveAttribute("aria-expanded", "false");
    // Typing in it opens the list again.
    await page.keyboard.type(diagnosisName.slice(0, 4));
    await expect(page.getByRole("listbox")).toBeVisible();
  });

  test("should add diagnosis with all fields and verify it appears in diagnosis history", async ({
    page,
  }) => {
    await addDiagnosis(page);

    const diagnosisRow = page.getByRole("row", { name: diagnosisName });

    await rowField(diagnosisRow, "Status").click();
    await optionByLabel(page, status).click();

    await rowField(diagnosisRow, "Severity").click();
    await page.getByRole("option", { name: severity, exact: true }).click();

    await rowField(diagnosisRow, "Verification").click();
    await optionByLabel(page, verification).click();
    await expect(rowField(diagnosisRow, "Verification")).toContainText(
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

    await addDiagnosis(page, undefined, { duplicate: true });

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

  test("records a body site from the mobile card", async ({ page }) => {
    const [site] = BODY_SITES;
    await page.setViewportSize({ width: 375, height: 812 });

    await test.step("Pick a body site in the new diagnosis's card and save", async () => {
      // Adding a diagnosis on mobile opens its card.
      await addDiagnosis(page);
      const card = page.getByRole("dialog", { name: diagnosisName });
      await card.getByRole("button", { name: /^Body Site/ }).click();
      await page.getByPlaceholder("Select Body Site").fill(site);
      await valueSetColumn(page.locator("body"), "search")
        .getByRole("option", { name: site, exact: true })
        .click();
      await expect(card.getByText(site, { exact: true })).toBeVisible();
      await card.getByRole("button", { name: "Done", exact: true }).click();
      await expect(card).toBeHidden();
      // Until the form is submitted, the list marks it as new.
      const row = page.getByRole("listitem").filter({ hasText: diagnosisName });
      await expect(row.getByText("New", { exact: true })).toBeVisible();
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
});
