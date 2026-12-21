import { expect, type Page, test } from "@playwright/test";
import { prescribeViaApi } from "tests/helper/medication";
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
  timeInputs,
  timeValue,
} from "./administrationHelpers";

// The nurse records the doses; the admin (API helpers) places the order.
test.use({ storageState: "tests/.auth/nurse.json" });

test.describe("Amount administered", () => {
  let patientId: string;
  let encounterId: string;
  let encounterUrl: string;
  // The browser's clock: 14:30, so the current slot is 12 PM – 6 PM.
  let now: Date;

  test.beforeEach(async () => {
    now = chartNow();
    const facilityId = getFacilityId();
    ({ patientId, encounterId } = await createQuestionnaireEncounter(
      facilityId,
      { start: atTime(now, 8, 0, -1) },
    ));
    encounterUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;
    // 2 tablets four times a day
    await prescribeViaApi({
      patientId,
      encounterId,
      medication: MEDICINES.senna,
      authoredOn: atTime(now, 10, 0, -1).toISOString(),
      frequency: "QID",
      dose: { value: "2" },
      bounds: { bounds_duration: { value: "3", unit: "d" } },
    });
  });

  /** Opens Administer for the medicine, with the dose started at `at`. */
  async function openAdminister(page: Page, at: Date) {
    await chartRow(page, MEDICINES.senna.display)
      .getByRole("button", { name: "Administer", exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "Administer Medicine" });
    await expect(
      dialog.getByRole("heading", { name: MEDICINES.senna.display }),
    ).toBeVisible();
    await timeInputs(dialog).start.fill(timeValue(at));
    await expect(timeInputs(dialog).end).toHaveValue(timeValue(at));
    return dialog;
  }

  /** Opens a recorded dose from the chart and returns its amount box. */
  async function reopenDose(page: Page, at: Date) {
    await chartRow(page, MEDICINES.senna.display)
      .getByRole("button", { name: doseLabel(at), exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "Edit Administration" });
    return {
      dialog,
      amount: dialog.getByRole("spinbutton", { name: "Amount Administered" }),
    };
  }

  test("records a smaller amount, refuses 0, and records the prescribed dose when left blank", async ({
    page,
  }) => {
    const partialAt = atTime(now, 13, 15);
    const fullAt = atTime(now, 14, 0);

    await test.step("Open the chart as the nurse", async () => {
      await installChartClock(page, now);
      await openAdministrationChart(page, encounterUrl);
    });

    await test.step("0 is refused and Administer Medicine is disabled", async () => {
      const dialog = await openAdminister(page, partialAt);
      const amount = dialog.getByRole("spinbutton", {
        name: "Amount Administered",
      });
      const save = dialog.getByRole("button", {
        name: "Administer Medicine",
        exact: true,
      });
      // Blank shows the prescribed dose
      await expect(amount).toHaveValue("");
      await expect(amount).toHaveAttribute("placeholder", "2");
      await expect(dialog.getByText("tablets", { exact: true })).toBeVisible();
      await expect(save).toBeEnabled();

      await amount.fill("0");
      await expect(
        dialog.getByText("Amount must be greater than 0"),
      ).toBeVisible();
      await expect(amount).toHaveAttribute("aria-invalid", "true");
      await expect(save).toBeDisabled();
    });

    await test.step("1 tablet is saved", async () => {
      const dialog = page.getByRole("dialog", { name: "Administer Medicine" });
      const amount = dialog.getByRole("spinbutton", {
        name: "Amount Administered",
      });
      await amount.fill("1");
      await expect(
        dialog.getByText("Amount must be greater than 0"),
      ).toBeHidden();
      await saveDialog(page, dialog, "Administer Medicine");
    });

    await test.step("Reopening the dose shows 1 tablets", async () => {
      const { dialog, amount } = await reopenDose(page, partialAt);
      await expect(amount).toHaveValue("1");
      await expect(amount).toBeDisabled();
      await expect(dialog.getByText("tablets", { exact: true })).toBeVisible();
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toBeHidden();
    });

    await test.step("Left blank, the prescribed 2 tablets are recorded", async () => {
      const dialog = await openAdminister(page, fullAt);
      // The first dose's toast may still be on screen.
      const saved = page.waitForResponse(
        (response) =>
          response.url().includes("/medication/administration/upsert/") &&
          response.request().method() === "POST",
      );
      await dialog
        .getByRole("button", { name: "Administer Medicine", exact: true })
        .click();
      expect((await saved).ok()).toBe(true);
      await expect(
        page
          .locator("li[data-sonner-toast]")
          .filter({ hasText: "Medicine Administration saved" })
          .last(),
      ).toBeVisible();
      await expect(dialog).toBeHidden();

      const { dialog: edit, amount } = await reopenDose(page, fullAt);
      await expect(amount).toHaveValue("2");
      await edit.getByRole("button", { name: "Cancel" }).click();
      await expect(edit).toBeHidden();
    });

    await test.step("The saved doses are 1 and 2 tablets", async () => {
      const saved = await listAdministrationsViaApi(patientId, encounterId);
      const doseAt = (at: Date) =>
        saved.find(
          (dose) =>
            new Date(dose.occurrence_period_start).getTime() === at.getTime(),
        )?.dosage?.dose?.value;
      expect(saved).toHaveLength(2);
      expect(Number(doseAt(partialAt))).toBe(1);
      expect(Number(doseAt(fullAt))).toBe(2);
    });
  });
});
