import { faker } from "@faker-js/faker";
import { linkCard } from "tests/facility/settings/services/serviceForm";
import { apiList } from "tests/helper/api";
import { FILE_FIXTURES } from "tests/helper/files";
import { readPrintedContent } from "tests/helper/printPdf";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { apiStorageState } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { expect, test } from "tests/test";

import {
  getDiagnosticReport,
  resultsSection,
  reviewSection,
} from "./diagnosticReport";
import { createLabDefinition } from "./labDefinitions";
import { createServiceRequest } from "./serviceRequest";
import {
  type Coding,
  LAB_LOCATION,
  LAB_SERVICE,
  requestCard,
  specimensSection,
} from "./specimen";

test.use({
  storageState: async ({ baseURL }, use) =>
    use(
      await apiStorageState(
        { username: "care-doctor", password: "Ohcn@123" },
        baseURL,
      ),
    ),
});

const CHEST_XRAY: Coding = {
  system: "http://loinc.org",
  code: "36643-5",
  display: "XR Chest 2 Views",
};

test("an imaging request without specimens or results reports a conclusion and an image", async ({
  page,
}) => {
  test.slow();
  const facilityId = getFacilityId();
  const [{ patientId, encounterId }, definition] = await Promise.all([
    createQuestionnaireEncounter(facilityId),
    createLabDefinition(facilityId, {
      prefix: "E2E Chest X-ray",
      classification: "imaging",
      reportCode: CHEST_XRAY,
      inLabTestsCategory: true,
    }),
  ]);
  const conclusion = `No acute cardiopulmonary findings ${faker.string.alphanumeric(6)}`;
  const fileName = `Chest film ${faker.string.alphanumeric(6)}`;
  const results = resultsSection(page);
  const review = reviewSection(page);
  let requestId = "";
  let reportId = "";

  await test.step("Order the imaging study from the encounter", async () => {
    await createServiceRequest(
      page,
      facilityId,
      patientId,
      encounterId,
      false,
      {
        activityDefinition: definition.title,
      },
    );
    const [request] = await apiList<{ id: string }>(
      `/api/v1/facility/${facilityId}/service_request/?encounter=${encounterId}`,
    );
    requestId = request.id;
  });

  await test.step("Open it from the location's View Requests", async () => {
    await page.goto(`/facility/${facilityId}/services`);
    await page
      .getByRole("textbox", { name: "Search healthcare services..." })
      .fill(LAB_SERVICE);
    await linkCard(page, LAB_SERVICE).click();
    const location = linkCard(page, LAB_LOCATION);
    await expect(location).toContainText("View Requests");
    await location.click();
    await expect(page).toHaveURL(
      new RegExp(
        `/facility/${facilityId}/locations/[0-9a-f-]{36}/service_requests(\\?|$)`,
      ),
    );
    // Narrow the lab's list to this patient, as its patient filter does.
    const url = new URL(page.url());
    url.searchParams.set("patient", patientId);
    await page.goto(`${url.pathname}${url.search}`);
    await page
      .getByRole("row")
      .filter({ hasText: patientId })
      .getByRole("button", { name: "See Details", exact: true })
      .click();
    await expect(page).toHaveURL(
      new RegExp(`/locations/[0-9a-f-]{36}/service_requests/${requestId}$`),
    );
    await expect(requestCard(page, definition.title)).toBeVisible();
  });

  await test.step("No Specimens card, and Create Report works at once", async () => {
    await expect(
      results.getByRole("button", { name: "Create Report", exact: true }),
    ).toBeEnabled();
    await expect(specimensSection(page)).toHaveCount(0);
    await expect(
      page.getByText(
        "Please collect the required specimen before creating a report",
      ),
    ).toHaveCount(0);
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

  await test.step("Attach the image under Result Document", async () => {
    await expect(
      results.getByRole("heading", { name: "Result Document", exact: true }),
    ).toBeVisible();
    const chooser = page.waitForEvent("filechooser");
    await results
      .getByRole("button", { name: "Upload Files", exact: true })
      .click();
    await (await chooser).setFiles(FILE_FIXTURES.png);
    const dialog = page.getByRole("dialog", { name: "Upload File" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("textbox", { name: "File Name" }).fill(fileName);
    const uploaded = expectToast(page, "File Uploaded Successfully");
    await dialog.getByRole("button", { name: "Upload" }).click();
    await uploaded;
    await expect(dialog).toBeHidden();
    await expect(results.getByText(fileName)).toBeVisible();
  });

  await test.step("Type the conclusion and save the results", async () => {
    await results
      .getByRole("textbox", { name: "Conclusion", exact: true })
      .fill(conclusion);
    // Without results, the save is a report save.
    const saved = expectToast(page, "Diagnostic report saved successfully");
    await results
      .getByRole("button", { name: "Save Results", exact: true })
      .click();
    await saved;
    expect((await getDiagnosticReport(patientId, reportId)).conclusion).toBe(
      conclusion,
    );
  });

  await test.step("Approve the report", async () => {
    // Saving opens the review card by itself; open it if it is closed.
    const toggle = (state: "Expand" | "Collapse") =>
      review.getByRole("button", {
        name: `${state} ${CHEST_XRAY.display}`,
        exact: true,
      });
    // Each try clicks Expand if the card is closed, then gives it a moment
    // to open. The short timeout is deliberate: the card can open by itself
    // between the check and the click (which closes it again), and the next
    // try must come soon rather than after the default timeout.
    await expect(async () => {
      if (await toggle("Expand").isVisible()) await toggle("Expand").click();
      await expect(toggle("Collapse")).toBeVisible({ timeout: 2_000 });
    }).toPass();
    await expect(review.getByText(conclusion)).toBeVisible();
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
    expect((await getDiagnosticReport(patientId, reportId)).status).toBe(
      "final",
    );
  });

  await test.step("The printed report shows the conclusion and the image", async () => {
    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/diagnostic_reports/${reportId}/print`,
    );
    await expect(page.getByRole("button", { name: /^Print/ })).toBeEnabled();
    const { runs, images } = await readPrintedContent(page);
    const text = runs.map(({ text }) => text).join(" ");
    expect(text).toContain(CHEST_XRAY.display);
    expect(text).toContain(conclusion);
    expect(images).toBeGreaterThan(0);
  });
});
