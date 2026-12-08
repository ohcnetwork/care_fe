import { expect, test, type Locator, type Page } from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { expectAndDismissToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  createReportViaApi,
  getDiagnosticReport,
  resultsSection,
  saveResultsViaApi,
  type SeededReport,
} from "./diagnosticReport";
import { createSingleResultLabTest, type LabTest } from "./labTest";
import {
  collectSpecimenViaApi,
  openServiceRequest,
  orderActivityDefinition,
} from "./specimen";

test.use({ storageState: "tests/.auth/user.json" });

interface ReportObservation {
  id: string;
  status: string;
  value: { value: string };
  interpretation?: { display?: string } | null;
}

async function reportObservations(report: SeededReport) {
  return (await getDiagnosticReport(report.patientId, report.id))
    .observations as ReportObservation[];
}

/** Saves several results of the report's test, as Save Results does. */
async function saveResultValues(report: SeededReport, values: string[]) {
  const [definition] = report.order.definition.observation_result_requirements;
  await apiRequest(
    "POST",
    `/api/v1/patient/${report.patientId}/diagnostic_report/${report.id}/upsert_observations/`,
    {
      observations: values.map((value) => ({
        observation_definition: definition.slug,
        observation: {
          status: "final",
          value_type: definition.permitted_data_type,
          effective_datetime: new Date().toISOString(),
          value: { value },
        },
      })),
    },
  );
}

/**
 * A preliminary report of a new single-result lab test, on a new patient's
 * encounter.
 */
async function preliminaryReport(): Promise<{
  report: SeededReport;
  labTest: LabTest;
}> {
  const facilityId = getFacilityId();
  const [{ patientId, encounterId }, labTest] = await Promise.all([
    createQuestionnaireEncounter(facilityId),
    createSingleResultLabTest(facilityId),
  ]);
  const order = await orderActivityDefinition(
    facilityId,
    encounterId,
    labTest.definition,
  );
  await collectSpecimenViaApi(order);
  return { report: await createReportViaApi(patientId, order), labTest };
}

function resultGroup(results: Locator, { result }: LabTest) {
  return results.getByRole("group", { name: result, exact: true });
}

function resultInputs(results: Locator, labTest: LabTest) {
  return resultGroup(results, labTest).getByRole("textbox", {
    name: labTest.result,
  });
}

async function chooseResultAction(
  page: Page,
  results: Locator,
  number: number,
  action: "Add Another Result" | "Remove observation",
) {
  const name = `Result actions ${number}`;
  await results.getByRole("button", { name, exact: true }).click();
  const menu = page.getByRole("menu", { name, exact: true });
  await menu.getByRole("menuitem", { name: action, exact: true }).click();
  await expect(menu).toBeHidden();
}

async function expectRemoveDisabled(
  page: Page,
  results: Locator,
  number: number,
) {
  const name = `Result actions ${number}`;
  await results.getByRole("button", { name, exact: true }).click();
  const menu = page.getByRole("menu", { name, exact: true });
  await expect(
    menu.getByRole("menuitem", { name: "Remove observation", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
}

async function saveResults(page: Page, results: Locator, labTest: LabTest) {
  await results
    .getByRole("button", { name: "Save Results", exact: true })
    .click();
  await expectAndDismissToast(page, "Test results saved successfully");
  // The saved card collapses.
  await expect(
    results.getByRole("button", {
      name: `Expand ${labTest.report}`,
      exact: true,
    }),
  ).toBeVisible();
  await expect(resultInputs(results, labTest)).toHaveCount(0);
}

async function openObservationHistory(page: Page, results: Locator) {
  await results
    .getByRole("button", { name: "View Observation History", exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: "View Observation History", exact: true })
    .click();
  const sheet = page.getByRole("dialog", {
    name: "Observation History",
    exact: true,
  });
  await expect(sheet).toBeVisible();
  return sheet;
}

test.describe("Correct or remove a test result", () => {
  test("corrects a saved result in place and keeps it final", async ({
    page,
  }) => {
    const { report, labTest } = await preliminaryReport();
    await saveResultsViaApi(report, { value: "180" });
    const [saved] = await reportObservations(report);
    const results = resultsSection(page);

    await test.step("Change the saved value and save", async () => {
      await openServiceRequest(page, report.order);
      await expect(resultInputs(results, labTest)).toHaveValue("180");
      await resultInputs(results, labTest).fill("190");
      await saveResults(page, results, labTest);
    });

    await test.step("The same result now has the new value and stays final", async () => {
      expect(
        (await reportObservations(report)).map(({ id, status, value }) => ({
          id,
          status,
          value: value.value,
        })),
      ).toEqual([{ id: saved.id, status: "final", value: "190" }]);
      await page.reload();
      await expect(resultInputs(results, labTest)).toHaveValue("190");
    });

    await test.step("A corrected result is not in View Observation History", async () => {
      const sheet = await openObservationHistory(page, results);
      await expect(
        sheet.getByText("No Deleted Observation", { exact: true }),
      ).toBeVisible();
      await expect(
        sheet.getByText(
          "No observations were deleted / No observation history found.",
        ),
      ).toBeVisible();
      await expect(sheet.getByText("Entered in Error")).toHaveCount(0);
    });
  });

  test("marks a saved result for deletion and lists it in View Observation History after saving", async ({
    page,
  }) => {
    const { report, labTest } = await preliminaryReport();
    await saveResultValues(report, ["180", "210"]);
    const results = resultsSection(page);
    const second = resultGroup(results, labTest).getByRole("group", {
      name: "Result 2",
      exact: true,
    });

    await test.step("Remove observation greys out a saved result until the save", async () => {
      await openServiceRequest(page, report.order);
      await expect(resultInputs(results, labTest)).toHaveCount(2);
      await chooseResultAction(page, results, 2, "Remove observation");
      await expect(
        second.getByText("Marked for deletion. Click save results to delete.", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(second.getByRole("textbox")).toBeDisabled();
      await expect(resultInputs(results, labTest).first()).toBeEnabled();
      await expectRemoveDisabled(page, results, 2);
      expect(
        (await reportObservations(report)).map(({ status }) => status),
      ).toEqual(["final", "final"]);
    });

    await test.step("Saving marks the result entered in error and keeps the other", async () => {
      await saveResults(page, results, labTest);
      expect(
        (await reportObservations(report))
          .map(({ status, value }) => `${value.value}:${status}`)
          .sort(),
      ).toEqual(["180:final", "210:entered_in_error"]);
      await page.reload();
      await expect(resultInputs(results, labTest)).toHaveCount(1);
      await expect(resultInputs(results, labTest)).toHaveValue("180");
    });

    await test.step("View Observation History lists the removed result", async () => {
      const removed = (await reportObservations(report)).find(
        ({ status }) => status === "entered_in_error",
      )!;
      const sheet = await openObservationHistory(page, results);
      const card = sheet.locator('[data-slot="card"]');
      await expect(card).toHaveCount(1);
      await expect(
        card.getByRole("heading", { name: labTest.result }),
      ).toBeVisible();
      await expect(
        card.getByText("Entered in Error", { exact: true }),
      ).toBeVisible();
      for (const [label, value] of [
        ["Value", "210"],
        ["Interpretation", removed.interpretation?.display || "-"],
        ["Recorded by", "Admin User"],
      ]) {
        await expect(
          card
            .locator("div")
            .filter({ has: page.getByText(label, { exact: true }) })
            .last(),
        ).toHaveText(`${label}${value}`, { ignoreCase: true });
      }
      await expect(
        card.getByText("Modified Date", { exact: true }),
      ).toBeVisible();
    });
  });

  test("removes an unsaved row and protects the first required row", async ({
    page,
  }) => {
    const { report, labTest } = await preliminaryReport();
    const results = resultsSection(page);
    await openServiceRequest(page, report.order);

    await test.step("Saving with nothing entered is refused", async () => {
      await results
        .getByRole("button", { name: "Save Results", exact: true })
        .click();
      await expectAndDismissToast(page, "Please fill all results");
      await expect(resultInputs(results, labTest)).toHaveCount(1);
    });

    await test.step("The first row of a required test cannot be removed", async () => {
      await expectRemoveDisabled(page, results, 1);
    });

    await test.step("An unsaved extra row is deleted at once", async () => {
      await chooseResultAction(page, results, 1, "Add Another Result");
      await expect(resultInputs(results, labTest)).toHaveCount(2);
      await resultInputs(results, labTest).nth(1).fill("200");
      await chooseResultAction(page, results, 2, "Remove observation");
      await expect(resultInputs(results, labTest)).toHaveCount(1);
      await expect(resultInputs(results, labTest)).toHaveValue("");
      await expect(
        results.getByText("Marked for deletion. Click save results to delete."),
      ).toHaveCount(0);
      expect(await reportObservations(report)).toEqual([]);
    });
  });

  test("refuses removing every result while the report has a conclusion", async ({
    page,
  }) => {
    const { report, labTest } = await preliminaryReport();
    await saveResultsViaApi(report, {
      value: "180",
      conclusion: "Borderline high cholesterol",
    });
    const results = resultsSection(page);

    await openServiceRequest(page, report.order);
    await expect(resultInputs(results, labTest)).toHaveValue("180");
    await chooseResultAction(page, results, 1, "Remove observation");
    await results
      .getByRole("button", { name: "Save Results", exact: true })
      .click();
    await expectAndDismissToast(page, "Cannot add conclusion without results");

    await expect(
      results.getByRole("button", {
        name: `Collapse ${labTest.report}`,
        exact: true,
      }),
    ).toBeVisible();
    const saved = await getDiagnosticReport(report.patientId, report.id);
    expect(saved.conclusion).toContain("Borderline high cholesterol");
    expect(
      saved.observations.map(({ status, value }) => `${value.value}:${status}`),
    ).toEqual(["180:final"]);
  });

  test("shows Unable to load observation history. when the report does not load", async ({
    page,
  }) => {
    const { report } = await preliminaryReport();
    await saveResultsViaApi(report, { value: "180" });
    const results = resultsSection(page);
    await page.route(
      (url) =>
        url.pathname ===
        `/api/v1/patient/${report.patientId}/diagnostic_report/${report.id}/`,
      (route) =>
        route.request().method() === "GET"
          ? route.fulfill({ status: 500, json: { detail: "Server error" } })
          : route.fallback(),
    );

    await openServiceRequest(page, report.order);
    const sheet = await openObservationHistory(page, results);
    await expect(
      sheet.getByText("Unable to load observation history.", { exact: true }),
    ).toBeVisible();
    await expect(sheet.getByText("No Deleted Observation")).toHaveCount(0);
  });

  test.describe("as Staff", () => {
    test.use({ storageState: "tests/.auth/staff.json" });

    test("Staff can open the report but the correction is refused", async ({
      page,
    }) => {
      const { report, labTest } = await preliminaryReport();
      await saveResultsViaApi(report, { value: "180" });
      const results = resultsSection(page);

      await openServiceRequest(page, report.order);
      await expect(resultInputs(results, labTest)).toHaveValue("180");
      await resultInputs(results, labTest).fill("190");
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
      await expect(resultInputs(results, labTest)).toHaveValue("190");
      expect(
        (await reportObservations(report)).map(
          ({ status, value }) => `${value.value}:${status}`,
        ),
      ).toEqual(["180:final"]);
    });
  });
});
