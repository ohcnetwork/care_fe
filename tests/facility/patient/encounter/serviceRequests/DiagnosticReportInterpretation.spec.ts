import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  createObservationDefinition,
  type SeededObservationDefinition,
} from "tests/facility/settings/observationDefinition/observationDefinitionSeed";
import { apiRequest } from "tests/helper/api";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  createReportViaApi,
  expandReview,
  resultsSection,
  reviewSection,
  type SeededReport,
} from "./diagnosticReport";
import {
  getActivityDefinition,
  LAB_TESTS,
  openServiceRequest,
  orderLabTest,
} from "./specimen";

test.use({ storageState: "tests/.auth/user.json" });

interface ReportObservations {
  observations: {
    value: { value: string };
    interpretation: { display?: string } | null;
  }[];
}

/**
 * Creates an activity definition (no specimen needed) whose only result is
 * `definition`, from the fixture Fasting Blood Glucose test's code, category
 * and report code. Its slug follows its title, so `orderLabTest` finds it.
 */
async function createActivityDefinitionFor(
  facilityId: string,
  definition: SeededObservationDefinition,
): Promise<string> {
  const template = await getActivityDefinition(
    facilityId,
    LAB_TESTS.fastingBloodGlucose,
  );
  const suffix = faker.string.alphanumeric(8).toLowerCase();
  const title = `E2E Interpretation ${suffix}`;
  const { category } = await apiRequest<{ category: { slug: string } }>(
    "GET",
    `/api/v1/facility/${facilityId}/activity_definition/${template.slug}/`,
  );
  await apiRequest(
    "POST",
    `/api/v1/facility/${facilityId}/activity_definition/`,
    {
      title,
      slug_value: `e2e-interpretation-${suffix}`,
      facility: facilityId,
      status: "active",
      classification: "laboratory",
      kind: "service_request",
      code: template.code,
      description: "Observation interpretation test",
      usage: "Observation interpretation test",
      category: category.slug,
      diagnostic_report_codes: template.diagnostic_report_codes.slice(0, 1),
      observation_result_requirements: [definition.slug],
      specimen_requirements: [],
      charge_item_definitions: [],
      locations: [],
      healthcare_service: null,
      body_site: null,
      derived_from_uri: null,
    },
  );
  return title;
}

/** Types the result on the request page and saves it. */
async function enterResult(
  page: Page,
  report: SeededReport,
  definition: SeededObservationDefinition,
  value: string,
) {
  await openServiceRequest(page, report.order);
  const results = resultsSection(page);
  await results
    .getByRole("textbox", { name: definition.title, exact: true })
    .fill(value);
  await results
    .getByRole("button", { name: "Save Results", exact: true })
    .click();
  await expectToast(page, "Test results saved successfully");
}

/**
 * Reloads the request page (saving re-renders the review card, which can
 * undo a click on its toggle) and expands the report's review card.
 */
async function openReview(page: Page, reportTitle: string) {
  await page.reload();
  const review = reviewSection(page);
  const toggle = (state: "Expand" | "Collapse") =>
    review.getByRole("button", {
      name: `${state} ${reportTitle}`,
      exact: true,
    });
  await expect(toggle("Expand").or(toggle("Collapse"))).toBeVisible();
  await expandReview(page, reportTitle);
  return review;
}

/**
 * When a result is saved on a diagnostic report, Care interprets it with
 * the first interpretation rule whose conditions match the patient; a later
 * rule is never tried (care `utils/evaluators/interpretation_evaluator.py`).
 */
test.describe("Interpret diagnostic report results with the observation definition's rules", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  let definition: SeededObservationDefinition;
  let activityTitle: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    // The test patient is male.
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
    definition = await createObservationDefinition(facilityId, {
      dataType: "quantity",
      rules: [
        {
          title: "Male range",
          conditions: [
            { metric: "patient_gender", operation: "equality", value: "male" },
          ],
          ranges: [
            { display: "Normal", min: 1, max: 100 },
            { display: "High", min: 101, max: 200 },
          ],
        },
        {
          title: "Everyone else",
          ranges: [{ display: "Later rule", min: 1, max: 1000 }],
        },
      ],
    });
    activityTitle = await createActivityDefinitionFor(facilityId, definition);
  });

  test("the first matching rule interprets the result; a value outside its ranges gets no interpretation", async ({
    page,
  }) => {
    const report = await createReportViaApi(
      patientId,
      await orderLabTest(facilityId, encounterId, activityTitle),
    );
    const reportTitle =
      report.order.definition.diagnostic_report_codes[0].display;
    const savedObservations = async (reportId: string) =>
      (
        await apiRequest<ReportObservations>(
          "GET",
          `/api/v1/patient/${patientId}/diagnostic_report/${reportId}/`,
        )
      ).observations;

    await test.step("150 falls in the first rule's High range", async () => {
      await enterResult(page, report, definition, "150");
      const row = (await openReview(page, reportTitle))
        .getByRole("row")
        .filter({ hasText: definition.title });
      await expect(row).toHaveCount(1);
      await expect(row.getByRole("cell").nth(1)).toHaveText("150", {
        useInnerText: true,
      });
      await expect(row.getByRole("cell").last()).toHaveText("High", {
        useInnerText: true,
      });
      const [observation] = await savedObservations(report.id);
      expect(observation.interpretation?.display).toBe("High");
    });

    await test.step("500 matches no range of the first rule, and the later rule is not tried", async () => {
      // A second order of the same test, for the same patient.
      const second = await createReportViaApi(
        patientId,
        await orderLabTest(facilityId, encounterId, activityTitle),
      );
      await enterResult(page, second, definition, "500");
      const review = await openReview(page, reportTitle);
      const row = review.getByRole("row").filter({ hasText: definition.title });
      await expect(row).toHaveCount(1);
      await expect(row.getByRole("cell").nth(1)).toHaveText("500", {
        useInnerText: true,
      });
      // Without an interpretation the table has no Interpretation column,
      // and "Later rule" (the second rule's range) is not applied.
      await expect(
        review.getByRole("columnheader", { name: "Interpretation" }),
      ).toHaveCount(0);
      const [observation] = await savedObservations(second.id);
      expect(observation.value.value).toBe("500");
      expect(observation.interpretation?.display).toBeUndefined();
    });
  });
});
