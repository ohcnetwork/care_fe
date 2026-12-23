import { faker } from "@faker-js/faker";
import { APIRequestContext, expect, test, type Page } from "@playwright/test";

import {
  PatientSession,
  PublicPatient,
  PublicSlot,
  bookPublicSlot,
  createPatientSession,
  createPublicPatient,
  createPublicSlots,
  getPatientArea,
  getStaffId,
  signedOut,
  slotLabel,
  submitBooking,
  usePatientToken,
} from "tests/helper/patientPortal";
import { getApiUrl } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: signedOut });

interface Setup {
  facilityId: string;
  booking: string;
  session: PatientSession;
  patients: PublicPatient[];
  day: string;
  scheduleName: string;
  slots: PublicSlot[];
}

async function setUp(
  page: Page,
  request: APIRequestContext,
  patientCount = 1,
): Promise<Setup> {
  const facilityId = getFacilityId();
  const staffId = await getStaffId(request);
  const session = await createPatientSession(request);
  const area = await getPatientArea(request);
  const patients: PublicPatient[] = [];
  for (let i = 0; i < patientCount; i++) {
    patients.push(await createPublicPatient(request, session, area.leaf.id));
  }
  const { day, scheduleName, slots } = await createPublicSlots(
    request,
    facilityId,
    staffId,
    session,
  );
  await usePatientToken(page, session);
  return {
    facilityId,
    booking: `/facility/${facilityId}/appointments/${staffId}`,
    session,
    patients,
    day,
    scheduleName,
    slots,
  };
}

// The backend can create a day's slots twice when two requests for that day
// arrive together, so a time may have two equal buttons.
const slotButton = (page: Page, slot: PublicSlot) =>
  page.getByRole("button", { name: new RegExp(`^${slotLabel(slot)}`) }).first();

const primary = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

/** Shows the slots of the test's own schedule, when the day has several. */
async function chooseSchedule(page: Page, scheduleName: string) {
  await expect(
    page.getByRole("button", { name: /^\d\d:\d\d/ }).first(),
  ).toBeVisible();
  const schedule = page.getByRole("radio", { name: scheduleName });
  if (await schedule.isVisible()) await schedule.click();
}

async function pickTime(page: Page, scheduleName: string, slot: PublicSlot) {
  await expect(
    page.getByRole("heading", { name: /^Choose a (date and|new) time$/ }),
  ).toBeVisible();
  await chooseSchedule(page, scheduleName);
  await slotButton(page, slot).click();
  await primary(page, "Continue").click();
}

async function pickPatient(page: Page, patient: PublicPatient) {
  await expect(
    page.getByRole("heading", { name: "Who is this appointment for?" }),
  ).toBeVisible();
  await page.getByRole("radio", { name: new RegExp(patient.name) }).click();
  await primary(page, "Continue").click();
  await expect(
    page.getByRole("heading", { name: "Review and confirm" }),
  ).toBeVisible();
}

async function appointmentsOf(
  request: APIRequestContext,
  session: PatientSession,
) {
  const response = await request.get(
    `${getApiUrl()}/api/v1/otp/slots/get_appointments/`,
    { headers: { Authorization: `Bearer ${session.token}` } },
  );
  expect(response.ok()).toBe(true);
  return (
    (await response.json()) as {
      results: { id: string; status: string; note: string }[];
    }
  ).results;
}

test.describe("Patient booking flow", () => {
  test("books a time for a patient with a note", async ({ page, request }) => {
    const { booking, session, patients, day, scheduleName, slots } =
      await setUp(page, request);
    const note = faker.lorem.sentence();

    await page.goto(`${booking}/book-appointment?date=${day}`);
    await pickTime(page, scheduleName, slots[0]);
    await expect(page).toHaveURL(/[?&]step=patient(&|$)/);
    await pickPatient(page, patients[0]);
    await page.getByRole("textbox", { name: /Note for the doctor/ }).fill(note);
    await submitBooking(page, "Book Appointment");

    await expect(page).toHaveURL(/\/appointments\/[^/]+\/success$/);
    await expect(
      page.getByRole("heading", {
        name: "Your appointment has been successfully booked!",
      }),
    ).toBeVisible();
    const [appointment] = await appointmentsOf(request, session);
    expect(appointment.status).toBe("booked");
    expect(appointment.note).toBe(note);
  });

  test("Back from the success page does not reopen the booking", async ({
    page,
    request,
  }) => {
    const { booking, patients, day, scheduleName, slots } = await setUp(
      page,
      request,
    );

    await page.goto("/patient/home");
    await page.goto(`${booking}/book-appointment?date=${day}`);
    await pickTime(page, scheduleName, slots[0]);
    await pickPatient(page, patients[0]);
    await submitBooking(page, "Book Appointment");
    await expect(page).toHaveURL(/\/success$/);

    await page.goBack();

    await expect(page).toHaveURL(/\/patient\/home$/);
  });

  test("after Change and a reload, Back from success still skips the booking", async ({
    page,
    request,
  }) => {
    const { booking, patients, day, scheduleName, slots } = await setUp(
      page,
      request,
    );

    await page.goto("/patient/home");
    await page.goto(`${booking}/book-appointment?date=${day}`);
    await pickTime(page, scheduleName, slots[0]);
    await pickPatient(page, patients[0]);
    await page.getByRole("button", { name: "Change" }).first().click();
    await pickTime(page, scheduleName, slots[1]);
    // The patient is already picked, so Change goes back to Confirm.
    await expect(
      page.getByRole("heading", { name: "Review and confirm" }),
    ).toBeVisible();
    await page.reload();
    await submitBooking(page, "Book Appointment");
    await expect(page).toHaveURL(/\/success$/);

    await page.goBack();

    await expect(page).toHaveURL(/\/patient\/home$/);
  });

  test("Back while changing the time keeps the original time", async ({
    page,
    request,
  }) => {
    const { booking, patients, day, scheduleName, slots } = await setUp(
      page,
      request,
    );

    await page.goto(`${booking}/book-appointment?date=${day}`);
    await pickTime(page, scheduleName, slots[0]);
    await pickPatient(page, patients[0]);
    await page.getByRole("button", { name: "Change" }).first().click();
    await chooseSchedule(page, scheduleName);
    await slotButton(page, slots[1]).click();
    await page.getByRole("button", { name: "Back", exact: true }).click();

    await expect(
      page.getByRole("heading", { name: "Review and confirm" }),
    ).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`[?&]slotId=${slots[0].id}(&|$)`));
  });

  test("Back on a step opened from a link goes to the previous step", async ({
    page,
    request,
  }) => {
    const { booking, day, slots } = await setUp(page, request);
    const search = new URLSearchParams({
      step: "patient",
      date: day,
      slotId: slots[0].id,
    });

    await page.goto(`${booking}/book-appointment?${search}`);
    await expect(
      page.getByRole("heading", { name: "Who is this appointment for?" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Back", exact: true }).click();

    await expect(page).toHaveURL(/[?&]step=time(&|$)/);
    await expect(
      page.getByRole("heading", { name: "Choose a date and time" }),
    ).toBeVisible();
  });

  test("a later step without a known time starts over", async ({
    page,
    request,
  }) => {
    const { booking, day } = await setUp(page, request);
    const search = new URLSearchParams({
      step: "confirm",
      date: day,
      slotId: faker.string.uuid(),
    });

    await page.goto(`${booking}/book-appointment?${search}`);

    await expect(page).toHaveURL(/[?&]step=time(&|$)/);
    await expect(
      page.getByRole("heading", { name: "Choose a date and time" }),
    ).toBeVisible();
  });

  test("starts with the patient chosen on the profile page", async ({
    page,
    request,
  }) => {
    const { booking, patients, day, scheduleName, slots } = await setUp(
      page,
      request,
      2,
    );
    const [, second] = patients;

    await page.goto("/patient/profile");
    await page.getByRole("radio", { name: new RegExp(second.name) }).click();
    await expect(
      page.getByRole("radio", { name: new RegExp(second.name) }),
    ).toHaveAttribute("aria-checked", "true");
    await page.goto(`${booking}/book-appointment?date=${day}`);
    await chooseSchedule(page, scheduleName);
    await slotButton(page, slots[0]).click();
    await primary(page, "Continue").click();

    await expect(
      page.getByRole("radio", { name: new RegExp(second.name) }),
    ).toHaveAttribute("aria-checked", "true");
  });

  test("the old patient-select URL opens the patient step", async ({
    page,
    request,
  }) => {
    const { booking, day, slots } = await setUp(page, request);
    const reason = faker.lorem.words(2);
    const search = new URLSearchParams({
      slotId: slots[0].id,
      date: day,
      reason,
    });

    await page.goto(`${booking}/patient-select?${search}`);

    await expect(page).toHaveURL(new RegExp(`${booking}/book-appointment\\?`));
    const params = new URL(page.url()).searchParams;
    expect(params.get("step")).toBe("patient");
    expect(params.get("slotId")).toBe(slots[0].id);
    expect(params.get("date")).toBe(day);
    expect(params.get("reason")).toBe(reason);
    await expect(
      page.getByRole("heading", { name: "Who is this appointment for?" }),
    ).toBeVisible();
  });

  test("Change on Confirm switches the patient in place", async ({
    page,
    request,
  }) => {
    const { booking, patients, day, slots } = await setUp(page, request, 2);
    const [first, second] = patients;
    const search = new URLSearchParams({
      step: "confirm",
      date: day,
      slotId: slots[0].id,
      patientId: first.id,
    });

    await page.goto(`${booking}/book-appointment?${search}`);
    await page.getByRole("button", { name: "Change" }).last().click();
    const drawer = page.getByRole("dialog", {
      name: "Who is this appointment for?",
    });
    await drawer.getByRole("radio", { name: new RegExp(second.name) }).click();

    await expect(drawer).toBeHidden();
    await expect(
      page.getByRole("heading", { name: "Review and confirm" }),
    ).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`patientId=${second.id}`));
  });

  test("Add New Patient keeps the chosen time", async ({ page, request }) => {
    const { booking, day, slots } = await setUp(page, request);
    const search = new URLSearchParams({
      step: "patient",
      date: day,
      slotId: slots[0].id,
    });

    await page.goto(`${booking}/book-appointment?${search}`);
    await page.getByRole("link", { name: "Add New Patient" }).click();

    await expect(page).toHaveURL(new RegExp(`${booking}/patient-registration`));
    const params = new URL(page.url()).searchParams;
    expect(params.get("slotId")).toBe(slots[0].id);
    expect(params.get("date")).toBe(day);
  });

  test("a newly added patient goes on to Confirm", async ({
    page,
    request,
  }) => {
    const { booking, day, slots } = await setUp(page, request, 0);
    const name = `E2E New ${faker.string.alpha(8)}`;

    await page.goto(
      `${booking}/patient-registration?${new URLSearchParams({ slotId: slots[0].id, date: day })}`,
    );
    await page.getByRole("textbox", { name: "Patient Name" }).fill(name);
    await page.getByRole("radio", { name: "Female" }).click();
    await page.getByRole("radio", { name: "Age", exact: true }).click();
    await page.getByRole("spinbutton", { name: "Age" }).fill("30");
    await page
      .getByRole("textbox", { name: /Current Address/ })
      .fill(faker.location.streetAddress());
    await page.getByRole("spinbutton", { name: "PIN Code" }).fill("682001");
    for (const level of [0, 1, 2]) {
      const area = page.getByRole("combobox").nth(level);
      await area.click();
      await page.getByRole("option").first().click();
      await expect(area).not.toHaveText("Select...");
    }
    await page.getByRole("button", { name: "Register Patient" }).click();

    await expect(page).toHaveURL(new RegExp(`${booking}/book-appointment`));
    await expect(
      page.getByRole("heading", { name: "Review and confirm" }),
    ).toBeVisible();
    await expect(page.getByText(name).first()).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Book Appointment", exact: true }),
    ).toBeEnabled();
  });
});

test.describe("Rescheduling and cancelling", () => {
  test("reschedules to a new time and cancels the old one", async ({
    page,
    request,
  }) => {
    const { booking, session, patients, day, scheduleName, slots } =
      await setUp(page, request);
    const old = await bookPublicSlot(
      request,
      session,
      slots[0].id,
      patients[0].id,
    );

    await page.goto(`${booking}/reschedule/${old.id}?date=${day}`);
    await pickTime(page, scheduleName, slots[1]);
    await expect(
      page.getByRole("heading", { name: "Review and confirm" }),
    ).toBeVisible();
    await submitBooking(page, "Reschedule Appointment");

    await expect(page).toHaveURL(/\/success$/);
    await expect(page.getByText("Appointment rescheduled")).toBeVisible();
    const appointments = await appointmentsOf(request, session);
    expect(appointments.find((item) => item.id === old.id)?.status).toBe(
      "cancelled",
    );
    expect(
      appointments.filter((item) => item.status === "booked"),
    ).toHaveLength(1);
  });

  test("says so when the old appointment could not be cancelled", async ({
    page,
    request,
  }) => {
    const { booking, session, patients, day, scheduleName, slots } =
      await setUp(page, request);
    const old = await bookPublicSlot(
      request,
      session,
      slots[0].id,
      patients[0].id,
    );
    await page.route("**/api/v1/otp/slots/cancel_appointment/", (route) =>
      route.fulfill({ status: 400, json: { detail: "Cannot cancel" } }),
    );

    await page.goto(`${booking}/reschedule/${old.id}?date=${day}`);
    await pickTime(page, scheduleName, slots[1]);
    await submitBooking(page, "Reschedule Appointment");

    await expect(page).toHaveURL(/\/success$/);
    await expect(
      page.getByText(
        "Your new time is booked, but the old appointment could not be cancelled.",
        { exact: false },
      ),
    ).toBeVisible();
    await expect(page.getByText("Cannot cancel")).toHaveCount(0);
    await expect(page.getByText("Appointment rescheduled")).toHaveCount(0);
  });

  test("cancels an appointment from the visits page", async ({
    page,
    request,
  }) => {
    const { session, patients, slots } = await setUp(page, request);
    const appointment = await bookPublicSlot(
      request,
      session,
      slots[0].id,
      patients[0].id,
    );

    await page.goto("/patient/visits");
    await page
      .getByRole("link", { name: /^View Details:/ })
      .first()
      .click();
    await expect(page).toHaveURL(
      new RegExp(`/patient/visits/${appointment.id}$`),
    );
    await page.getByRole("button", { name: "Cancel Appointment" }).click();
    await page.getByRole("button", { name: "Yes, cancel" }).click();

    await expect(
      page.getByText("Appointment has been cancelled!"),
    ).toBeVisible();
    const appointments = await appointmentsOf(request, session);
    expect(
      appointments.find((item) => item.id === appointment.id)?.status,
    ).toBe("cancelled");
  });
});
