import { expect, type Page, test } from "@playwright/test";
import { administerViaApi, prescribeViaApi } from "tests/helper/medication";
import { readPrintedText, stubWindowPrint } from "tests/helper/printPdf";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";

import {
  atTime,
  chartNow,
  chartRow,
  doseLabel,
  installChartClock,
  listAdministrationsViaApi,
  MEDICINES,
  openAdministrationChart,
  saveDialog,
  selectDoseStatus,
  timeInputs,
  timeValue,
} from "./administrationHelpers";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Edit an administration record", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  let encounterUrl: string;
  let orderId: string;
  // The browser's clock: 14:30, so the current slot is 12 PM – 6 PM.
  let now: Date;

  test.beforeEach(async () => {
    now = chartNow();
    facilityId = getFacilityId();
    ({ patientId, encounterId } = await createQuestionnaireEncounter(
      facilityId,
      { start: atTime(now, 8, 0, -1) },
    ));
    encounterUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;
    ({ id: orderId } = await prescribeViaApi({
      patientId,
      encounterId,
      medication: MEDICINES.senna,
      authoredOn: atTime(now, 10, 0, -1).toISOString(),
      frequency: "QID",
      bounds: { bounds_duration: { value: "3", unit: "d" } },
    }));
  });

  async function openChart(page: Page) {
    await installChartClock(page, now);
    await openAdministrationChart(page, encounterUrl);
  }

  test("changes a recorded dose's status and note; its times and amount stay fixed", async ({
    page,
  }) => {
    const givenAt = atTime(now, 14, 0);
    await administerViaApi({
      patientId,
      encounterId,
      requestId: orderId,
      start: givenAt.toISOString(),
      note: "Given with water",
    });
    const row = chartRow(page, MEDICINES.senna.display);
    const dose = row.getByRole("button", {
      name: doseLabel(givenAt),
      exact: true,
    });
    const dialog = page.getByRole("dialog", { name: "Edit Administration" });
    const { start, end } = timeInputs(dialog);
    const notes = dialog.getByRole("textbox", { name: "Add notes (optional)" });

    await test.step("Selecting the dose opens it for editing", async () => {
      await openChart(page);
      await expect(dose).toHaveClass(/bg-emerald-50/);
      await expect(row.getByText(/^Last administered: /)).toBeVisible();
      await dose.click();

      await expect(dialog.getByRole("combobox")).toHaveText("Completed");
      await expect(notes).toHaveValue("Given with water");
      await expect(
        dialog.getByRole("spinbutton", { name: "Amount Administered" }),
      ).toBeDisabled();
      await expect(
        dialog.getByRole("spinbutton", { name: "Amount Administered" }),
      ).toHaveValue("1");
      await expect(start).toHaveValue(timeValue(givenAt));
      await expect(start).toBeDisabled();
      await expect(end).toHaveValue(timeValue(givenAt));
      await expect(end).toBeDisabled();
    });

    await test.step("Not Done with a note is saved with Update", async () => {
      await selectDoseStatus(page, dialog, "Not Done");
      await notes.fill("Patient refused the dose");
      await saveDialog(page, dialog, "Update");

      // A refused dose stays on the chart, in red, and is not the last given.
      await expect(dose).toHaveClass(/bg-red-50/);
      await expect(row.getByText(/^Last administered: /)).toHaveCount(0);
      const [saved] = await listAdministrationsViaApi(patientId, encounterId);
      expect(saved).toMatchObject({
        status: "not_done",
        note: "Patient refused the dose",
      });
      expect(new Date(saved.occurrence_period_start).getTime()).toBe(
        givenAt.getTime(),
      );
    });

    await test.step("After a reload the dose keeps its status, note and time", async () => {
      await page.reload();
      await page
        .getByRole("tab", { name: "Administration", exact: true })
        .click();
      await dose.click();
      await expect(dialog.getByRole("combobox")).toHaveText("Not Done");
      await expect(notes).toHaveValue("Patient refused the dose");
      await expect(start).toHaveValue(timeValue(givenAt));
    });
  });

  test("a dose marked Entered in Error stays on the chart but leaves the drug chart", async ({
    page,
  }) => {
    const kept = atTime(now, 13, 10);
    const voided = atTime(now, 14, 5);
    for (const at of [kept, voided]) {
      await administerViaApi({
        patientId,
        encounterId,
        requestId: orderId,
        start: at.toISOString(),
      });
    }
    const row = chartRow(page, MEDICINES.senna.display);
    const dialog = page.getByRole("dialog", { name: "Edit Administration" });

    await test.step("The later dose is marked Entered in Error", async () => {
      await stubWindowPrint(page);
      await openChart(page);
      await row
        .getByRole("button", { name: doseLabel(voided), exact: true })
        .click();
      await selectDoseStatus(page, dialog, "Entered in Error");
      await saveDialog(page, dialog, "Update");

      await expect(
        row.getByRole("button", { name: doseLabel(voided), exact: true }),
      ).toHaveClass(/bg-red-50/);
      await expect(
        row.getByRole("button", { name: doseLabel(kept), exact: true }),
      ).toHaveClass(/bg-emerald-50/);
    });

    await test.step("The drug chart counts only the dose still given", async () => {
      await page.getByRole("link", { name: "View Drug Chart" }).click();
      await expect(
        page.getByRole("heading", { name: /^Drug Chart - / }),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: /^Print/ })).toBeEnabled();
      const text = await readPrintedText(page);
      expect(text).toContain(MEDICINES.senna.display);
      expect(text).toContain(timeValue(kept));
      expect(text).not.toContain(timeValue(voided));
    });
  });
});
