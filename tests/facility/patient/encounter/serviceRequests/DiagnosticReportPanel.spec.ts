import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import { readPrintedText } from "tests/helper/printPdf";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  expandReview,
  resultsSection,
  reviewSection,
} from "./diagnosticReport";
import {
  type ComponentSeed,
  createLabDefinition,
  createObservationDefinitionSeed,
} from "./labDefinitions";
import {
  type Coding,
  collectOnPage,
  getActivityDefinition,
  newSpecimenId,
  openServiceRequest,
  orderActivityDefinition,
} from "./specimen";

test.use({ storageState: "tests/.auth/nurse.json" });

const CBC_PANEL = "Complete Blood Count (CBC) Panel";

interface FixtureComponent {
  code: Coding;
  permitted_unit: Coding;
  qualified_ranges: { ranges: { min?: number; max?: number }[] }[];
}

/** The values typed per component: Hemoglobin low, the rest normal. */
const VALUES: Record<string, string> = {
  Hemoglobin: "10",
  Hematocrit: "45",
  Erythrocytes: "5",
  Leukocytes: "7",
  Platelets: "250",
};

/** The value typed for a component: its own, or the middle of its normal range. */
function valueOf(name: string, low: number, high: number): string {
  return VALUES[name] ?? String((low + high) / 2);
}

/**
 * A copy of the fixture CBC panel whose components keep their codes, units
 * and normal range, with a Low range below it and a High range above it (the
 * fixture's components have only the normal range, so nothing would read
 * Low). Returns the copy's activity definition and its components.
 */
async function createCbcPanel(facilityId: string) {
  const fixture = await getActivityDefinition(facilityId, CBC_PANEL);
  const [panel] = fixture.observation_result_requirements as unknown as {
    title: string;
    code: Coding;
    component: FixtureComponent[];
  }[];
  const components: (ComponentSeed & { low: number; high: number })[] =
    panel.component.map((component) => {
      const { min, max } = component.qualified_ranges[0].ranges[0];
      const low = Number(min);
      const high = Number(max);
      return {
        code: component.code,
        unit: component.permitted_unit,
        low,
        high,
        rules: [
          {
            ranges: [
              { display: "Low", max: low },
              { display: "Normal", min: low, max: high },
              { display: "High", min: high },
            ],
          },
        ],
      };
    });
  const observation = await createObservationDefinitionSeed(facilityId, {
    title: `E2E CBC ${faker.string.alphanumeric(8)}`,
    dataType: "string",
    code: panel.code,
    components,
  });
  const definition = await createLabDefinition(facilityId, {
    prefix: "E2E CBC Panel",
    specimens: ["cbc-blood-specimen"],
    observations: [observation.slug],
    reportCode: fixture.diagnostic_report_codes[0],
  });
  return { definition, observation, components };
}

test("a panel takes one result per component and reports each with its range and interpretation", async ({
  page,
}) => {
  test.slow();
  const facilityId = getFacilityId();
  const [{ patientId, encounterId }, cbc] = await Promise.all([
    createQuestionnaireEncounter(facilityId),
    createCbcPanel(facilityId),
  ]);
  const order = await orderActivityDefinition(
    facilityId,
    encounterId,
    cbc.definition,
  );
  const reportTitle = cbc.definition.diagnostic_report_codes[0].display;
  const results = resultsSection(page);
  const review = reviewSection(page);
  const names = cbc.components.map(({ code }) => code.display);
  let reportId = "";

  await test.step("Collect the tube and create the report", async () => {
    await openServiceRequest(page, order);
    await collectOnPage(page, { specimenId: newSpecimenId() });
    const created = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          `/api/v1/patient/${patientId}/diagnostic_report/` &&
        response.request().method() === "POST",
    );
    await results
      .getByRole("button", { name: "Create Report", exact: true })
      .click();
    reportId = ((await (await created).json()) as { id: string }).id;
    await expectToast(page, "Diagnostic report created successfully");
  });

  await test.step("The panel shows one field per component, with its unit", async () => {
    const group = results.getByRole("group", {
      name: cbc.observation.title,
      exact: true,
    });
    await expect(group).toBeVisible();
    for (const name of [
      "Hemoglobin",
      "Hematocrit",
      "Erythrocytes",
      "Platelets",
    ]) {
      expect(names).toContain(name);
    }
    for (const { code, unit } of cbc.components) {
      const field = group.getByRole("textbox", {
        name: code.display,
        exact: true,
      });
      await expect(field).toHaveCount(1);
      await expect(field).toHaveAccessibleDescription(unit.code);
    }
  });

  await test.step("Enter Hemoglobin 10 and normal values, save and approve", async () => {
    for (const { code, low, high } of cbc.components) {
      await results
        .getByRole("textbox", { name: code.display, exact: true })
        .fill(valueOf(code.display, low, high));
    }
    const saved = expectToast(page, "Test results saved successfully");
    await results
      .getByRole("button", { name: "Save Results", exact: true })
      .click();
    await saved;
    await review
      .getByRole("button", { name: "Approve Results", exact: true })
      .click();
    const approved = expectToast(
      page,
      "Diagnostic report approved successfully",
    );
    await page
      .getByRole("alertdialog", { name: "Confirm" })
      .getByRole("button", { name: /^Approve/ })
      .click();
    await approved;
  });

  await test.step("The review lists the panel with a row per component", async () => {
    await page.reload();
    await expect(
      review.getByRole("heading", { name: "Diagnostic Report", exact: true }),
    ).toBeVisible();
    await expandReview(page, reportTitle);
    const table = review.getByRole("table");
    await expect(
      table.getByRole("row").filter({ hasText: cbc.observation.title }),
    ).toHaveCount(1);
    for (const { code, unit, low, high } of cbc.components) {
      const row = table.getByRole("row").filter({ hasText: code.display });
      await expect(row).toHaveCount(1);
      const cells = row.getByRole("cell");
      await expect(cells.nth(1)).toContainText(
        valueOf(code.display, low, high),
      );
      await expect(cells.nth(1)).toContainText(unit.code);
      await expect(cells.nth(2)).toContainText(`Normal: ${low} - ${high}`);
      await expect(cells.nth(3)).toHaveText(
        code.display === "Hemoglobin" ? "Low" : "Normal",
        { useInnerText: true },
      );
    }
  });

  await test.step("The printed report lists the same rows", async () => {
    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/diagnostic_reports/${reportId}/print`,
    );
    await expect(page.getByRole("button", { name: /^Print/ })).toBeEnabled();
    const text = await readPrintedText(page);
    expect(text).toContain(cbc.observation.title);
    const hemoglobin = cbc.components.find(
      ({ code }) => code.display === "Hemoglobin",
    )!;
    // Each row prints as: name, value with unit, ranges, interpretation.
    expect(text).toContain(
      `Hemoglobin 10 g/dL Low: < ${hemoglobin.low} Normal: ${hemoglobin.low} - ${hemoglobin.high} High: > ${hemoglobin.high} Low`,
    );
    for (const { code } of cbc.components) {
      expect(text).toContain(code.display);
    }
  });

  // The report is saved final, with the Hemoglobin component read as Low.
  const saved = await apiRequest<{
    status: string;
    observations: {
      component: { code: Coding; interpretation?: { display?: string } }[];
    }[];
  }>("GET", `/api/v1/patient/${patientId}/diagnostic_report/${reportId}/`);
  expect(saved.status).toBe("final");
  expect(
    saved.observations[0].component.map(({ code, interpretation }) => [
      code.display,
      interpretation?.display,
    ]),
  ).toEqual(
    cbc.components.map(({ code }) => [
      code.display,
      code.display === "Hemoglobin" ? "Low" : "Normal",
    ]),
  );
});
