import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { readPrintedText } from "tests/helper/printPdf";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";

import {
  createFinalReport,
  expandReview,
  reviewSection,
  type SeededReport,
} from "./diagnosticReport";
import { LAB_TESTS, openServiceRequest, requestCard } from "./specimen";

test.use({ storageState: "tests/.auth/user.json" });

const REPORT = "Lipid panel with direct LDL";
const CONCLUSION = "Repeat the panel after fasting";

/** Waits for the print preview of the report and checks the printed text. */
async function expectPrintPreview(page: Page, title: string) {
  await expect(
    page.getByRole("heading", { name: `Diagnostic Report - ${title}` }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /^Print/ })).toBeEnabled();
  const text = await readPrintedText(page);
  for (const part of [
    title,
    REPORT,
    "250",
    CONCLUSION,
    "Printed by",
    "Admin User",
    "Generated on:",
  ]) {
    expect(text).toContain(part);
  }
  // A final report prints without a status row.
  expect(text).not.toContain("Preliminary");
}

test.describe("Print a diagnostic report", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  let report: SeededReport;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
    report = await createFinalReport(facilityId, patientId, encounterId, {
      title: LAB_TESTS.lipidPanel,
      value: "250",
      conclusion: CONCLUSION,
    });
  });

  test("opens the print preview from each entry point and returns", async ({
    page,
  }) => {
    const reportPrintUrl = `/facility/${facilityId}/patient/${patientId}/diagnostic_reports/${report.id}/print`;
    const header = requestCard(page, report.order.title);

    await test.step("View Full Report prints the request's final reports; Escape returns", async () => {
      await openServiceRequest(page, report.order);
      await header.getByRole("link", { name: /^View Full Report/ }).click();
      await expect(page).toHaveURL(
        `/facility/${facilityId}/patient/${patientId}/service_request/${report.order.id}/diagnostic_reports/print`,
      );
      await expectPrintPreview(page, report.order.title);
      await page.keyboard.press("Escape");
      await expect(header).toBeVisible();
    });

    await test.step("Print Report on the review card prints that report; Back returns", async () => {
      await expandReview(page, REPORT);
      await reviewSection(page)
        .getByRole("link", { name: "Print Report", exact: true })
        .click();
      await expect(page).toHaveURL(reportPrintUrl);
      await expectPrintPreview(page, report.order.title);
      await page.getByRole("button", { name: /^Back/ }).click();
      await expect(header).toBeVisible();
    });

    await test.step("The encounter's report card opens the same preview", async () => {
      await page.goto(
        `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/diagnostic_reports`,
      );
      await page
        .getByRole("tabpanel", { name: "Diagnostic Reports" })
        .getByRole("link", { name: "Print", exact: true })
        .click();
      await expect(page).toHaveURL(reportPrintUrl);
      await expectPrintPreview(page, report.order.title);
    });
  });

  test("an unknown report does not print", async ({ page }) => {
    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/diagnostic_reports/${faker.string.uuid()}/print`,
    );
    // The backend answers 404, which the page reports as a load error.
    await expect(
      page.getByRole("alert").filter({
        hasText:
          "Unable to load all reports and attachments. Please reload the page and try again.",
      }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /^Print/ })).toHaveCount(0);
  });
});
