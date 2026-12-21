import { expect, type Page, test } from "@playwright/test";
import {
  createFinalReport,
  type SeededReport,
} from "tests/facility/patient/encounter/serviceRequests/diagnosticReport";
import {
  createSingleResultLabTest,
  type LabTest,
} from "tests/facility/patient/encounter/serviceRequests/labTest";
import { createTestEncounter } from "tests/helper/encounter";
import { createTestPatient } from "tests/helper/patient";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

// Clinical History > Diagnostic Reports lists a patient's reports from all
// their encounters. The case is about a Doctor of the facility.

const historyPath = (facilityId: string, patientId: string) =>
  `/facility/${facilityId}/patient/${patientId}/history/diagnostic_reports`;

const reportsTab = (page: Page) =>
  page.getByRole("tabpanel", { name: "Diagnostic Reports" });

/** A report's entry in the list: its test, date, status and category. */
const reportEntry = (page: Page, report: SeededReport) =>
  reportsTab(page).getByRole("button", {
    name: new RegExp(`^${report.order.title} .* Final Laboratory$`),
  });

/** The selected report's result row, with its value. */
const resultRow = (page: Page, labTest: LabTest) =>
  reportsTab(page)
    .locator('[data-slot="card"]')
    .getByRole("row")
    .filter({ hasText: labTest.result });

test.describe("Clinical History: Diagnostic Reports", () => {
  test("lists the final reports of every encounter, shows each and filters by test, with nothing to tick", async ({
    browser,
  }) => {
    const facilityId = getFacilityId();
    const patientId = await createTestPatient("Report History");
    const [firstEncounter, secondEncounter, cholesterol, glucose] =
      await Promise.all([
        createTestEncounter(facilityId, patientId),
        createTestEncounter(facilityId, patientId),
        createSingleResultLabTest(facilityId),
        createSingleResultLabTest(facilityId),
      ]);
    const first = await createFinalReport(
      facilityId,
      patientId,
      firstEncounter,
      {
        definition: cholesterol.definition,
        value: "150",
        conclusion: "First visit: normal",
      },
    );
    const second = await createFinalReport(
      facilityId,
      patientId,
      secondEncounter,
      {
        definition: glucose.definition,
        value: "250",
        conclusion: "Second visit: high",
      },
    );
    const doctor = await createRoleUser({ role: "Doctor" });
    const { context, page } = await newSignedInPage(browser, doctor);

    try {
      await test.step("Both encounters' reports are listed", async () => {
        await page.goto(historyPath(facilityId, patientId));
        await expect(reportEntry(page, first)).toBeVisible();
        await expect(reportEntry(page, second)).toBeVisible();
      });

      await test.step("Selecting a report shows its results", async () => {
        await reportEntry(page, first).click();
        await expect(reportEntry(page, first)).toHaveAttribute(
          "aria-current",
          "true",
        );
        await expect(resultRow(page, cholesterol)).toContainText("150");
        await expect(
          reportsTab(page).getByText("First visit: normal"),
        ).toBeVisible();

        await reportEntry(page, second).click();
        await expect(reportEntry(page, second)).toHaveAttribute(
          "aria-current",
          "true",
        );
        await expect(resultRow(page, glucose)).toContainText("250");
        await expect(
          reportsTab(page).getByText("Second visit: high"),
        ).toBeVisible();
      });

      await test.step("There are no tick boxes to print several reports", async () => {
        await expect(reportsTab(page).getByRole("checkbox")).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: "Print Selected" }),
        ).toHaveCount(0);
      });

      await test.step("Filtering by a test narrows the list", async () => {
        await reportsTab(page)
          .getByRole("combobox")
          .filter({ hasText: "All" })
          .click();
        await page
          .getByRole("combobox", { name: "Search", exact: true })
          .fill(first.order.title);
        await page
          .getByRole("option", { name: first.order.title, exact: true })
          .click();
        await expect(reportEntry(page, first)).toBeVisible();
        await expect(reportEntry(page, second)).toHaveCount(0);
        await expect(resultRow(page, cholesterol)).toContainText("150");
      });

      await test.step("A patient without reports shows No Diagnostic Reports Found", async () => {
        const otherPatientId = await createTestPatient("No Reports");
        await createTestEncounter(facilityId, otherPatientId);
        await page.goto(historyPath(facilityId, otherPatientId));
        await expect(
          page.getByText("No Diagnostic Reports Found", { exact: true }),
        ).toBeVisible();
      });
    } finally {
      await context.close();
    }
  });
});
