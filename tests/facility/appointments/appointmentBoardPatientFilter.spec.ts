import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";

import {
  appliedPatientChip,
  fullPatient,
  mockPatientSearchApis,
  pickPatientByPhone,
  searchFacility,
} from "tests/helper/patientSearch";

// The appointments API orders bookings by slot start time alone. Bookings of
// one slot tie, so the next page can repeat a booking of the previous page.
// A board column that shows a repeated booking must not keep it on screen
// when a patient filter replaces the column's bookings.

test.use({ storageState: { cookies: [], origins: [] } });

const appointmentsApi = `/api/v1/facility/${searchFacility.id}/appointments/`;

interface BookingPatient {
  id: string;
  name: string;
  gender: string;
  year_of_birth: number;
}

const booking = (patient: BookingPatient) => ({
  id: faker.string.uuid(),
  status: "booked",
  resource_type: "practitioner",
  token: null,
  tags: [],
  token_slot: {
    id: faker.string.uuid(),
    start_datetime: new Date().toISOString(),
  },
  patient,
});

const otherBookings = faker.helpers
  .uniqueArray(faker.person.fullName, 20)
  .map((name) =>
    booking({
      id: faker.string.uuid(),
      name,
      gender: "female",
      year_of_birth: 1990,
    }),
  );
// The second page repeats the last booking of the first page.
const pages = [otherBookings.slice(0, 10), otherBookings.slice(9, 19)];
const lastBooking = pages[1].at(-1)!;
const patientBookings = [booking(fullPatient), booking(fullPatient)];

test.beforeEach(async ({ page }) => {
  await mockPatientSearchApis(page);
  await page.route(
    (url) => url.pathname === appointmentsApi,
    (route) => {
      const params = new URL(route.request().url()).searchParams;
      if (params.get("status") !== "booked")
        return route.fulfill({ json: { count: 0, results: [] } });
      if (params.get("patient") === fullPatient.id)
        return route.fulfill({
          json: { count: patientBookings.length, results: patientBookings },
        });
      return route.fulfill({
        json: {
          count: otherBookings.length,
          results: params.get("offset") === "0" ? pages[0] : pages[1],
        },
      });
    },
  );
});

test("filtering the board by a patient again shows only their bookings", async ({
  page,
}) => {
  // The patient name of each booking listed on the board.
  const listedPatients = page
    .getByRole("listitem")
    .getByRole("heading", { level: 3 });

  const filterByPatient = async () => {
    await pickPatientByPhone(page);
    await expect(appliedPatientChip(page)).toContainText(fullPatient.name);
    // Exactly the patient's bookings: a booking of any other patient fails.
    await expect(listedPatients).toHaveText(
      patientBookings.map(({ patient }) => patient.name),
    );
  };

  await test.step("Load two pages of booked appointments", async () => {
    const nextPage = page.waitForRequest((request) => {
      const url = new URL(request.url());
      return (
        url.pathname === appointmentsApi &&
        url.searchParams.get("offset") === "10"
      );
    });
    await page.goto(`/facility/${searchFacility.id}/appointments`);
    await listedPatients.last().scrollIntoViewIfNeeded();
    await nextPage;
    await expect(
      listedPatients.filter({ hasText: lastBooking.patient.name }),
    ).toBeVisible();
  });

  await test.step("Filter by the patient", filterByPatient);

  await test.step("Remove the patient", async () => {
    await appliedPatientChip(page)
      .getByRole("button", { name: "Remove patient" })
      .click();
    await expect(
      listedPatients.filter({ hasText: lastBooking.patient.name }),
    ).toBeVisible();
  });

  // The patient's bookings are cached now, so they replace the column's
  // bookings at once, without an empty column in between.
  await test.step("Filter by the patient again", filterByPatient);
});
