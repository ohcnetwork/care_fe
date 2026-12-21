import { expect, type Page, test } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";

import { resultsSection } from "./diagnosticReport";
import {
  createLabDefinition,
  createObservationDefinitionSeed,
} from "./labDefinitions";
import { MG_PER_DL } from "./labTest";
import {
  collectOnPage,
  LAB_TESTS,
  newSpecimenId,
  openServiceRequest,
  orderActivityDefinition,
  orderLabTest,
  specimensSection,
} from "./specimen";

test.use({ storageState: "tests/.auth/nurse.json" });

const COLLECT_FIRST =
  "Please collect the required specimen before creating a report";

function createReportButton(page: Page) {
  return resultsSection(page).getByRole("button", {
    name: "Create Report",
    exact: true,
  });
}

test.describe("Specimen requirements of a lab request", () => {
  let facilityId: string;
  let encounterId: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ encounterId } = await createQuestionnaireEncounter(facilityId));
  });

  test("a test that needs two specimens allows a report only once both are collected", async ({
    page,
  }) => {
    const observation = await createObservationDefinitionSeed(facilityId, {
      title: `E2E Two specimen result ${Date.now()}`,
      unit: MG_PER_DL,
    });
    const definition = await createLabDefinition(facilityId, {
      prefix: "E2E Two specimens",
      specimens: ["lipid-panel-blood-specimen", "urinalysis-specimen"],
      observations: [observation.slug],
    });
    const order = await orderActivityDefinition(
      facilityId,
      encounterId,
      definition,
    );
    const specimens = specimensSection(page);
    const createReport = createReportButton(page);

    await test.step("Neither tube is collected: no report yet", async () => {
      await openServiceRequest(page, order);
      await expect(specimens.getByText("0 of 2 collected")).toBeVisible();
      for (const { title } of definition.specimen_requirements) {
        await expect(specimens.getByText(title, { exact: true })).toBeVisible();
      }
      await expect(resultsSection(page).getByText(COLLECT_FIRST)).toBeVisible();
      await expect(createReport).toBeDisabled();
    });

    await test.step("One tube collected: still no report", async () => {
      await collectOnPage(page, { specimenId: newSpecimenId() });
      await expect(specimens.getByText("1 of 2 collected")).toBeVisible();
      await expect(resultsSection(page).getByText(COLLECT_FIRST)).toBeVisible();
      await expect(createReport).toBeDisabled();
    });

    await test.step("Both tubes collected: Create Report is enabled", async () => {
      await collectOnPage(page, { specimenId: newSpecimenId() });
      await expect(specimens.getByText("2 of 2 collected")).toBeVisible();
      await expect(resultsSection(page).getByText(COLLECT_FIRST)).toHaveCount(
        0,
      );
      await expect(createReport).toBeEnabled();
    });
  });

  test("the Requirements button lists the tube's requirements, and a collected tube's details add its Specimen ID", async ({
    page,
  }) => {
    const order = await orderLabTest(
      facilityId,
      encounterId,
      LAB_TESTS.lipidPanel,
    );
    const specimens = specimensSection(page);
    const popover = page.getByRole("dialog");
    const scanned = newSpecimenId();

    await test.step("Requirements beside the tube to collect shows the specimen definition", async () => {
      await openServiceRequest(page, order);
      await specimens
        .getByRole("button", { name: "Requirements", exact: true })
        .click();
      await expect(popover).toBeVisible();
      for (const [label, value] of [
        ["Required Type", "Blood venous"],
        ["Container", "Serum separator tube (SST, Gold-top)"],
        ["Min. Volume", "2 milliliter"],
        ["Patient Prep", "After fasting"],
        ["Retention", "7 days"],
      ]) {
        await expect(popover.getByText(label, { exact: true })).toBeVisible();
        await expect(popover.getByText(value, { exact: true })).toBeVisible();
      }
      await expect(popover.getByText("Specimen ID")).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(popover).toBeHidden();
    });

    await test.step("Specimen Details of the collected tube adds its Specimen ID", async () => {
      await collectOnPage(page, { specimenId: scanned });
      await expect(specimens.getByText("1 of 1 collected")).toBeVisible();
      await specimens
        .getByRole("button", { name: "Specimen Details", exact: true })
        .click();
      await expect(popover).toBeVisible();
      await expect(
        popover.getByText("Specimen ID", { exact: true }),
      ).toBeVisible();
      await expect(popover.getByText(scanned, { exact: true })).toBeVisible();
      await expect(
        popover.getByText("Required Type", { exact: true }),
      ).toBeVisible();
      await expect(
        popover.getByText("Blood venous", { exact: true }),
      ).toBeVisible();
    });
  });
});
