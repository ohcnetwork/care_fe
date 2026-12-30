import {
  createLifecycleEncounter,
  editEncounterLink,
  encounterAction,
  encounterDates,
  encounterRegion,
  getEncounter,
  newStaffPage,
  openEncounter,
  openEncounterActions,
  sidePanelTab,
  statusBadge,
} from "tests/facility/patient/encounter/encounterLifecycle";
import { createPractitioner } from "tests/helper/appointments";
import { createTestEncounter } from "tests/helper/encounter";
import {
  assignLocationToEncounter,
  createLocationHierarchy,
} from "tests/helper/locations";
import { apiRequest } from "tests/helper/roleUser";
import { createTestAppointment } from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";
import { expect, type Page, test } from "tests/test";

test.use({ storageState: "tests/.auth/user.json" });

// Complete an encounter (flows/clinical/encounter/complete-encounter): at once,
// without a confirmation, from Encounter Actions, the details bar or the
// appointment bar. A completed encounter is closed and read-only.

/** A completed encounter has no write controls on its page. */
async function expectCompletedAndReadOnly(page: Page) {
  await expect(statusBadge(page)).toHaveAccessibleName(
    "Status History: Completed",
  );
  await expect(encounterDates(page)).not.toContainText("Ongoing");
  await expect(editEncounterLink(page)).toHaveCount(0);
  await expect(sidePanelTab(page, "Details")).toBeVisible();
  await expect(sidePanelTab(page, "Actions")).toHaveCount(0);
  await expect(
    encounterRegion(page).getByRole("button", {
      name: "Complete",
      exact: true,
    }),
  ).toHaveCount(0);
}

test.describe("Complete an encounter", () => {
  test("Encounter Actions completes the encounter at once", async ({
    page,
  }) => {
    const encounter = await createLifecycleEncounter();
    await openEncounter(page, encounter);

    await test.step("Complete Encounter closes the encounter", async () => {
      const actions = await openEncounterActions(page);
      await encounterAction(actions, "Complete Encounter").click();
      await expectToast(page, "Encounter Completed");
      await expect(page.getByRole("alertdialog")).toHaveCount(0);
      await expectCompletedAndReadOnly(page);
    });

    await test.step("Encounter Actions now offers only Restart Encounter to change it", async () => {
      const actions = await openEncounterActions(page);
      await expect(encounterAction(actions, "Restart Encounter")).toBeVisible();
      for (const name of [
        "Update Encounter Details",
        "Complete Encounter",
        "Assign Location",
        "Manage Care Team",
      ]) {
        await expect(encounterAction(actions, name)).toHaveCount(0);
      }
      await page.keyboard.press("Escape");
    });

    await test.step("The encounter stays completed after a reload", async () => {
      const saved = await getEncounter(encounter.encounterId);
      expect(saved.status).toBe("completed");
      expect(saved.period.end).toBeTruthy();
      await page.reload();
      await expectCompletedAndReadOnly(page);
    });
  });

  test("completing frees the bed, and the details bar keeps the last bed", async ({
    page,
    request,
  }) => {
    const encounter = await createLifecycleEncounter();
    const { wardBed } = await createLocationHierarchy(
      request,
      encounter.facilityId,
    );
    await assignLocationToEncounter(
      request,
      encounter.facilityId,
      wardBed.id,
      encounter.encounterId,
    );
    const bedPath = `/api/v1/facility/${encounter.facilityId}/location/${wardBed.id}/`;
    const occupant = async () =>
      (await apiRequest<{ current_encounter: { id: string } | null }>(bedPath))
        .current_encounter?.id ?? null;
    expect(await occupant()).toBe(encounter.encounterId);

    await test.step("Complete from the details bar", async () => {
      await openEncounter(page, encounter);
      await expect(
        encounterRegion(page).getByText(wardBed.name, { exact: true }),
      ).toBeVisible();
      await encounterRegion(page)
        .getByRole("button", { name: "Complete", exact: true })
        .click();
      await expectToast(page, "Encounter Completed");
      await expect(page.getByRole("alertdialog")).toHaveCount(0);
      await expectCompletedAndReadOnly(page);
    });

    await test.step("The bed is free; the details bar still names it", async () => {
      await expect.poll(occupant).toBeNull();
      await expect(
        encounterRegion(page).getByText(wardBed.name, { exact: true }),
      ).toBeVisible();
      const saved = await getEncounter(encounter.encounterId);
      expect(saved.current_location?.id).toBe(wardBed.id);
    });
  });

  test("Complete on the appointment bar also closes the appointment", async ({
    page,
    request,
  }) => {
    const { facilityId, patientId, appointment } = await createTestAppointment(
      request,
      {
        // A practitioner of its own: the shared admin's booking lock and
        // schedules are every other test's too.
        resourceId: (await createPractitioner()).id,
        patientNamePrefix: "Encounter Complete",
      },
    );
    const encounterId = await createTestEncounter(facilityId, patientId, {
      appointment: appointment.id,
    });
    const bar = page.locator('[data-cy="encounter-appointment-bar"]');
    const barActions = bar.getByRole("group", {
      name: "Encounter Actions",
      exact: true,
    });

    await openEncounter(page, {
      facilityId,
      patientId,
      encounterId,
      path: `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`,
    });

    await test.step("Complete closes the visit at once", async () => {
      await barActions
        .getByRole("button", { name: "Complete", exact: true })
        .click();
      await expectToast(page, "Encounter Completed");
      await expect(page.getByRole("alertdialog")).toHaveCount(0);
      await expectToast(page, "Appointment closed successfully");
      await expectCompletedAndReadOnly(page);
      await expect(
        barActions.getByRole("button", { name: "Complete", exact: true }),
      ).toHaveCount(0);
    });

    await test.step("The encounter is completed and the appointment fulfilled", async () => {
      expect((await getEncounter(encounterId)).status).toBe("completed");
      const saved = await apiRequest<{ status: string }>(
        `/api/v1/facility/${facilityId}/appointments/${appointment.id}/`,
      );
      expect(saved.status).toBe("fulfilled");
    });
  });

  test("staff is offered Complete Encounter, but the encounter stays open", async ({
    browser,
  }) => {
    const encounter = await createLifecycleEncounter();
    const { context, page } = await newStaffPage(browser);
    try {
      await test.step("Completing from Encounter Actions is refused", async () => {
        await openEncounter(page, encounter);
        const actions = await openEncounterActions(page);
        const update = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === "/api/v1/batch_requests/",
        );
        await encounterAction(actions, "Complete Encounter").click();
        expect((await update).status()).toBe(400);
        await expectToast(
          page,
          "You do not have permission to update encounter",
        );
        await expect(
          page.getByText("Encounter Completed", { exact: true }),
        ).toHaveCount(0);
      });

      await test.step("The encounter stays in progress", async () => {
        expect((await getEncounter(encounter.encounterId)).status).toBe(
          "in_progress",
        );
        await page.reload();
        await expect(statusBadge(page)).toHaveAccessibleName(
          "Status History: In Progress",
        );
      });
    } finally {
      await context.close();
    }
  });
});
