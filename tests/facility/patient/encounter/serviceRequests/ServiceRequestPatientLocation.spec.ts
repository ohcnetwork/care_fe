import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import {
  assignLocationToEncounter,
  createLocation,
} from "tests/helper/locations";
import { readPrintedText } from "tests/helper/printPdf";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";

import { createFinalReport } from "./diagnosticReport";
import { createSingleResultLabTest } from "./labTest";
import { openServiceRequest, requestCard } from "./specimen";

test.use({ storageState: "tests/.auth/staff.json" });

const CONCLUSION = "Repeat after fasting";

/** The "Patient Location" block of the request card. */
function patientLocation(page: Page, title: string) {
  return requestCard(page, title)
    .locator("div")
    .filter({
      has: page.getByRole("heading", { name: "Patient Location", exact: true }),
    })
    .last();
}

/** Opens the report's print preview and returns the printed text. */
async function printedReport(
  page: Page,
  facilityId: string,
  patientId: string,
  reportId: string,
) {
  await page.goto(
    `/facility/${facilityId}/patient/${patientId}/diagnostic_reports/${reportId}/print`,
  );
  await expect(page.getByRole("button", { name: /^Print/ })).toBeEnabled();
  return readPrintedText(page);
}

test.describe("Patient location on a lab request", () => {
  test("an admitted patient's request and report show the ward and bed; an outpatient's do not", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const token = faker.string.alphanumeric(8);
    const [admitted, outpatient, labTest, ward] = await Promise.all([
      createQuestionnaireEncounter(facilityId, { encounterClass: "imp" }),
      createQuestionnaireEncounter(facilityId),
      createSingleResultLabTest(facilityId),
      createLocation(request, facilityId, {
        name: `E2E Ward ${token}`,
        form: "wa",
      }),
    ]);
    const bed = await createLocation(request, facilityId, {
      name: `E2E Bed ${token}`,
      form: "bd",
      parent: ward.id,
    });
    await assignLocationToEncounter(
      request,
      facilityId,
      bed.id,
      admitted.encounterId,
    );
    const [admittedReport, outpatientReport] = await Promise.all([
      createFinalReport(facilityId, admitted.patientId, admitted.encounterId, {
        definition: labTest.definition,
        value: "150",
        conclusion: CONCLUSION,
      }),
      createFinalReport(
        facilityId,
        outpatient.patientId,
        outpatient.encounterId,
        {
          definition: labTest.definition,
          value: "150",
          conclusion: CONCLUSION,
        },
      ),
    ]);

    await test.step("The admitted patient's request shows the ward and the bed", async () => {
      await openServiceRequest(page, admittedReport.order);
      const location = patientLocation(page, admittedReport.order.title);
      await expect(location).toBeVisible();
      await expect(
        location.getByText(ward.name, { exact: true }),
      ).toBeVisible();
      await expect(location.getByText(bed.name, { exact: true })).toBeVisible();
    });

    await test.step("Its printed report lists the Location", async () => {
      const text = await printedReport(
        page,
        facilityId,
        admitted.patientId,
        admittedReport.id,
      );
      // Detail rows print as "Label : value".
      expect(text).toContain(`Location : ${bed.name}`);
    });

    await test.step("The outpatient's request has no Patient Location", async () => {
      await openServiceRequest(page, outpatientReport.order);
      // The card has loaded once its Tags block shows.
      const card = requestCard(page, outpatientReport.order.title);
      await expect(
        card.getByRole("heading", { name: "Tags", exact: true }),
      ).toBeVisible();
      await expect(
        card.getByRole("heading", { name: "Patient Location", exact: true }),
      ).toHaveCount(0);
    });

    await test.step("Its printed report has no Location", async () => {
      const text = await printedReport(
        page,
        facilityId,
        outpatient.patientId,
        outpatientReport.id,
      );
      expect(text).toContain(CONCLUSION);
      expect(text).toContain("Requested By :");
      expect(text).not.toContain("Location");
    });
  });
});
