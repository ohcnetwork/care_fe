import { expect, test } from "@playwright/test";
import { addHours } from "date-fns";
import { encounterStatusCombobox } from "tests/facility/patient/encounter/encounterFormHelpers";
import {
  createLifecycleEncounter,
  encounterRegion,
  getEncounter,
  newStaffPage,
  openEncounter,
  openEncounterForm,
  saveChangesButton,
  statusBadge,
} from "tests/facility/patient/encounter/encounterLifecycle";
import { submitAndExpectSuccess } from "tests/helper/questionnaire";
import { apiRequest } from "tests/helper/roleUser";
import { createTestAppointment } from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";

import type { EncounterRead } from "@/types/emr/encounter/encounter";

test.use({ storageState: "tests/.auth/user.json" });

// Start a planned encounter (flows/clinical/encounter/start-a-planned-encounter):
// from the encounter form, from the encounter details bar, or from the
// appointment bar. The status becomes In Progress; the start time stays.

const expectSameInstant = (actual: string | undefined, expected: Date) =>
  expect(Date.parse(actual ?? "")).toBe(expected.getTime());

test.describe("Start a planned encounter", () => {
  test("starting from the encounter form keeps the start time", async ({
    page,
  }) => {
    const start = addHours(new Date(), -2);
    start.setSeconds(0, 0);
    const encounter = await createLifecycleEncounter({
      status: "planned",
      start,
    });

    await test.step("The planned encounter offers Start Encounter", async () => {
      await openEncounter(page, encounter);
      await expect(statusBadge(page)).toHaveAccessibleName(
        "Status History: Planned",
      );
      await expect(
        encounterRegion(page).getByRole("button", {
          name: "Start Encounter",
          exact: true,
        }),
      ).toBeVisible();
    });

    await test.step("Set In Progress in the encounter form and save", async () => {
      await openEncounterForm(page);
      await expect(encounterStatusCombobox(page)).toHaveText("Planned");
      await encounterStatusCombobox(page).click();
      await page
        .getByRole("option", { name: "In Progress", exact: true })
        .click();
      await submitAndExpectSuccess(page);
    });

    await test.step("The details bar shows In Progress and offers Complete", async () => {
      await expect(page).toHaveURL((url) => url.pathname.endsWith("/updates"));
      await expect(statusBadge(page)).toHaveAccessibleName(
        "Status History: In Progress",
      );
      await expect(
        encounterRegion(page).getByRole("button", {
          name: "Complete",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        encounterRegion(page).getByRole("button", { name: "Start Encounter" }),
      ).toHaveCount(0);
    });

    await test.step("The start time is unchanged, also after a reload", async () => {
      const saved = await getEncounter(encounter.encounterId);
      expect(saved.status).toBe("in_progress");
      expectSameInstant(saved.period.start, start);
      expect(saved.period.end ?? null).toBeNull();

      await page.reload();
      await expect(statusBadge(page)).toHaveAccessibleName(
        "Status History: In Progress",
      );
    });
  });

  for (const { status, label, encounterClass, next } of [
    {
      status: "planned",
      label: "Planned",
      encounterClass: "imp",
      next: "Mark for discharge",
    },
    {
      status: "on_hold",
      label: "On Hold",
      encounterClass: "amb",
      next: "Complete",
    },
  ] as const) {
    test(`Start Encounter on the details bar starts the ${label} ${encounterClass === "imp" ? "inpatient" : "ambulatory"} encounter at once`, async ({
      page,
    }) => {
      const start = addHours(new Date(), -1);
      start.setSeconds(0, 0);
      const encounter = await createLifecycleEncounter({
        status,
        encounterClass,
        start,
      });
      await openEncounter(page, encounter);
      await expect(statusBadge(page)).toHaveAccessibleName(
        `Status History: ${label}`,
      );

      await test.step("Start without a confirmation", async () => {
        const update = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname ===
              `/api/v1/encounter/${encounter.encounterId}/` &&
            response.request().method() === "PUT",
        );
        await encounterRegion(page)
          .getByRole("button", { name: "Start Encounter", exact: true })
          .click();
        expect((await update).ok()).toBe(true);
        await expect(page.getByRole("alertdialog")).toHaveCount(0);
      });

      await test.step(`The bar shows In Progress and ${next}`, async () => {
        await expect(statusBadge(page)).toHaveAccessibleName(
          "Status History: In Progress",
        );
        await expect(
          encounterRegion(page).getByRole("button", {
            name: next,
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          encounterRegion(page).getByRole("button", {
            name: "Start Encounter",
          }),
        ).toHaveCount(0);
        const saved = await getEncounter(encounter.encounterId);
        expect(saved.status).toBe("in_progress");
        expectSameInstant(saved.period.start, start);
      });
    });
  }

  test("Start Encounter on the appointment bar starts the encounter of the appointment", async ({
    page,
    request,
  }) => {
    const { facilityId, patientId, appointment } = await createTestAppointment(
      request,
      {
        patientNamePrefix: "Encounter Start",
      },
    );
    const start = addHours(new Date(), -1);
    start.setSeconds(0, 0);
    const { id: encounterId } = await apiRequest<EncounterRead>(
      "/api/v1/encounter/",
      {
        body: {
          patient: patientId,
          facility: facilityId,
          status: "planned",
          encounter_class: "amb",
          period: { start: start.toISOString() },
          priority: "routine",
          organizations: [],
          appointment: appointment.id,
        },
      },
    );
    const bar = page.locator('[data-cy="encounter-appointment-bar"]');
    const barActions = bar.getByRole("group", {
      name: "Encounter Actions",
      exact: true,
    });

    await test.step("The appointment bar asks to start the encounter", async () => {
      await openEncounter(page, {
        facilityId,
        patientId,
        encounterId,
        path: `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`,
      });
      await expect(
        bar.getByRole("group", { name: "Appointment", exact: true }),
      ).toBeVisible();
      await expect(statusBadge(page)).toHaveAccessibleName(
        "Status History: Planned",
      );
      // With an appointment, the details bar leaves the start to the
      // appointment bar.
      await expect(
        encounterRegion(page).getByRole("button", { name: "Start Encounter" }),
      ).toHaveCount(0);
    });

    await test.step("Start Encounter starts it at once", async () => {
      await barActions
        .getByRole("button", { name: "Start Encounter", exact: true })
        .click();
      await expect(page.getByRole("alertdialog")).toHaveCount(0);
      await expect(statusBadge(page)).toHaveAccessibleName(
        "Status History: In Progress",
      );
      await expect(
        barActions.getByRole("button", { name: "Complete", exact: true }),
      ).toBeVisible();
      await expect(
        barActions.getByRole("button", { name: "Start Encounter" }),
      ).toHaveCount(0);
    });

    await test.step("The encounter is in progress with the same start", async () => {
      const saved = await getEncounter(encounterId);
      expect(saved.status).toBe("in_progress");
      expectSameInstant(saved.period.start, start);
      // Starting the encounter leaves the appointment as it was.
      expect(saved.appointment?.status).toBe("booked");
    });
  });

  test("staff sees Edit but cannot start the encounter", async ({
    browser,
  }) => {
    const encounter = await createLifecycleEncounter({ status: "planned" });
    const { context, page } = await newStaffPage(browser);
    try {
      await openEncounter(page, encounter);
      await expect(statusBadge(page)).toHaveAccessibleName(
        "Status History: Planned",
      );
      // The details bar's Start Encounter needs "Can Read encounter", which
      // Staff lacks; Edit shows without a permission check.
      await expect(
        encounterRegion(page).getByRole("button", { name: "Start Encounter" }),
      ).toHaveCount(0);

      await test.step("The form opens, but the save is refused", async () => {
        await openEncounterForm(page);
        await encounterStatusCombobox(page).click();
        await page
          .getByRole("option", { name: "In Progress", exact: true })
          .click();
        await saveChangesButton(page).click();
        await expectToast(page, "Failed to submit questionnaire");
        // The message of the refusal is checked in encounterUpdateDetails.
        await expect(
          page
            .getByRole("alert")
            .filter({ hasText: "Failed to submit questionnaire" }),
        ).toBeVisible();
        await expect(page).toHaveURL(/\/questionnaire\/encounter/);
      });

      await test.step("The encounter is still planned", async () => {
        expect((await getEncounter(encounter.encounterId)).status).toBe(
          "planned",
        );
        await openEncounter(page, encounter);
        await expect(statusBadge(page)).toHaveAccessibleName(
          "Status History: Planned",
        );
      });
    } finally {
      await context.close();
    }
  });
});
