import { expect, test } from "@playwright/test";
import { setEncounterStatus } from "tests/helper/encounter";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  createReportViaApi,
  getDiagnosticReport,
  resultsSection,
  reviewSection,
} from "./diagnosticReport";
import { createSingleResultLabTest, type LabTest } from "./labTest";
import {
  collectOnPage,
  collectSpecimenViaApi,
  locationIdByName,
  newSpecimenId,
  openServiceRequest,
  orderActivityDefinition,
} from "./specimen";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Enter diagnostic report results", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  /** A single-result lab test of this test's own. */
  let labTest: LabTest;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    let encounter: { patientId: string; encounterId: string };
    [encounter, labTest] = await Promise.all([
      createQuestionnaireEncounter(facilityId),
      createSingleResultLabTest(facilityId),
    ]);
    ({ patientId, encounterId } = encounter);
  });

  test("gates report creation on specimens and validates results before saving", async ({
    page,
  }) => {
    const order = await orderActivityDefinition(
      facilityId,
      encounterId,
      labTest.definition,
    );
    const results = resultsSection(page);
    const createReport = results.getByRole("button", {
      name: "Create Report",
      exact: true,
    });
    const result = results.getByRole("textbox", {
      name: labTest.result,
      exact: true,
    });
    const conclusion = results.getByRole("textbox", {
      name: "Conclusion",
      exact: true,
    });
    const saveResults = results.getByRole("button", {
      name: "Save Results",
      exact: true,
    });
    let reportId = "";

    await test.step("A report waits for the specimen", async () => {
      await openServiceRequest(page, order);
      await expect(
        results.getByText(
          "Please collect the required specimen before creating a report",
        ),
      ).toBeVisible();
      await expect(createReport).toBeDisabled();
    });

    await test.step("After collection, Create Report starts a preliminary report", async () => {
      await collectOnPage(page, { specimenId: newSpecimenId() });
      await expect(
        results.getByText(
          "No test results have been recorded yet. Click 'Create Report' to add test results",
        ),
      ).toBeVisible();
      await expect(createReport).toBeEnabled();
      const created = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname ===
            `/api/v1/patient/${patientId}/diagnostic_report/` &&
          response.request().method() === "POST",
      );
      await createReport.click();
      reportId = ((await (await created).json()) as { id: string }).id;
      await expectToast(page, "Diagnostic report created successfully");
      await expect(
        results.getByRole("heading", { name: "Test Result Entries" }),
      ).toBeVisible();
      await expect(
        results.getByRole("button", { name: `Collapse ${labTest.report}` }),
      ).toContainText("Preliminary");
      await expect(result).toBeEmpty();
    });

    await test.step("A conclusion alone, or nothing, is not saved", async () => {
      await conclusion.fill("Conclusion without a result");
      await expect(conclusion).toHaveText("Conclusion without a result");
      await saveResults.click();
      await expectAndDismissToast(
        page,
        "Cannot add conclusion without results",
      );
      // The conclusion is a rich text editor: wait until it is empty before
      // saving, or Save can still read the old conclusion and show the
      // "conclusion without results" error again.
      await expect(async () => {
        await conclusion.clear();
        await expect(conclusion).toHaveText("", { timeout: 1000 });
      }).toPass();
      await saveResults.click();
      await expectAndDismissToast(page, "Please fill all results");
      const saved = await getDiagnosticReport(patientId, reportId);
      expect(saved.observations).toEqual([]);
      expect(saved.conclusion ?? "").toBe("");
    });

    await test.step("A result value saves and opens the review", async () => {
      await result.fill("180");
      await saveResults.click();
      await expectAndDismissToast(page, "Test results saved successfully");
      await expect(result).toBeHidden();
      await expect(
        reviewSection(page).getByRole("button", {
          name: "Approve Results",
          exact: true,
        }),
      ).toBeEnabled();
      const saved = await getDiagnosticReport(patientId, reportId);
      expect(
        saved.observations.map(({ status, value }) => ({
          status,
          value: value.value,
        })),
      ).toEqual([{ status: "final", value: "180" }]);
    });

    await test.step("Removing a saved result marks it for deletion until saved", async () => {
      await results
        .getByRole("button", { name: `Expand ${labTest.report}`, exact: true })
        .click();
      await expect(result).toHaveValue("180");
      await results
        .getByRole("button", { name: "Result actions 1", exact: true })
        .click();
      await page
        .getByRole("menuitem", { name: "Remove observation", exact: true })
        .click();
      await expect(
        results.getByText("Marked for deletion. Click save results to delete."),
      ).toBeVisible();
      await expect(result).toBeDisabled();
      expect(
        (await getDiagnosticReport(patientId, reportId)).observations.map(
          ({ status }) => status,
        ),
      ).toEqual(["final"]);
      await saveResults.click();
      await expectToast(page, "Test results saved successfully");
      await expect
        .poll(async () =>
          (await getDiagnosticReport(patientId, reportId)).observations.map(
            ({ status }) => status,
          ),
        )
        .toEqual(["entered_in_error"]);
    });
  });

  test.describe("as Staff", () => {
    test.use({ storageState: "tests/.auth/staff.json" });

    test("staff can open the entry but cannot save results", async ({
      page,
    }) => {
      const order = await orderActivityDefinition(
        facilityId,
        encounterId,
        labTest.definition,
      );
      await collectSpecimenViaApi(order);
      const report = await createReportViaApi(patientId, order);
      const results = resultsSection(page);

      await openServiceRequest(page, order);
      const result = results.getByRole("textbox", {
        name: labTest.result,
        exact: true,
      });
      await result.fill("180");
      await results
        .getByRole("button", { name: "Save Results", exact: true })
        .click();
      // Both calls of the save are refused, and each shows its reason.
      await expect(
        page
          .locator("li[data-sonner-toast]")
          .filter({
            hasText:
              "You do not have permission to write this diagnostic report",
          })
          .first(),
      ).toBeVisible();
      await expect(result).toHaveValue("180");
      await expect(
        results.getByRole("button", { name: `Collapse ${labTest.report}` }),
      ).toContainText("Preliminary");
      const saved = await getDiagnosticReport(patientId, report.id);
      expect(saved.observations).toEqual([]);
      expect(saved.status).toBe("preliminary");
    });
  });

  test("enters results from the lab location after the encounter is closed", async ({
    page,
  }) => {
    const order = await orderActivityDefinition(
      facilityId,
      encounterId,
      labTest.definition,
    );
    await collectSpecimenViaApi(order);
    const report = await createReportViaApi(patientId, order);
    await setEncounterStatus(encounterId, "completed");
    const locationId = await locationIdByName(facilityId);
    const results = resultsSection(page);

    await test.step("The request opens from the lab's list", async () => {
      await page.goto(
        `/facility/${facilityId}/locations/${locationId}/service_requests?patient=${patientId}`,
      );
      // Each row shows the patient's id under the name.
      await page
        .getByRole("row")
        .filter({ hasText: patientId })
        .getByRole("button", { name: "See Details", exact: true })
        .click();
      await expect(page).toHaveURL(
        `/facility/${facilityId}/locations/${locationId}/service_requests/${order.id}`,
      );
      await expect(
        page
          .getByRole("region", { name: "Encounter", exact: true })
          .getByRole("button", { name: "Status History: Completed" }),
      ).toBeVisible();
    });

    await test.step("Results still save", async () => {
      await results
        .getByRole("textbox", { name: labTest.result, exact: true })
        .fill("210");
      await results
        .getByRole("button", { name: "Save Results", exact: true })
        .click();
      await expectToast(page, "Test results saved successfully");
      await expect
        .poll(async () =>
          (await getDiagnosticReport(patientId, report.id)).observations.map(
            ({ value }) => value.value,
          ),
        )
        .toEqual(["210"]);
    });
  });
});
