import { expect, test } from "@playwright/test";

import { createPractitioner } from "tests/helper/appointments";
import {
  createTestAppointment,
  setAppointmentStatus,
} from "tests/helper/scheduling";
import { getEncounterId } from "tests/support/encounterId";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";

test.use({ storageState: "tests/.auth/user.json" });

test("the appointment page lists each status with its time and the waiting time", async ({
  page,
  request,
}) => {
  const practitioner = await createPractitioner();
  const { appointment, path } = await createTestAppointment(request, {
    resourceId: practitioner.id,
    patientNamePrefix: "Visit timeline",
  });
  await setAppointmentStatus(request, appointment.id, "checked_in");
  await setAppointmentStatus(request, appointment.id, "in_consultation");
  // A changed note is not a new status, so it adds no step.
  await setAppointmentStatus(request, appointment.id, "in_consultation", {
    note: "Bring the old reports",
  });

  await page.goto(path);
  const timeline = page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByText("Visit timeline", { exact: true }) });
  await expect(timeline.getByRole("listitem")).toHaveText([
    /^Appointment: Booked/,
    /^Appointment: Checked-In/,
    /^Appointment: In-Consultation/,
  ]);
  await expect(timeline.getByRole("time")).toHaveCount(3);
  await expect(timeline).toContainText("Waiting0 min");
});

test("the encounter page opens the timeline of the visit", async ({ page }) => {
  await page.goto(
    `/facility/${getFacilityId()}/patient/${getPatientId()}/encounter/${getEncounterId()}/updates`,
  );
  await page.getByRole("button", { name: "Timeline", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Visit timeline" });
  await expect(
    sheet.getByRole("listitem").filter({ hasText: "Encounter:" }).first(),
  ).toBeVisible();
});
