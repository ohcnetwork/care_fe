import { expect, test } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  createReportViaApi,
  expandReview,
  getDiagnosticReport,
  resultsSection,
  reviewSection,
  saveResultsViaApi,
  type SeededReport,
} from "./diagnosticReport";
import { createSingleResultLabTest } from "./labTest";
import {
  collectSpecimenViaApi,
  openServiceRequest,
  orderActivityDefinition,
  requestCard,
} from "./specimen";

test.use({ storageState: "tests/.auth/user.json" });

const CONCLUSION = "Cholesterol within the desirable range";

test.describe("Review and approve diagnostic report results", () => {
  let facilityId: string;
  let patientId: string;
  let report: SeededReport;
  /** The report card's title. */
  let reportTitle: string;

  // Specimen collection and result entry have their own specs.
  test.beforeEach(async () => {
    facilityId = getFacilityId();
    const [encounter, labTest] = await Promise.all([
      createQuestionnaireEncounter(facilityId),
      createSingleResultLabTest(facilityId),
    ]);
    patientId = encounter.patientId;
    reportTitle = labTest.report;
    const order = await orderActivityDefinition(
      facilityId,
      encounter.encounterId,
      labTest.definition,
    );
    await collectSpecimenViaApi(order);
    report = await createReportViaApi(patientId, order);
    await saveResultsViaApi(report, { value: "180", conclusion: CONCLUSION });
  });

  test("approves saved results and unlocks printing and completion", async ({
    page,
  }) => {
    const review = reviewSection(page);
    const header = requestCard(page, report.order.title);
    const confirm = page.getByRole("alertdialog", { name: "Confirm" });
    const markAsComplete = page.getByRole("button", {
      name: /^Mark as Complete\b/,
    });

    await test.step("The saved results wait for review", async () => {
      await openServiceRequest(page, report.order);
      await expect(
        review.getByRole("heading", { name: "Review Test Results" }),
      ).toBeVisible();
      await expect(
        resultsSection(page).getByRole("heading", {
          name: "Test Result Entries",
        }),
      ).toBeVisible();
      await expect(
        header.getByRole("link", { name: /^View Full Report/ }),
      ).toHaveCount(0);
      await expect(markAsComplete).toHaveCount(0);
      await expandReview(page, reportTitle);
      await expect(review.getByRole("table")).toContainText("180");
      await expect(
        review.getByRole("textbox", { name: "Conclusion", exact: true }),
      ).toHaveText(CONCLUSION);
    });

    await test.step("Approving asks for confirmation", async () => {
      await review
        .getByRole("button", { name: "Approve Results", exact: true })
        .click();
      await expect(confirm).toBeVisible();
      await expect(confirm).toContainText(
        "Are you sure you want to approve these diagnostic results? This action cannot be undone.",
      );
      const approved = expectToast(
        page,
        "Diagnostic report approved successfully",
      );
      await page.keyboard.press("Shift+Enter");
      await approved;
      await expect(confirm).toBeHidden();
    });

    const expectFinal = async () => {
      await expect(
        review.getByRole("heading", { name: "Diagnostic Report", exact: true }),
      ).toBeVisible();
      await expect(
        review.getByRole("heading", { name: "Review Test Results" }),
      ).toHaveCount(0);
      await expect(
        resultsSection(page).getByRole("heading", {
          name: "Test Result Entries",
        }),
      ).toHaveCount(0);
      await expandReview(page, reportTitle);
      await expect(
        review.getByRole("button", { name: `Collapse ${reportTitle}` }),
      ).toContainText("Final");
      await expect(
        review.getByRole("button", { name: "Approve Results" }),
      ).toHaveCount(0);
      await expect(
        review.getByRole("link", { name: "Print Report", exact: true }),
      ).toBeVisible();
      await expect(
        review.getByRole("link", { name: "View Report", exact: true }),
      ).toBeVisible();
      // A final conclusion is shown, no longer edited.
      await expect(
        review.getByRole("textbox", { name: "Conclusion", exact: true }),
      ).toHaveCount(0);
      await expect(review.getByText(CONCLUSION)).toBeVisible();
      await expect(
        header.getByRole("link", { name: /^View Full Report/ }),
      ).toBeVisible();
      await expect(
        page.getByText("Complete Service Request", { exact: true }),
      ).toBeVisible();
      await expect(markAsComplete).toBeEnabled();
    };

    await test.step("The report is final, printable, and the request can be completed", async () => {
      await expectFinal();
    });

    await test.step("It stays final after a reload", async () => {
      await page.reload();
      await expectFinal();
      const saved = await getDiagnosticReport(patientId, report.id);
      expect(saved.status).toBe("final");
      expect(saved.conclusion).toBe(CONCLUSION);
    });
  });

  test.describe("as Staff", () => {
    test.use({ storageState: "tests/.auth/staff.json" });

    test("staff cannot approve results", async ({ page }) => {
      const review = reviewSection(page);
      await openServiceRequest(page, report.order);
      await expandReview(page, reportTitle);
      await review
        .getByRole("button", { name: "Approve Results", exact: true })
        .click();
      await page
        .getByRole("alertdialog", { name: "Confirm" })
        .getByRole("button", { name: /^Approve/ })
        .click();
      await expectToast(
        page,
        "You do not have permission to write this diagnostic report",
      );
      await expect(
        review.getByRole("button", { name: `Collapse ${reportTitle}` }),
      ).toContainText("Preliminary");
      await expect(
        review.getByRole("button", { name: "Approve Results", exact: true }),
      ).toBeVisible();
      expect((await getDiagnosticReport(patientId, report.id)).status).toBe(
        "preliminary",
      );
    });
  });
});
