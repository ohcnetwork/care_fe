import { expect, test } from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import { userDisplayName } from "tests/helper/files";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { newSignedInPage } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  expandReview,
  getDiagnosticReport,
  resultsSection,
  reviewSection,
} from "./diagnosticReport";
import { orderRequestedBy } from "./labDefinitions";
import { createSingleResultLabTest } from "./labTest";
import {
  collectOnPage,
  locationIdByName,
  newSpecimenId,
  openServiceRequest,
  requestCard,
} from "./specimen";

test.use({ storageState: "tests/.auth/nurse.json" });

const DOCTOR = { username: "care-doctor", password: "Ohcn@123" };

type UserRead = Parameters<typeof userDisplayName>[0] & { id: string };

test("a nurse enters the result and a doctor approves it from the lab's list", async ({
  page,
  browser,
}) => {
  test.slow();
  const facilityId = getFacilityId();
  const [{ patientId, encounterId }, labTest, doctor, nurse, locationId] =
    await Promise.all([
      createQuestionnaireEncounter(facilityId),
      createSingleResultLabTest(facilityId),
      apiRequest<UserRead>("GET", `/api/v1/users/${DOCTOR.username}/`),
      apiRequest<UserRead>("GET", "/api/v1/users/care-nurse/"),
      locationIdByName(facilityId),
    ]);
  const order = await orderRequestedBy(
    facilityId,
    encounterId,
    labTest.definition,
    doctor.id,
  );
  const results = resultsSection(page);
  let reportId = "";

  await test.step("As the nurse: collect the tube, create the report and save the result", async () => {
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
    await results
      .getByRole("textbox", { name: labTest.result, exact: true })
      .fill("180");
    const saved = expectToast(page, "Test results saved successfully");
    await results
      .getByRole("button", { name: "Save Results", exact: true })
      .click();
    await saved;
    expect((await getDiagnosticReport(patientId, reportId)).status).toBe(
      "preliminary",
    );
  });

  const { context, page: doctorPage } = await newSignedInPage(browser, DOCTOR);
  try {
    await test.step("As the doctor: open the request from the lab's Service Requests", async () => {
      await doctorPage.goto(
        `/facility/${facilityId}/locations/${locationId}/service_requests?patient=${patientId}`,
      );
      // Each row shows the patient's id under the name.
      await doctorPage
        .getByRole("row")
        .filter({ hasText: patientId })
        .getByRole("button", { name: "See Details", exact: true })
        .click();
      await expect(doctorPage).toHaveURL(
        `/facility/${facilityId}/locations/${locationId}/service_requests/${order.id}`,
      );
      await expect(requestCard(doctorPage, order.title)).toBeVisible();
    });

    await test.step("Approve the report under Review Test Results", async () => {
      const review = reviewSection(doctorPage);
      await expect(
        review.getByRole("heading", { name: "Review Test Results" }),
      ).toBeVisible();
      await expandReview(doctorPage, labTest.report);
      await expect(review.getByRole("table")).toContainText("180");
      await review
        .getByRole("button", { name: "Approve Results", exact: true })
        .click();
      const approved = expectToast(
        doctorPage,
        "Diagnostic report approved successfully",
      );
      await doctorPage
        .getByRole("alertdialog", { name: "Confirm" })
        .getByRole("button", { name: /^Approve/ })
        .click();
      await approved;
      await expect(
        review.getByRole("heading", { name: "Diagnostic Report", exact: true }),
      ).toBeVisible();
      expect((await getDiagnosticReport(patientId, reportId)).status).toBe(
        "final",
      );
    });

    await test.step("The encounter's report card shows who filed and who requested it", async () => {
      await doctorPage.goto(
        `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/diagnostic_reports`,
      );
      const panel = doctorPage.getByRole("tabpanel", {
        name: "Diagnostic Reports",
      });
      const field = (label: string) =>
        panel
          .getByText(label, { exact: true })
          .locator("xpath=following-sibling::div[1]");
      await expect(field("filed by")).toHaveText(userDisplayName(nurse));
      await expect(field("Requested By")).toHaveText(userDisplayName(doctor));
      await expect(
        panel.getByText("Final", { exact: true }).first(),
      ).toBeVisible();
    });
  } finally {
    await context.close();
  }
});
