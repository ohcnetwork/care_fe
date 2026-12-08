import { expect, type Locator, type Page } from "@playwright/test";
import { apiRequest } from "tests/helper/api";

import {
  type ActivityDefinition,
  collectSpecimenViaApi,
  type LabOrder,
  newSpecimenId,
  orderActivityDefinition,
  orderLabTest,
} from "./specimen";

/**
 * Diagnostic reports for the service request specs, against the real
 * backend. Reports are seeded through the calls the request page makes
 * (Create Report, Save Results, Approve Results); the entry and approval
 * specs drive those steps through the UI instead.
 */

/** The laboratory category the request page gives every report it creates. */
export const LAB_CATEGORY = {
  code: "LAB",
  display: "Laboratory",
  system: "http://terminology.hl7.org/CodeSystem/v2-0074",
};

export interface DiagnosticReportRead {
  id: string;
  status: string;
  conclusion: string | null;
  code: { code: string; display: string } | null;
  observations: { id: string; status: string; value: { value: string } }[];
}

export interface SeededReport {
  id: string;
  patientId: string;
  order: LabOrder;
}

function reportPath(patientId: string, reportId = "") {
  return `/api/v1/patient/${patientId}/diagnostic_report/${reportId ? `${reportId}/` : ""}`;
}

export function getDiagnosticReport(
  patientId: string,
  reportId: string,
): Promise<DiagnosticReportRead> {
  return apiRequest("GET", reportPath(patientId, reportId));
}

/** Creates a preliminary report for the order, as Create Report does. */
export async function createReportViaApi(
  patientId: string,
  order: LabOrder,
): Promise<SeededReport> {
  const created = await apiRequest<{ id: string }>(
    "POST",
    reportPath(patientId),
    {
      status: "preliminary",
      category: LAB_CATEGORY,
      service_request: order.id,
      code: order.definition.diagnostic_report_codes[0],
    },
  );
  return { id: created.id, patientId, order };
}

/**
 * Saves a value for the order's first result, and optionally a conclusion, as
 * Save Results does.
 */
export async function saveResultsViaApi(
  report: SeededReport,
  { value, conclusion = "" }: { value: string; conclusion?: string },
) {
  const [definition] = report.order.definition.observation_result_requirements;
  await apiRequest(
    "POST",
    `${reportPath(report.patientId, report.id)}upsert_observations/`,
    {
      observations: [
        {
          observation_definition: definition.slug,
          observation: {
            status: "final",
            value_type: definition.permitted_data_type,
            effective_datetime: new Date().toISOString(),
            value: { value },
          },
        },
      ],
    },
  );
  await setReportStatus(report, "preliminary", conclusion);
}

/** Updates the report's status (and conclusion), as Approve Results does for `final`. */
export async function setReportStatus(
  report: SeededReport,
  status: "preliminary" | "final",
  conclusion = "",
) {
  await apiRequest("PUT", reportPath(report.patientId, report.id), {
    id: report.id,
    status,
    category: LAB_CATEGORY,
    code: report.order.definition.diagnostic_report_codes[0],
    note: null,
    conclusion,
  });
}

/**
 * Orders a fixture lab test (or `definition`, an activity definition the spec
 * created), collects its specimen, and files a final report with one result
 * value and a conclusion, all through the API.
 */
export async function createFinalReport(
  facilityId: string,
  patientId: string,
  encounterId: string,
  {
    title,
    definition,
    value,
    conclusion,
  }: {
    title?: string;
    definition?: ActivityDefinition;
    value: string;
    conclusion: string;
  },
): Promise<SeededReport> {
  const order = definition
    ? await orderActivityDefinition(facilityId, encounterId, definition)
    : await orderLabTest(facilityId, encounterId, title);
  await collectSpecimenViaApi(order, newSpecimenId());
  const report = await createReportViaApi(patientId, order);
  await saveResultsViaApi(report, { value, conclusion });
  await setReportStatus(report, "final", conclusion);
  return report;
}

/** The Test Result Entries / Test Results Entry area of the request page. */
export function resultsSection(page: Page): Locator {
  return page.locator("#service-request-section-results");
}

/** The review area of the request page (Review Test Results / Diagnostic Report). */
export function reviewSection(page: Page): Locator {
  return page.locator("#service-request-section-review");
}

/** Waits for a report's review card to load its results. */
export async function expandReview(page: Page, reportTitle: string) {
  const review = reviewSection(page);
  const toggle = review.getByRole("button", {
    name: `Expand ${reportTitle}`,
    exact: true,
  });
  if (await toggle.isVisible()) await toggle.click();
  await expect(
    review.getByRole("button", {
      name: `Collapse ${reportTitle}`,
      exact: true,
    }),
  ).toBeVisible();
}
