import { expect, Page, test } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import { createTestPatient } from "tests/helper/patient";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import { BatchRequestBody } from "../../../../src/types/base/batch/batch";
import { ObservationDirectCreate } from "../../../../src/types/emr/observation/observation";

test.use({ storageState: "tests/.auth/user.json" });

function vitalsPanel(page: Page) {
  return page.getByRole("region", { name: "Vitals", exact: true });
}

test.describe("Direct vitals entry", () => {
  let facilityId: string;
  let patientId: string;

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    // A throwaway patient keeps these readings out of shared fixture data.
    patientId = await createTestPatient("Vitals Entry");
    // A saved default workspace may leave out the vitals panel, so open the
    // standard encounter pages. All vitals requests use the real backend.
    await page.route(
      (url) =>
        url.pathname === "/api/v1/workspace/get_user_default_attributes/",
      (route) => route.fulfill({ json: { count: 0, results: [] } }),
    );
  });

  test("records vitals without a form and marks one as entered in error", async ({
    page,
  }) => {
    const encounterId = await createTestEncounter(facilityId, patientId);
    const vitals = vitalsPanel(page);
    const sheet = page.getByRole("dialog", { name: "Add vitals" });
    const note = "Recorded at the bedside";

    await test.step("Open the empty panel of a new encounter", async () => {
      await page.goto(
        `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/updates`,
      );
      await expect(vitals.getByText("No vital signs recorded.")).toBeVisible();
      await vitals.getByRole("button", { name: "Add vitals" }).click();
      await expect(sheet).toBeVisible();
    });

    await test.step("Require at least 1 reading", async () => {
      await sheet.getByRole("button", { name: "Save vitals" }).click();
      await expect(sheet.getByText("Enter at least 1 reading.")).toBeVisible();
    });

    await test.step("Flag a reading outside the normal range as it is typed", async () => {
      const pulse = sheet.getByRole("textbox", { name: "Pulse", exact: true });
      await pulse.fill("150");
      await expect(sheet.getByText("Critically high")).toBeVisible();
      await pulse.fill("82");
      await expect(sheet.getByText("Critically high")).toHaveCount(0);
    });

    await test.step("Save blood pressure, a pulse and a temperature in °F", async () => {
      await sheet.getByRole("textbox", { name: "Systolic" }).fill("128");
      await sheet.getByRole("textbox", { name: "Diastolic" }).fill("84");
      await sheet
        .getByRole("textbox", { name: "Temperature", exact: true })
        .fill("99.1");
      await sheet.getByRole("button", { name: "°F", exact: true }).click();
      await sheet.getByRole("textbox", { name: /^Note/ }).fill(note);

      const batch = page.waitForRequest(
        (request) =>
          request.url().endsWith("/api/v1/batch_requests/") &&
          request.method() === "POST",
      );
      await sheet.getByRole("button", { name: "Save vitals" }).click();
      const body = (
        await batch
      ).postDataJSON() as BatchRequestBody<ObservationDirectCreate>;

      expect(body.requests).toHaveLength(4);
      for (const request of body.requests) {
        expect(request.url).toBe(`/api/v1/patient/${patientId}/observation/`);
        expect(request.body.encounter).toBe(encounterId);
        expect(request.body.note).toBe(note);
      }
      expect(
        body.requests.map(({ body: { main_code, value } }) => [
          main_code.code,
          value.value,
          value.unit?.system,
          value.unit?.code,
        ]),
      ).toEqual([
        ["8480-6", "128", "http://unitsofmeasure.org", "mm[Hg]"],
        ["8462-4", "84", "http://unitsofmeasure.org", "mm[Hg]"],
        ["8867-4", "82", "http://unitsofmeasure.org", "/min"],
        ["8310-5", "99.1", "http://unitsofmeasure.org", "[degF]"],
      ]);

      await expectToast(page, "Vitals saved");
      await expect(sheet).toBeHidden();
      await expect(
        vitals.getByRole("cell", { name: "82 /min", exact: true }),
      ).toBeVisible();
      await expect(
        vitals.getByRole("cell", { name: "99.1 [degF]", exact: true }),
      ).toBeVisible();
    });

    await test.step("Show the details of the pulse and mark it as entered in error", async () => {
      await vitals
        .getByRole("button", { name: "Details of Pulse, 82 /min" })
        .click();
      const details = page.getByRole("dialog", { name: "Pulse" });
      await expect(details).toContainText(note);
      await expect(details).toContainText("Entered directly");
      await details
        .getByRole("button", { name: "Mark as entered in error" })
        .click();

      const confirm = page.getByRole("alertdialog");
      await expect(confirm).toContainText("Pulse");
      await expect(confirm).toContainText("82");
      await confirm
        .getByRole("button", { name: "Mark as entered in error" })
        .click();

      await expectToast(page, "Reading marked as entered in error");
      await expect(
        vitals.getByRole("cell", { name: "82 /min", exact: true }),
      ).toHaveCount(0);
      await expect(
        vitals.getByRole("cell", { name: "99.1 [degF]", exact: true }),
      ).toBeVisible();
    });
  });

  test("offers no direct entry in a completed encounter", async ({ page }) => {
    const start = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const encounterId = await createTestEncounter(facilityId, patientId, {
      status: "completed",
      period: { start, end: new Date().toISOString() },
    });

    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/updates`,
    );
    // The responses panel renders after the vitals panel would.
    await expect(
      page.getByRole("region", {
        name: "Questionnaire Responses",
        exact: true,
      }),
    ).toBeVisible();
    await expect(vitalsPanel(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add vitals" })).toHaveCount(
      0,
    );
  });
});
