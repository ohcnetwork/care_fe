import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  BODY_SITES,
  changeBodySite,
  savedBodySite,
  setBodySite,
} from "tests/helper/conditionBodySite";
import {
  addTypedCondition,
  OTHER_CODE,
  savedConditionCode,
  uncodedTerm,
} from "tests/helper/conditionOtherCode";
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

  test("saves a symptom that is not in the value set as typed", async ({
    page,
  }) => {
    const typed = uncodedTerm();

    await test.step("Pick the typed term and save it", async () => {
      await addTypedCondition(page, "Symptom", typed);
      await expect(page.getByRole("row", { name: typed })).toContainText(
        "Not coded",
      );
      await submitAndExpectSuccess(page);
      await expect
        .poll(() =>
          savedConditionCode("symptom", patientId, encounterId, typed),
        )
        .toEqual({ ...OTHER_CODE, display: typed });
    });

    await test.step("Flag the same typed term again, allow a different one", async () => {
      await openForm(page);
      await expect(page.getByRole("row", { name: typed })).toBeVisible();

      await addTypedCondition(page, "Symptom", typed.toUpperCase());
      await expect(
        page
          .getByRole("region", { name: "Notifications alt+T" })
          .getByRole("listitem")
          .filter({ hasText: "Symptom already exists!" }),
      ).toBeVisible();

      const anotherTyped = uncodedTerm();
      await addTypedCondition(page, "Symptom", anotherTyped);
      await expect(page.getByRole("row", { name: anotherTyped })).toBeVisible();
    });
  });

  test("swaps a typed symptom for a coded one", async ({ page }) => {
    const typed = uncodedTerm();

    await test.step("Save a typed term", async () => {
      await addTypedCondition(page, "Symptom", typed);
      await submitAndExpectSuccess(page);
    });

    await test.step("Find a code for it and save", async () => {
      await openForm(page);
      await page
        .getByRole("row", { name: typed })
        .getByRole("button", { name: "Find code" })
        .click();
      const search = page.getByPlaceholder("Search", { exact: true });
      await expect(search).toHaveValue(typed);
      await search.fill(symptomName);
      await valueSetColumn(page.locator("body"), "search")
        .getByRole("option", { name: symptomName, exact: true })
        .click();
      const codedRow = page.getByRole("row", { name: symptomName });
      await expect(codedRow).toBeVisible();
      await expect(codedRow).not.toContainText("Not coded");
      await submitAndExpectSuccess(page);

      await expect
        .poll(() =>
          savedConditionCode("symptom", patientId, encounterId, symptomName),
        )
        .toMatchObject({ display: symptomName });
      expect(
        (
          await savedConditionCode(
            "symptom",
            patientId,
            encounterId,
            symptomName,
          )
        )?.code,
      ).not.toBe(OTHER_CODE.code);
      expect(
        await savedConditionCode("symptom", patientId, encounterId, typed),
      ).toBeNull();
    });
  });

  test("records and changes a body site", async ({ page }) => {
    const [firstSite, secondSite] = BODY_SITES;
    const bodySite = () =>
      savedBodySite("symptom", patientId, encounterId, symptomName);
    const symptomRow = page.getByRole("row", { name: symptomName });

    await test.step("Record a body site", async () => {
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
});
