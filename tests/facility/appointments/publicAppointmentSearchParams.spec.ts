import { expect, test } from "@playwright/test";

import {
  createPatientSession,
  createPublicSlots,
  getStaffId,
  signInAsPatient,
  signedOut,
  usePatientToken,
} from "tests/helper/patientPortal";
import { getFacilityId } from "tests/support/facilityId";

// The patient booking page keeps its step and picks in the URL
// (`publicBookingSearch` in `src/lib/router/search/appointments.ts`); the
// registration page reads the slot from it (`publicAppointmentPatientSearch`).

test.use({ storageState: signedOut });

test.describe("Public booking search params", () => {
  test("cancel on patient registration returns to the patient step with the slot", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const staffId = await getStaffId(request);
    const session = await createPatientSession(request);
    const { day, slots } = await createPublicSlots(
      request,
      facilityId,
      staffId,
      session,
    );
    await usePatientToken(page, session);
    const booking = `/facility/${facilityId}/appointments/${staffId}`;
    const search = new URLSearchParams({ slotId: slots[0].id, date: day });

    // Opened directly, so there is no history to go back to.
    await page.goto(`${booking}/patient-registration?${search}`);
    await page.getByRole("button", { name: "Cancel" }).click();

    await expect(page).toHaveURL(new RegExp(`${booking}/book-appointment\\?`));
    const params = new URL(page.url()).searchParams;
    expect(params.get("step")).toBe("patient");
    expect(params.get("slotId")).toBe(slots[0].id);
    expect(params.get("date")).toBe(day);
    await expect(
      page.getByRole("heading", { name: "Who is this appointment for?" }),
    ).toBeVisible();
  });

  test("patient select without a slot does not trap the user in a redirect loop", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    await signInAsPatient(page, request);
    const staffId = await getStaffId(request);
    const booking = `/facility/${facilityId}/appointments/${staffId}`;

    await page.goto(`${booking}/book-appointment`);
    const historyLength = await page.evaluate(() => window.history.length);

    await page.goto(`${booking}/patient-select`);
    await expect(page).toHaveURL(`${booking}/book-appointment?step=time`);

    // The redirect replaces the patient select entry. A pushed entry would
    // send Back to patient select, which redirects again.
    expect(await page.evaluate(() => window.history.length)).toBe(
      historyLength + 1,
    );
  });
});
