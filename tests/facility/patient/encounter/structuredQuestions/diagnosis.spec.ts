import { type Page, expect, test } from "@playwright/test";
import { startOfDay, subDays } from "date-fns";
import {
  CLINICAL_VALUE_SETS,
  listConditions,
  nthValueSetCoding,
  nthValueSetDisplay,
  seedDiagnosis,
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
  openConditionForm,
  optionByLabel,
  pickCondition,
  rowActions,
  rowField,
} from "tests/helper/conditionQuestion";
import {
  createQuestionnaireEncounter,
  submitAndExpectSuccess,
  submitForm,
} from "tests/helper/questionnaire";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import { conditionQuestionSuite } from "./conditionQuestionSuite";

// Use the authenticated state
test.use({ storageState: "tests/.auth/user.json" });

// The Symptom question shares this layout and suite (symptom.spec.ts).
conditionQuestionSuite("diagnosis");

test.describe("Diagnoses on the encounter", () => {
  let facilityId: string;
  let ids: { patientId: string; encounterId: string };
  let url: string;

  const openForm = (page: Page) =>
    openConditionForm(page, "diagnosis", url, ids);

  /** Waits for the Diagnoses panel's list of active diagnoses. */
  const waitForActiveDiagnoses = (page: Page) =>
    page.waitForResponse((response) => {
      const responseUrl = new URL(response.url());
      return (
        responseUrl.pathname ===
          `/api/v1/patient/${ids.patientId}/diagnosis/` &&
        responseUrl.searchParams.get("encounter") === ids.encounterId &&
        responseUrl.searchParams.get("clinical_status") ===
          "active,recurrence,relapse"
      );
    });

  /** A diagnosis's row in the Diagnosis History sheet. */
  const sheetRow = (page: Page, name: string) =>
    page
      .getByRole("dialog", { name: "Past Diagnoses" })
      .getByRole("row")
      .filter({ has: page.getByText(name, { exact: true }) });

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ids = await createQuestionnaireEncounter(facilityId);
    url = `${encounterPath(facilityId, ids.patientId, ids.encounterId)}/questionnaire/diagnosis`;
  });

  test("lists only Active, Recurrence and Relapse diagnoses on the panel and Past Diagnoses", async ({
    page,
  }) => {
    const active = await nthValueSetDisplay(CLINICAL_VALUE_SETS.diagnosis, 0);
    const resolved = await nthValueSetDisplay(CLINICAL_VALUE_SETS.diagnosis, 1);
    const activeRow = conditionRow(page, active);
    const resolvedRow = conditionRow(page, resolved);
    const panel = clinicalPanel(page, "Diagnoses");

    await test.step("Open the form from the Add Diagnosis quick action", async () => {
      await page.goto(
        `${encounterPath(facilityId, ids.patientId, ids.encounterId)}/updates`,
      );
      const rows = waitForFormRows(
        page,
        "diagnosis",
        ids.patientId,
        ids.encounterId,
      );
      await page
        .getByRole("region", { name: "Quick Actions" })
        .getByRole("link", { name: "Add Diagnosis", exact: true })
        .click();
      await rows;
      await expect(addField(page, "diagnosis")).toBeVisible();
    });

    await test.step("Add an active and a resolved diagnosis and save", async () => {
      await pickCondition(page, "diagnosis", active);
      await expect(rowField(activeRow, "Status")).toContainText("Active");
      await pickCondition(page, "diagnosis", resolved);
      await rowField(resolvedRow, "Status").click();
      await optionByLabel(page, "Resolved").click();
      await expect(rowField(resolvedRow, "Status")).toContainText("Resolved");
      await submitAndExpectSuccess(page);
      await expect(page).toHaveURL(updatesUrl(ids.encounterId));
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
      await expect(rowField(activeRow, "Status")).toContainText("Active");
      await expect(rowField(resolvedRow, "Status")).toContainText("Resolved");
      await page
        .getByRole("button", { name: "Diagnosis History", exact: true })
        .click();
      await expect(
        sheetRow(page, active).getByRole("cell", {
          name: "Active",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        sheetRow(page, resolved).getByRole("cell", {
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
    const row = conditionRow(page, code.display);
    await seedDiagnosis(ids.patientId, ids.encounterId, {
      code,
      severity: "moderate",
      onsetDateTime: startOfDay(subDays(new Date(), 2)).toISOString(),
    });

    await test.step("Saving the form unchanged sends nothing", async () => {
      await openForm(page);
      await expect(rowField(row, "Status")).toContainText("Active");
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
      await rowField(row, "Status").click();
      await optionByLabel(page, "Resolved").click();
      await expect(rowField(row, "Status")).toContainText("Resolved");
      const activeList = waitForActiveDiagnoses(page);
      await submitAndExpectSuccess(page);
      await expect(page).toHaveURL(updatesUrl(ids.encounterId));
      expect((await (await activeList).json()).count).toBe(0);
    });

    await test.step("With nothing active, the Diagnoses panel is hidden", async () => {
      await expect(
        page
          .getByRole("region", { name: "Quick Actions" })
          .getByRole("link", { name: "Add Diagnosis", exact: true }),
      ).toBeVisible();
      await expect(clinicalPanel(page, "Diagnoses")).toHaveCount(0);
      const [saved] = await listConditions(ids.patientId, "diagnosis");
      expect(saved.clinical_status).toBe("resolved");
    });
  });

  test("marks a saved diagnosis entered in error and drops it from the panel, history and the history sheet", async ({
    page,
  }) => {
    const older = await nthValueSetCoding(CLINICAL_VALUE_SETS.diagnosis, 0);
    const newer = await nthValueSetCoding(CLINICAL_VALUE_SETS.diagnosis, 1);
    const newerRow = conditionRow(page, newer.display);
    const panel = clinicalPanel(page, "Diagnoses");
    await seedDiagnosis(ids.patientId, ids.encounterId, {
      code: older,
      severity: "moderate",
      onsetDateTime: startOfDay(subDays(new Date(), 5)).toISOString(),
    });
    await seedDiagnosis(ids.patientId, ids.encounterId, {
      code: newer,
      severity: "moderate",
      onsetDateTime: startOfDay(new Date()).toISOString(),
    });

    await test.step("Mark the saved diagnosis entered in error and save", async () => {
      await openForm(page);
      await rowActions(newerRow).click();
      await page
        .getByRole("menuitem", { name: "Mark as entered in error" })
        .click();
      // A saved diagnosis stays in the form, marked rather than dropped.
      await expect(rowField(newerRow, "Verification")).toContainText(
        "Entered in Error",
      );
      await submitAndExpectSuccess(page);
      await expect(page).toHaveURL(updatesUrl(ids.encounterId));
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
      await page
        .getByRole("button", { name: "Diagnosis History", exact: true })
        .click();
      await expect(sheetRow(page, older.display)).toBeVisible();
      await expect(
        page
          .getByRole("dialog", { name: "Past Diagnoses" })
          .getByText(newer.display, { exact: true }),
      ).toHaveCount(0);
    });

    await test.step("The record is kept as entered in error", async () => {
      const [record, ...others] = await listConditions(
        ids.patientId,
        "diagnosis",
        { verification_status: "entered_in_error" },
      );
      expect(others).toEqual([]);
      expect(record.code.display).toBe(newer.display);
    });
  });
});
