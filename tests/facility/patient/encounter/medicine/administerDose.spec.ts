import { expect, type Page, test } from "@playwright/test";
import { setEncounterStatus } from "tests/helper/encounter";
import {
  administerViaApi,
  prescribeViaApi,
  TABLET,
} from "tests/helper/medication";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";

import {
  atTime,
  chartNow,
  chartRow,
  DOSE_TIME,
  doseLabel,
  expectInSlotColumn,
  installChartClock,
  listAdministrationsViaApi,
  MEDICINES,
  openAdministrationChart,
  saveDialog,
  selectDoseStatus,
  SLOT_LABELS,
  timeInputs,
} from "./administrationHelpers";

test.use({ storageState: "tests/.auth/user.json" });

const THREE_DAYS = { bounds_duration: { value: "3", unit: "d" } };

/** A twice-a-day instruction for 3 days, with the given dose in tablets. */
function twiceADay(tablets: string) {
  return {
    as_needed_boolean: false,
    timing: {
      code: {
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
        code: "BID",
        display: "Two times a day",
      },
      repeat: { frequency: 2, period: "1", period_unit: "d", ...THREE_DAYS },
    },
    dose_and_rate: {
      type: "ordered",
      dose_quantity: { value: tablets, unit: TABLET },
    },
  };
}

test.describe("Administer a dose", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  let encounterUrl: string;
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
  });

  async function openChart(page: Page) {
    await installChartClock(page, now);
    await openAdministrationChart(page, encounterUrl);
  }

  test("rejects future and reversed times, and saves a back-dated dose in its own slot", async ({
    page,
  }) => {
    // The order starts at 10:00 today, so a dose at 09:15 is before it.
    const order = await prescribeViaApi({
      patientId,
      encounterId,
      medication: MEDICINES.senna,
      authoredOn: atTime(now, 10, 0).toISOString(),
      frequency: "QID",
      bounds: THREE_DAYS,
    });
    const dialog = page.getByRole("dialog", { name: "Administer Medicine" });
    const { start, end } = timeInputs(dialog);
    const save = dialog.getByRole("button", { name: "Administer Medicine" });
    const startFuture = dialog.getByText("Start time cannot be in the future");
    const endFuture = dialog.getByText("End time cannot be in the future");
    const endBeforeStart = dialog.getByText(
      "End time cannot be before start time",
    );
    const outOfSchedule = dialog.getByText(
      "This administration is outside the prescribed schedule.",
    );

    await test.step("The dialog starts with a completed dose given now", async () => {
      await openChart(page);
      await chartRow(page, MEDICINES.senna.display)
        .getByRole("button", { name: "Administer", exact: true })
        .click();
      await expect(
        dialog.getByRole("heading", { name: MEDICINES.senna.display }),
      ).toBeVisible();
      await expect(dialog.getByRole("combobox")).toHaveText("Completed");
      await expect(start).toHaveValue(/^14:3\d$/);
      await expect(end).toHaveValue(await start.inputValue());
      await expect(outOfSchedule).toBeHidden();
      // A single order has no other entries to switch to.
      await expect(dialog.getByText("Prescriptions in Group")).toHaveCount(0);
      await expect(save).toBeEnabled();
    });

    await test.step("A start time in the future is refused", async () => {
      await start.fill("15:30");
      await expect(startFuture).toBeVisible();
      // Changing the start moves the end with it.
      await expect(end).toHaveValue("15:30");
      await expect(endFuture).toBeVisible();
      await expect(save).toBeDisabled();
    });

    await test.step("A start time before the order is allowed, with a warning", async () => {
      await start.fill("09:15");
      await expect(end).toHaveValue("09:15");
      await expect(startFuture).toBeHidden();
      await expect(endFuture).toBeHidden();
      await expect(outOfSchedule).toBeVisible();
      await expect(save).toBeEnabled();
    });

    await test.step("An end time before the start or in the future is refused", async () => {
      await end.fill("09:00");
      await expect(endBeforeStart).toBeVisible();
      await expect(save).toBeDisabled();

      await end.fill("15:00");
      await expect(endBeforeStart).toBeHidden();
      await expect(endFuture).toBeVisible();
      await expect(save).toBeDisabled();

      await end.fill("09:40");
      await expect(endFuture).toBeHidden();
      await expect(save).toBeEnabled();
    });

    await test.step("In Progress and Not Done clear the end time; Completed sets it again", async () => {
      await selectDoseStatus(page, dialog, "In Progress");
      await expect(end).toHaveValue("");
      await expect(end).toBeDisabled();

      await selectDoseStatus(page, dialog, "Not Done");
      await expect(end).toHaveValue("");
      await expect(end).toBeEnabled();

      await selectDoseStatus(page, dialog, "Completed");
      await expect(end).toHaveValue("09:15");
      await expect(save).toBeEnabled();
    });

    await test.step("The back-dated dose is saved in the morning slot", async () => {
      await dialog
        .getByRole("textbox", { name: "Add notes (optional)" })
        .fill("Given before the round");
      await saveDialog(page, dialog, "Administer Medicine");

      const dose = chartRow(page, MEDICINES.senna.display).getByRole("button", {
        name: doseLabel(atTime(now, 9, 15)),
        exact: true,
      });
      await expect(dose).toBeVisible();
      await expectInSlotColumn(page, dose, SLOT_LABELS.morning);
      await expect(
        chartRow(page, MEDICINES.senna.display).getByText(
          /^Last administered: about 5 hours ago$/,
        ),
      ).toBeVisible();

      const [saved] = await listAdministrationsViaApi(patientId, encounterId);
      expect(saved).toMatchObject({
        request: order.id,
        status: "completed",
        note: "Given before the round",
      });
      expect(new Date(saved.occurrence_period_start).getTime()).toBe(
        atTime(now, 9, 15).getTime(),
      );
    });
  });

  test("a dose's colour follows its status", async ({ page }) => {
    const order = await prescribeViaApi({
      patientId,
      encounterId,
      medication: MEDICINES.senna,
      authoredOn: atTime(now, 10, 0, -1).toISOString(),
      frequency: "QID",
      bounds: THREE_DAYS,
    });
    const doses = [
      { status: "completed", at: atTime(now, 12, 10), colour: /bg-emerald-50/ },
      {
        status: "in_progress",
        at: atTime(now, 12, 20),
        colour: /bg-yellow-50/,
      },
      { status: "not_done", at: atTime(now, 12, 30), colour: /bg-red-50/ },
    ] as const;
    for (const dose of doses) {
      await administerViaApi({
        patientId,
        encounterId,
        requestId: order.id,
        status: dose.status,
        start: dose.at.toISOString(),
      });
    }

    await test.step("Open the administration chart", async () => {
      await openChart(page);
    });

    await test.step("Each dose has its status colour in the afternoon slot", async () => {
      const row = chartRow(page, MEDICINES.senna.display);
      await expect(row.getByRole("button", { name: DOSE_TIME })).toHaveCount(3);
      // Green for given, yellow for in progress, red for anything else.
      for (const dose of doses) {
        const button = row.getByRole("button", {
          name: doseLabel(dose.at),
          exact: true,
        });
        await expect(button).toHaveClass(dose.colour);
        await expectInSlotColumn(page, button, SLOT_LABELS.afternoon);
      }
    });
  });

  test("a medicine prescribed twice administers the chosen entry and dose level", async ({
    page,
  }) => {
    // Two orders of one medicine: an older one, and today's with two dose levels.
    const older = await prescribeViaApi({
      patientId,
      encounterId,
      medication: MEDICINES.senna,
      authoredOn: atTime(now, 10, 0, -1).toISOString(),
      bounds: THREE_DAYS,
      note: "Older course",
    });
    const newer = await prescribeViaApi({
      patientId,
      encounterId,
      medication: MEDICINES.senna,
      authoredOn: atTime(now, 8, 0).toISOString(),
      note: "Stepped course",
      dosageInstruction: [twiceADay("1"), twiceADay("2")],
    });
    const dialog = page.getByRole("dialog", { name: "Administer Medicine" });
    const doseLevels = dialog.getByRole("radio");
    const entry = (note: string) =>
      dialog.getByRole("button").filter({ hasText: note });

    await test.step("The medicine's Administer opens its latest order", async () => {
      await openChart(page);
      const row = chartRow(page, MEDICINES.senna.display);
      await expect(row.getByText("2", { exact: true })).toBeVisible();
      await row
        .getByRole("button", { name: "Administer", exact: true })
        .click();

      await expect(dialog.getByText("Prescriptions in Group")).toBeVisible();
      await expect(entry("Stepped course")).toBeDisabled();
      await expect(entry("Older course")).toBeEnabled();
      await expect(dialog.getByText("Select Dosage Instruction")).toBeVisible();
      await expect(doseLevels).toHaveCount(2);
      await expect(doseLevels.nth(0)).toBeChecked();
    });

    await test.step("Switching entries shows the other order's single dose", async () => {
      await entry("Older course").click();
      await expect(entry("Older course")).toBeDisabled();
      await expect(dialog.getByText("Select Dosage Instruction")).toHaveCount(
        0,
      );
      await expect(doseLevels).toHaveCount(0);

      await entry("Stepped course").click();
      await expect(entry("Stepped course")).toBeDisabled();
      await expect(doseLevels).toHaveCount(2);
    });

    await test.step("The chosen dose level of the chosen order is saved", async () => {
      const twoTablets = dialog.getByRole("radio", {
        name: /^Dosage 2 tablets/,
      });
      await twoTablets.click();
      await expect(twoTablets).toBeChecked();
      await expect(
        dialog.getByRole("spinbutton", { name: "Amount Administered" }),
      ).toHaveAttribute("placeholder", "2");
      await saveDialog(page, dialog, "Administer Medicine");

      const [saved] = await listAdministrationsViaApi(patientId, encounterId);
      expect(saved.request).toBe(newer.id);
      expect(saved.request).not.toBe(older.id);
      expect(Number(saved.dosage?.dose?.value)).toBe(2);
    });
  });

  test.describe("read-only charts", () => {
    const doseAt = () => atTime(now, 13, 10);

    test.beforeEach(async () => {
      const order = await prescribeViaApi({
        patientId,
        encounterId,
        medication: MEDICINES.senna,
        authoredOn: atTime(now, 10, 0, -1).toISOString(),
        bounds: THREE_DAYS,
      });
      await administerViaApi({
        patientId,
        encounterId,
        requestId: order.id,
        start: doseAt().toISOString(),
      });
    });

    /** The chart shows the medicine and its dose, but nothing to change them. */
    async function expectReadOnlyChart(chart: Page) {
      const row = chartRow(chart, MEDICINES.senna.display);
      await expect(row.getByText("Active", { exact: true })).toBeVisible();
      await expect(
        row.getByRole("button", { name: doseLabel(doseAt()), exact: true }),
      ).toBeVisible();
      await expect(
        chart.getByRole("link", { name: "View Drug Chart" }),
      ).toBeVisible();
      await expect(
        chart.getByRole("button", { name: "Administer", exact: true }),
      ).toHaveCount(0);
      await expect(
        chart.getByRole("button", { name: "Administer Medicine" }),
      ).toHaveCount(0);
      await expect(
        chart.getByRole("button", { name: "More Actions" }),
      ).toHaveCount(0);
    }

    test("a completed encounter's chart has no Administer or status menu", async ({
      page,
    }) => {
      await setEncounterStatus(encounterId, "completed");

      await test.step("Open the completed encounter's chart", async () => {
        await openChart(page);
      });

      await test.step("The chart has no Administer or status menu", async () => {
        await expectReadOnlyChart(page);
      });
    });
  });
});
