import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { apiList } from "tests/helper/api";
import {
  type ChargeItemRead,
  createInvoice,
  issueInvoice,
  setInvoiceStatus,
} from "tests/helper/billing";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import { clickTabOrMenuItem, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  createReportViaApi,
  saveResultsViaApi,
  setReportStatus,
} from "./diagnosticReport";
import { createServiceRequest } from "./serviceRequest";
import {
  collectSpecimenViaApi,
  LAB_TESTS,
  locationIdByName,
  openServiceRequest,
  orderLabTest,
  requestCard,
  specimensSection,
} from "./specimen";

test.use({ storageState: "tests/.auth/user.json" });

test("completes from the bar once every report is final", async ({ page }) => {
  const facilityId = getFacilityId();
  const { patientId, encounterId } =
    await createQuestionnaireEncounter(facilityId);
  const order = await orderLabTest(
    facilityId,
    encounterId,
    LAB_TESTS.lipidPanel,
  );
  await collectSpecimenViaApi(order);
  // Seeded through the API: entry and approval have their own specs.
  const finalReport = await createReportViaApi(patientId, order);
  await saveResultsViaApi(finalReport, { value: "180" });
  await setReportStatus(finalReport, "final");
  const pendingReport = await createReportViaApi(patientId, order);
  await saveResultsViaApi(pendingReport, { value: "190" });
  // Pay the request's charge item, so only the reports hold completion back.
  const [chargeItem] = await apiList<ChargeItemRead>(
    `/api/v1/facility/${facilityId}/charge_item/?service_resource=service_request&service_resource_id=${order.id}`,
  );
  const [account] = await apiList<{ id: string }>(
    `/api/v1/facility/${facilityId}/account/?patient=${patientId}&status=active`,
  );
  const invoice = await createInvoice(facilityId, {
    accountId: account.id,
    chargeItemIds: [chargeItem.id],
  });
  await issueInvoice(facilityId, invoice.id);
  await setInvoiceStatus(facilityId, invoice.id, "balanced");

  const card = requestCard(page, order.title);
  const markAsComplete = page.getByRole("button", {
    name: /^Mark as Complete\b/,
  });
  const dialog = page.getByRole("dialog", { name: "Add Completion Note" });
  const note = `Completed after review ${faker.string.alphanumeric(6)}`;

  await test.step("A pending report keeps the bar's button disabled", async () => {
    await openServiceRequest(page, order);
    await expect(
      page.getByText("Complete Service Request", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("1 of 2 reports is pending final review", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(markAsComplete).toBeDisabled();
  });

  await test.step("With every report final the bar shows its help text", async () => {
    await setReportStatus(pendingReport, "final");
    await page.reload();
    await expect(
      page.getByText(
        "Ensure all invoices, observations, and results are completed before marking this request as complete.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(markAsComplete).toBeEnabled();
  });

  await test.step("Save & Complete completes the request with its note", async () => {
    await markAsComplete.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("note")).toHaveCount(0);
    await dialog
      .getByRole("textbox", { name: "Completion Note", exact: true })
      .fill(note);
    const completed = expectToast(page, "Service request marked as completed");
    await dialog.getByRole("button", { name: /^Save & Complete/ }).click();
    await completed;
    await expect(card.getByText("Completed", { exact: true })).toBeVisible();
    await expect(card).toContainText(`Note: ${note}`);
    await expect(markAsComplete).toHaveCount(0);
  });

  await test.step("A completed request locks its specimens but keeps tags", async () => {
    await page.reload();
    await expect(card.getByText("Completed", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "More Actions", exact: true }),
    ).toHaveCount(0);
    await expect(
      card.getByRole("link", { name: /^View Full Report/ }),
    ).toBeVisible();
    await expect(
      card.getByRole("button", { name: "Add Tags", exact: true }),
    ).toBeEnabled();
    const specimens = specimensSection(page);
    await specimens
      .getByRole("button", { name: "Expand", exact: true })
      .click();
    await specimens
      .getByRole("button", { name: "Actions", exact: true })
      .click();
    await expect(
      page.getByRole("menuitem", { name: "Discard", exact: true }),
    ).toBeDisabled();
    await page.keyboard.press("Escape");
  });

  await test.step("The lab lists it under Completed, not Active", async () => {
    const locationId = await locationIdByName(facilityId);
    const row = page.getByRole("row").filter({ hasText: patientId });
    await page.goto(
      `/facility/${facilityId}/locations/${locationId}/service_requests?patient=${patientId}`,
    );
    await expect(
      page
        .getByRole("table")
        .or(page.getByText("No service requests found"))
        .first(),
    ).toBeVisible();
    await expect(row).toHaveCount(0);
    await page.getByRole("tab", { name: "Completed", exact: true }).click();
    await expect(row).toContainText("Lipid Panel");
    await expect(row).toContainText("Completed");
  });
});

test("marks a service request with a pending report as completed from the actions menu", async ({
  page,
}) => {
  const facilityId = getFacilityId();
  const { patientId, encounterId } =
    await createQuestionnaireEncounter(facilityId);
  const { activityDefinition } = await createServiceRequest(
    page,
    facilityId,
    patientId,
    encounterId,
    false,
    { activityDefinition: "Urinalysis" },
  );
  const request = page.getByRole("region", {
    name: activityDefinition,
    exact: true,
  });
  const note = faker.lorem.sentence();

  await test.step("Open the new request", async () => {
    await clickTabOrMenuItem(page, /service requests/i);
    await page
      .locator('[data-slot="table-body"] [data-slot="table-row"]')
      .filter({ hasText: activityDefinition })
      .first()
      .getByRole("button", { name: "See Details" })
      .click();
    await expect(request.getByText("Active", { exact: true })).toBeVisible();
  });

  const dialog = page.getByRole("dialog", { name: "Add Completion Note" });
  const openCompleteDialog = async () => {
    await page.getByRole("button", { name: "More Actions" }).click();
    await page.getByRole("menuitem", { name: "Mark as Completed" }).click();
    await expect(dialog).toBeVisible();
  };

  await test.step("With no report, completing shows no warning", async () => {
    await openCompleteDialog();
    await expect(dialog.getByRole("note")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
  });

  await test.step("Leave a report pending final review", async () => {
    const serviceRequestId = new URL(page.url()).pathname.split("/").at(-1);
    // Seeded through the API: specimen and report entry have their own specs
    const response = await fetch(
      `${apiBaseUrl()}/api/v1/patient/${patientId}/diagnostic_report/`,
      {
        method: "POST",
        headers: adminApiHeaders(),
        body: JSON.stringify({
          status: "preliminary",
          category: {
            code: "LAB",
            display: "Laboratory",
            system: "http://terminology.hl7.org/CodeSystem/v2-0074",
          },
          service_request: serviceRequestId,
        }),
      },
    );
    expect(response.ok, await response.text()).toBe(true);
    await page.reload();
    await expect(request.getByText("Active", { exact: true })).toBeVisible();
  });

  await test.step("Complete it from the actions menu despite the warning", async () => {
    await openCompleteDialog();
    const warning = dialog.getByRole("note");
    await expect(warning).toContainText("1 report is pending final review");
    await expect(warning).toContainText(
      "Pending reports can't be approved or edited after the request is completed.",
    );
    await dialog
      .getByRole("textbox", { name: "Completion Note", exact: true })
      .fill(note);
    const completion = page.waitForRequest(
      (req) =>
        req.method() === "PATCH" &&
        /\/service_request\/[^/]+\/$/.test(new URL(req.url()).pathname),
    );
    await dialog.getByRole("button", { name: "Save & Complete" }).click();
    expect((await completion).postDataJSON()).toMatchObject({
      status: "completed",
      note,
    });
  });

  await test.step("The request shows as completed", async () => {
    await expectToast(page, "Service request marked as completed");
    await expect(request.getByText("Completed", { exact: true })).toBeVisible();
    // A completed request has no actions left in the menu
    await expect(
      page.getByRole("button", { name: "More Actions" }),
    ).toBeHidden();
  });
});
