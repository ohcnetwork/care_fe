import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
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

test.use({ storageState: "tests/.auth/user.json" });

const SYMPTOM_CLINICAL_STATUS = [
  "Active",
  "Recurrence",
  "Relapse",
  "Inactive",
  "Remission",
  "Resolved",
] as const;

const SYMPTOM_SEVERITY = ["Mild", "Moderate", "Severe"] as const;

const SYMPTOM_VERIFICATION_STATUS = [
  "Unconfirmed",
  "Provisional",
  "Differential",
  "Confirmed",
  "Refuted",
] as const;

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
  let questionnaireUrl: string;
  let patientId: string;
  let encounterId: string;
  let symptomName: string;
  let status: string;
  let verification: string;
  let severity: string;

  async function openForm(page: Page) {
    // The form seeds its rows from this encounter's saved symptoms; wait for
    // that list so every test edits a fully loaded form.
    const savedSymptoms = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname === `/api/v1/patient/${patientId}/symptom/` &&
        url.searchParams.get("encounter") === encounterId
      );
    });
    await page.goto(questionnaireUrl);
    await savedSymptoms;
  }

  test.beforeEach(async ({ page }) => {
    const facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
    symptomName = await firstValueSetDisplay("system-symptom-code", facilityId);

    status = faker.helpers.arrayElement(SYMPTOM_CLINICAL_STATUS);
    verification = faker.helpers.arrayElement(SYMPTOM_VERIFICATION_STATUS);
    severity = faker.helpers.arrayElement(SYMPTOM_SEVERITY);

    questionnaireUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/questionnaire/symptom`;
    await openForm(page);
  });

  test("should add symptom with all fields", async ({ page }) => {
    await selectSymptom(page, symptomName);
    const symptomRow = page.getByRole("row", { name: symptomName });

    await symptomRow.getByRole("cell").nth(2).click();
    await page.getByRole("option", { name: status, exact: true }).click();

    await symptomRow.getByRole("cell").nth(3).click();
    await page.getByRole("option", { name: severity, exact: true }).click();

    await symptomRow.getByRole("cell").nth(4).click();
    await page.getByRole("option", { name: verification, exact: true }).click();

    await page.getByRole("button", { name: "Save Changes" }).click();

    await expect(
      page.getByText("Questionnaire submitted successfully"),
    ).toBeVisible();

    await page.goto(questionnaireUrl);
    await page.getByRole("button", { name: "Symptom History" }).click();

    const symptomHistoryDialog = page.getByRole("dialog", {
      name: "Past Symptoms",
    });
    await symptomHistoryDialog.waitFor({ state: "visible" });

    // Each date group renders its OWN <tbody data-slot="table-body">
    // (HistoricalRecordSelector/index.tsx) — a locator over that selector
    // alone strict-mode-violates the moment records span more than one
    // day. Target the specific row for the symptom JUST added instead.
    const symptomHistoryRow = symptomHistoryDialog
      .locator("tr")
      .filter({ hasText: symptomName })
      .filter({ hasText: status });

    await expect(symptomHistoryRow.first()).toBeVisible();
    await expect(symptomHistoryRow.first()).toContainText(symptomName);
    await expect(symptomHistoryRow.first()).toContainText(status);
    await expect(symptomHistoryRow.first()).toContainText(severity);
    await expect(symptomHistoryRow.first()).toContainText(verification);
  });

  test("verify duplicate symptom cannot be added", async ({ page }) => {
    await selectSymptom(page, symptomName);
    await page.getByRole("button", { name: "Save Changes" }).click();

    await expect(
      page.getByText("Questionnaire submitted successfully"),
    ).toBeVisible();

    await page.goto(questionnaireUrl);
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

  test("records, changes and clears body sites", async ({ page }) => {
    const [firstSite, secondSite] = BODY_SITES;
    const bodySites = () =>
      savedBodySites("symptom", patientId, encounterId, symptomName);
    const symptomRow = page.getByRole("row", { name: symptomName });

    await selectSymptom(page, symptomName);
    await addBodySite(page, symptomRow, firstSite);
    await addBodySite(page, symptomRow, secondSite);
    await submitAndExpectSuccess(page);
    await expect.poll(bodySites).toEqual([firstSite, secondSite]);

    // Saved sites load back into the row; removing one updates the record.
    await openForm(page);
    await removeBodySite(symptomRow, firstSite);
    await submitAndExpectSuccess(page);
    await expect.poll(bodySites).toEqual([secondSite]);

    // Removing the last site clears it instead of keeping the stored value.
    await openForm(page);
    await removeBodySite(symptomRow, secondSite);
    await submitAndExpectSuccess(page);
    await expect.poll(bodySites).toEqual([]);
  });

  test("records a body site from the mobile add sheet", async ({ page }) => {
    const [bodySite] = BODY_SITES;
    await page.setViewportSize({ width: 375, height: 812 });

    await selectSymptom(page, symptomName);
    const sheet = page.getByRole("dialog", { name: symptomName });
    await addBodySite(page, sheet, bodySite);
    await sheet.getByRole("button", { name: "Done" }).click();
    await submitAndExpectSuccess(page);

    await expect
      .poll(() =>
        savedBodySites("symptom", patientId, encounterId, symptomName),
      )
      .toEqual([bodySite]);

    // The collapsed card of the saved symptom lists its site.
    await openForm(page);
    await expect(
      page.getByText(new RegExp(`^${bodySite} · Onset`)),
    ).toBeVisible();
  });
});
