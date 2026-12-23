import { expect, test } from "@playwright/test";

import {
  FACILITY_TIME_ZONE,
  IN_WINDOW_SESSION,
  actionsButton,
  appointmentStatus,
  createAppointmentEncounter,
  createPractitioner,
  readAppointment,
  readToken,
} from "tests/helper/appointments";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import {
  createTestAppointment,
  ensureTokenCategory,
  generateToken,
  setAppointmentStatus,
} from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";

/**
 * Closing an appointment from the appointment bar of its encounter.
 * Docs: flows/scheduling/appointment/mark-appointment-fulfilled.mdx
 * ("Close Appointment"). The bar's Start Encounter and Complete buttons are
 * covered by the encounter specs.
 */

test.use({
  storageState: "tests/.auth/user.json",
  timezoneId: FACILITY_TIME_ZONE,
});

test("Close Appointment closes the appointment and its token but not the encounter", async ({
  page,
  request,
}) => {
  const practitioner = await createPractitioner();
  const { facilityId, patientId, appointment, path } =
    await createTestAppointment(request, {
      resourceId: practitioner.id,
      day: IN_WINDOW_SESSION.day(),
      start: IN_WINDOW_SESSION.start,
      end: IN_WINDOW_SESSION.end,
      patientNamePrefix: "Close appointment",
    });
  const token = await generateToken(
    request,
    appointment.id,
    (await ensureTokenCategory(request, "practitioner")).id,
  );
  // As Start Consultation leaves it: an encounter in progress and the
  // appointment in consultation.
  const encounterId = await createAppointmentEncounter(request, {
    facilityId,
    patientId,
    appointmentId: appointment.id,
  });
  await setAppointmentStatus(request, appointment.id, "in_consultation", {
    facilityId,
  });

  await page.goto(
    `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/updates`,
  );
  const encounterActions = page.getByRole("group", {
    name: "Encounter Actions",
  });
  await encounterActions
    .getByRole("button", { name: "More Actions", exact: true })
    .click();
  await page.getByRole("menuitem", { name: /^Close Appointment/ }).click();

  await expectToast(page, "Appointment closed successfully");

  await test.step("The encounter stays in progress", async () => {
    await expect(
      page.getByRole("button", { name: "Status History: In Progress" }),
    ).toBeVisible();
    await expect(
      encounterActions.getByRole("button", { name: "Complete", exact: true }),
    ).toBeVisible();
    // The appointment is fulfilled, so the bar no longer offers to close it.
    await encounterActions
      .getByRole("button", { name: "More Actions", exact: true })
      .click();
    await expect(page.getByRole("menu")).toBeVisible();
    await expect(
      page.getByRole("menuitem", { name: /^Close Appointment/ }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    const encounter = await request.get(
      `${apiBaseUrl()}/api/v1/encounter/${encounterId}/`,
      { headers: adminApiHeaders() },
    );
    expect((await encounter.json()).status).toBe("in_progress");
  });

  await test.step("The appointment and its token are fulfilled", async () => {
    expect(
      (await readAppointment(request, facilityId, appointment.id)).status,
    ).toBe("fulfilled");
    expect((await readToken(request, token, facilityId)).status).toBe(
      "FULFILLED",
    );
    await page.goto(path);
    await expect(appointmentStatus(page)).toHaveText("Fulfilled");
    await expect(
      page.getByRole("status", { name: "Token status", exact: true }),
    ).toHaveText("Fulfilled");
    await expect(actionsButton(page)).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "View Encounter" }),
    ).toBeVisible();
  });
});
