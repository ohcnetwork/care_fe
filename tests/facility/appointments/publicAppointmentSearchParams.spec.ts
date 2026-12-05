import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";

import { getAdminUserId, signInAsPatientApi } from "tests/helper/scheduling";
import { getFacilityId } from "tests/support/facilityId";

// The patient select and patient registration pages of a public booking read
// the slot and the reason from the URL with a typed search schema
// (`publicAppointmentPatientSearch` in `src/lib/router/search/appointments.ts`).

test.use({ storageState: { cookies: [], origins: [] } });

test.describe("Public booking search params", () => {
  test("patient select keeps the slot and the reason for a new patient", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();

    await test.step("Sign in as a patient", async () => {
      await signInAsPatientApi(page, request);
    });

    const staffId = await getAdminUserId(request);
    const booking = `/facility/${facilityId}/appointments/${staffId}`;
    const search = new URLSearchParams({
      slotId: faker.string.uuid(),
      reason: faker.lorem.words(2),
    }).toString();

    await page.goto(`${booking}/patient-select?${search}`);

    // With a slot, the page stays (without one, it goes back to booking).
    await expect(page.getByText("Select/Register Patient")).toBeVisible();
    await expect(page).toHaveURL(`${booking}/patient-select?${search}`);

    await page.getByRole("link", { name: "Add New Patient" }).click();

    await expect(page).toHaveURL(`${booking}/patient-registration?${search}`);
  });

  test("cancel on patient registration returns to patient select with the slot", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();

    await signInAsPatientApi(page, request);

    const staffId = await getAdminUserId(request);
    const booking = `/facility/${facilityId}/appointments/${staffId}`;
    const search = new URLSearchParams({
      slotId: faker.string.uuid(),
      reason: faker.lorem.words(2),
    }).toString();

    // Opened directly, so there is no history to go back to.
    await page.goto(`${booking}/patient-registration?${search}`);
    await page.getByRole("button", { name: "Cancel" }).click();

    await expect(page).toHaveURL(`${booking}/patient-select?${search}`);
    await expect(page.getByText("Select/Register Patient")).toBeVisible();
    await expect(page.getByText("Selected Slot Not Found")).toHaveCount(0);
  });

  test("patient select without a slot does not trap the user in a redirect loop", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();

    await signInAsPatientApi(page, request);

    const staffId = await getAdminUserId(request);
    const booking = `/facility/${facilityId}/appointments/${staffId}`;

    await page.goto(`${booking}/book-appointment`);
    const historyLength = await page.evaluate(() => window.history.length);

    await page.goto(`${booking}/patient-select`);
    await expect(page).toHaveURL(`${booking}/book-appointment`);

    // The redirect replaces the patient select entry. A pushed entry would
    // send Back to patient select, which redirects again.
    expect(await page.evaluate(() => window.history.length)).toBe(
      historyLength + 1,
    );
  });
});
