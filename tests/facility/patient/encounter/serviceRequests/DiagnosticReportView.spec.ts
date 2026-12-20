import { expect, type Locator, test } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";

import {
  createFinalReport,
  expandReview,
  reviewSection,
  type SeededReport,
} from "./diagnosticReport";
import { createSingleResultLabTest, type LabTest } from "./labTest";
import { LAB_TESTS, openServiceRequest, requestCard } from "./specimen";

test.use({ storageState: "tests/.auth/user.json" });

const CONCLUSION = "Total cholesterol is high";

/** The report card's details, results and conclusion. */
async function expectReportCard(
  card: Locator,
  title: string,
  labTest: LabTest,
) {
  await expect(card.getByText(title, { exact: true }).first()).toBeVisible();
  await expect(card.getByText("Final", { exact: true })).toBeVisible();
  for (const [label, value] of [
    ["Report", labTest.report],
    ["Category", "Laboratory"],
    ["Requested By", "Admin User"],
    ["filed by", "Admin User"],
  ]) {
    await expect(card).toContainText(`${label}${value}`);
  }
  await expect(card).toContainText("Procedure");
  await expect(card).toContainText("Report Date");
  await expect(card.getByText(CONCLUSION)).toBeVisible();
  const row = card.getByRole("row").filter({ hasText: labTest.result });
  // Inner text leaves out the copies that only phones show inside the cells.
  // The ranges are the lab test's default ones (LAB_TEST_RANGES).
  await expect(row.getByRole("cell")).toHaveText(
    [
      labTest.result,
      "250",
      "Desirable: < 200 Borderline High: 200 - 239 High: > 239",
      "High",
    ],
    { useInnerText: true },
  );
}

test.describe("View a diagnostic report", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  let report: SeededReport;
  let labTest: LabTest;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    let encounter: { patientId: string; encounterId: string };
    [encounter, labTest] = await Promise.all([
      createQuestionnaireEncounter(facilityId),
      createSingleResultLabTest(facilityId),
    ]);
    ({ patientId, encounterId } = encounter);
    report = await createFinalReport(facilityId, patientId, encounterId, {
      definition: labTest.definition,
      value: "250",
      conclusion: CONCLUSION,
    });
  });

  test("reads a final report in the encounter tab and the clinical history", async ({
    page,
  }) => {
    const encounterPath = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;
    const tab = page.getByRole("tabpanel", { name: "Diagnostic Reports" });
    const entry = tab.getByRole("button", {
      name: new RegExp(`^${report.order.title} .* Final Laboratory$`),
    });
    const card = tab.locator('[data-slot="card"]');

    await test.step("G D opens the encounter's Diagnostic Reports tab", async () => {
      await page.goto(`${encounterPath}/updates`);
      await expect(page.getByRole("tab", { name: "Overview" })).toBeVisible();
      await page.keyboard.press("g");
      await page.keyboard.press("d");
      await expect(page).toHaveURL(`${encounterPath}/diagnostic_reports`);
      await expect(entry).toBeVisible();
    });

    await test.step("The report card shows the details and results", async () => {
      await expectReportCard(card, report.order.title, labTest);
    });

    await test.step("Filtering by another test empties the list until removed", async () => {
      await tab.getByRole("combobox").filter({ hasText: "All" }).click();
      await page
        .getByRole("combobox", { name: "Search", exact: true })
        .fill(LAB_TESTS.urinalysis);
      await page
        .getByRole("option", { name: LAB_TESTS.urinalysis, exact: true })
        .click();
      await expect(page).toHaveURL(/activityDefinition=Urinalysis/);
      await expect(
        page.getByText("No Diagnostic Reports Found", { exact: true }),
      ).toBeVisible();
      await expect(entry).toHaveCount(0);
      await page
        .getByRole("button", { name: "Remove filter", exact: true })
        .click();
      await expect(entry).toBeVisible();
      await expect(page).not.toHaveURL(/activityDefinition=/);
    });

    await test.step("Clinical History lists the same report", async () => {
      await page.goto(`${encounterPath}/updates`);
      await page
        .getByRole("link", { name: "Clinical History", exact: true })
        .click();
      await expect(page).toHaveURL(/\/history\/responses/);
      await page.getByRole("tab", { name: "Diagnostic Reports" }).click();
      await expect(page).toHaveURL(/\/history\/diagnostic_reports/);
      const historyCard = page
        .getByRole("tabpanel", { name: "Diagnostic Reports" })
        .locator('[data-slot="card"]');
      await expectReportCard(historyCard, report.order.title, labTest);
    });
  });

  test("opens the report page from the review card", async ({ page }) => {
    const review = reviewSection(page);

    await test.step("View Report on the review card opens the report page", async () => {
      await openServiceRequest(page, report.order);
      await expandReview(page, labTest.report);
      await review
        .getByRole("link", { name: "View Report", exact: true })
        .click();
      await expect(page).toHaveURL(
        `/facility/${facilityId}/patient/${patientId}/diagnostic_reports/${report.id}`,
      );
    });

    await test.step("The report page shows the summary, the results and Print", async () => {
      const summary = page
        .locator('[data-slot="card"]')
        .filter({ hasText: "Category" })
        .first();
      await expect(summary).toContainText(labTest.report);
      await expect(summary).toContainText("CategoryLaboratory");
      await expect(summary).toContainText("StatusFinal");
      await expect(summary).toContainText("Requested ByAdmin User");
      await expect(summary.getByText(CONCLUSION)).toBeVisible();
      const results = page
        .locator('[data-slot="card"]')
        .filter({ has: page.getByText("Test Results", { exact: true }) });
      await expect(
        results.getByRole("row").filter({ hasText: labTest.result }),
      ).toContainText("250");
      await expect(page.getByRole("link", { name: /^Print/ })).toHaveAttribute(
        "href",
        `/facility/${facilityId}/patient/${patientId}/diagnostic_reports/${report.id}/print`,
      );
    });

    await test.step("Back returns to the service request", async () => {
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await expect(requestCard(page, report.order.title)).toBeVisible();
      await expect(page).toHaveURL(
        `/facility/${facilityId}/service_requests/${report.order.id}`,
      );
    });
  });
});
