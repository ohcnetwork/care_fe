import { expect, type Page, test } from "@playwright/test";
import { readPrintedContent } from "tests/helper/printPdf";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  createReportViaApi,
  expandReview,
  resultsSection,
  reviewSection,
  type SeededReport,
  setReportStatus,
} from "./diagnosticReport";
import {
  createLabDefinition,
  createObservationDefinitionSeed,
} from "./labDefinitions";
import { MG_PER_DL } from "./labTest";
import { openServiceRequest, orderActivityDefinition } from "./specimen";

test.use({ storageState: "tests/.auth/nurse.json" });

/** Types the result on the request page and saves it. */
async function saveResult(
  page: Page,
  report: SeededReport,
  resultTitle: string,
  value: string,
) {
  await openServiceRequest(page, report.order);
  const results = resultsSection(page);
  await results
    .getByRole("textbox", { name: resultTitle, exact: true })
    .fill(value);
  const saved = expectToast(page, "Test results saved successfully");
  await results
    .getByRole("button", { name: "Save Results", exact: true })
    .click();
  await saved;
}

test("highlighted interpretations, including the Fallback, are bold in the review and the printout", async ({
  page,
}) => {
  test.slow();
  const facilityId = getFacilityId();
  const { patientId, encounterId } =
    await createQuestionnaireEncounter(facilityId);
  const observation = await createObservationDefinitionSeed(facilityId, {
    title: `E2E Highlighted result ${Date.now()}`,
    unit: MG_PER_DL,
    rules: [
      {
        ranges: [
          { display: "Normal", min: 70, max: 100 },
          { display: "High", min: 100, max: 200, highlight: true },
        ],
        fallback: { display: "Critical", highlight: true },
      },
    ],
  });
  const definition = await createLabDefinition(facilityId, {
    prefix: "E2E Highlight",
    observations: [observation.slug],
  });
  const reportTitle = definition.diagnostic_report_codes[0].display;
  const cases = [
    { value: "500", interpretation: "Critical", bold: true },
    { value: "150", interpretation: "High", bold: true },
    { value: "80", interpretation: "Normal", bold: false },
  ];
  const reports: SeededReport[] = [];
  for (const _ of cases) {
    reports.push(
      await createReportViaApi(
        patientId,
        await orderActivityDefinition(facilityId, encounterId, definition),
      ),
    );
  }

  for (const [index, { value, interpretation, bold }] of cases.entries()) {
    await test.step(`${value} saves as ${interpretation}${bold ? " in bold" : ", not bold"}`, async () => {
      await saveResult(page, reports[index], observation.title, value);
      // Saving re-renders the review card; reload before expanding it.
      await page.reload();
      const toggle = (state: "Expand" | "Collapse") =>
        reviewSection(page).getByRole("button", {
          name: `${state} ${reportTitle}`,
          exact: true,
        });
      await expect(toggle("Expand").or(toggle("Collapse"))).toBeVisible();
      await expandReview(page, reportTitle);
      const row = reviewSection(page)
        .getByRole("row")
        .filter({ hasText: observation.title });
      await expect(row).toHaveCount(1);
      const cells = row.getByRole("cell");
      await expect(cells.last()).toHaveText(interpretation, {
        useInnerText: true,
      });
      const weight = bold ? "600" : "400";
      await expect(cells.last()).toHaveCSS("font-weight", weight);
      await expect(cells.nth(1).locator("span").first()).toHaveCSS(
        "font-weight",
        weight,
      );
    });
  }

  await test.step("The printout bolds the same rows", async () => {
    for (const report of reports) await setReportStatus(report, "final");
    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/diagnostic_reports/${reports.map(({ id }) => id).join(",")}/print`,
    );
    await expect(page.getByRole("button", { name: /^Print/ })).toBeEnabled();
    const { runs } = await readPrintedContent(page);
    const font = (text: string) => {
      const run = runs.find((candidate) => candidate.text.trim() === text);
      expect(run, `printed "${text}"`).toBeDefined();
      return run!.font;
    };
    // Reference ranges always print in the regular weight.
    const regular = font("Normal: 70 - 100");
    for (const { value, interpretation, bold } of cases) {
      // The value prints with its unit.
      for (const text of [`${value} mg/dL`, interpretation]) {
        if (bold) {
          expect(font(text), `"${text}" in bold`).not.toBe(regular);
        } else {
          expect(font(text), `"${text}" in the regular weight`).toBe(regular);
        }
      }
    }
    // Both highlighted rows print in the same bold font.
    expect(font("Critical")).toBe(font("High"));
  });
});
