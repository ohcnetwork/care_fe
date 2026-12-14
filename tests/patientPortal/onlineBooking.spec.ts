import { faker } from "@faker-js/faker";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

import {
  FACILITY_TIME_ZONE,
  appointmentStatus,
  bookedBy,
  facilityDay,
  noteCard,
} from "tests/helper/appointments";
import { createTestPatient } from "tests/helper/patient";
import {
  PORTAL_PRACTITIONER,
  appointmentCards,
  createPortalFacility,
  createPortalPatient,
  pickBookingDay,
  portalAppointments,
  portalSlot,
  practitionerCard,
  signInAsPortalPatient,
  staffContext,
  successDate,
} from "tests/helper/patientPortal";
import {
  PATIENT_TEST_OTP,
  bookAppointment,
  createSchedule,
  getSlots,
  randomPatientPhone,
  type CreatedSchedule,
} from "tests/helper/scheduling";
import { expectToast, selectComboboxOption } from "tests/helper/ui";

/**
 * Booking online in the patient portal: verifying the phone on the booking
 * OTP page, choosing a public slot, choosing or registering the patient, the
 * success page, and the refusals at Confirm.
 * Docs: flows/scheduling/patient-portal/book-an-appointment-online.mdx,
 * register-a-patient-while-booking.mdx, set-up-online-booking.mdx (patients
 * see public schedule templates only).
 */

test.use({
  storageState: { cookies: [], origins: [] },
  timezoneId: FACILITY_TIME_ZONE,
});

interface BookableFacility {
  facilityId: string;
  facilityName: string;
  /** The day of the public session, `yyyy-MM-dd`. */
  day: string;
  /** The next day: only the private session runs. */
  privateOnlyDay: string;
  publicSchedule: CreatedSchedule;
  publicSession: string;
  privateSession: string;
}

/**
 * A new public facility where the admin has a public session (09:00–09:30,
 * 15-minute slots) on one day, and a private session (11:00–11:30) on that
 * day and the next.
 */
async function bookableFacility(
  request: APIRequestContext,
  { tokensPerSlot = 10 }: { tokensPerSlot?: number } = {},
): Promise<BookableFacility> {
  const facility = await createPortalFacility(request);
  const day = facilityDay(2);
  const privateOnlyDay = facilityDay(3);
  const publicSession = `Online session ${faker.string.alphanumeric(6)}`;
  const privateSession = `Desk session ${faker.string.alphanumeric(6)}`;
  const publicSchedule = await createSchedule(request, {
    facilityId: facility.id,
    isPublic: true,
    day,
    start: "09:00",
    end: "09:30",
    tokensPerSlot,
    sessionName: publicSession,
  });
  await createSchedule(request, {
    facilityId: facility.id,
    isPublic: false,
    day,
    until: privateOnlyDay,
    start: "11:00",
    end: "11:30",
    sessionName: privateSession,
  });
  return {
    facilityId: facility.id,
    facilityName: facility.name,
    day,
    privateOnlyDay,
    publicSchedule,
    publicSession,
    privateSession,
  };
}

/** The first slot of the public session (09:00). */
async function firstPublicSlot(
  request: APIRequestContext,
  setup: BookableFacility,
) {
  const [slot] = await getSlots(request, setup.publicSchedule, setup.day, {
    facilityId: setup.facilityId,
    scheduleId: setup.publicSchedule.id,
  });
  expect(slot, "The public session has no slot").toBeDefined();
  return slot;
}

/** Opens the practitioner's booking from the facility page. */
async function openBooking(page: Page, facilityId: string) {
  await page.goto(`/facility/${facilityId}`);
  await practitionerCard(page)
    .getByRole("button", { name: "Book Appointment" })
    .click();
}

/** The checks of the booking success page. */
async function expectSuccessPage(
  page: Page,
  { patient, day, time }: { patient: string; day: string; time: string },
) {
  await expect(
    page.getByRole("heading", {
      name: "Your appointment has been successfully booked!",
    }),
  ).toBeVisible();
  const detail = (label: string) =>
    page.getByRole("heading", { name: `${label}:`, exact: true }).locator("..");
  await expect(detail("Doctor/Nurse")).toContainText(PORTAL_PRACTITIONER);
  await expect(detail("Patient")).toContainText(patient);
  await expect(detail("Date")).toContainText(successDate(day));
  await expect(detail("Time")).toContainText(time);
  await expect(
    page.getByText(
      `${PORTAL_PRACTITIONER} will visit the patient at the scheduled time.`,
    ),
  ).toBeVisible();
  await expect(
    page.getByText("Thank you for choosing our care service"),
  ).toBeVisible();
}

/** A field of the registration form, by its label. */
const formItem = (page: Page, label: string | RegExp) =>
  page.locator('[data-slot="form-item"]').filter({
    has: page.locator('[data-slot="form-label"]', { hasText: label }),
  });
const formMessage = (page: Page, label: string | RegExp) =>
  formItem(page, label).locator('[data-slot="form-message"]');
/** The message under the area fields of the registration form. */
const areaMessage = (page: Page) =>
  page
    .locator('[data-slot="form-item"]')
    .filter({ has: page.getByRole("combobox") })
    .locator('[data-slot="form-message"]');

test.describe("Book an appointment online", () => {
  test("books a public slot for a registered patient after verifying the phone", async ({
    page,
    request,
    browser,
    baseURL,
  }) => {
    test.fixme(
      true,
      "Written for the patient portal before its redesign (#17587): rework for the new pages",
    );
    const setup = await bookableFacility(request);
    const phoneNumber = randomPatientPhone();
    const patient = await createPortalPatient({ phoneNumber });
    const note = `Online booking ${faker.lorem.words(3)}`;

    await test.step("Book Appointment asks to verify the phone", async () => {
      await openBooking(page, setup.facilityId);
      await expect(page).toHaveURL(/\/otp\/send$/);
      await expect(
        page.getByText("Enter phone number to login/register"),
      ).toBeVisible();
      await page.getByPlaceholder("Enter phone number").fill(phoneNumber);
      await page.getByRole("button", { name: "Send OTP" }).click();
      await expectToast(
        page,
        "OTP has been sent to the respective mobile number",
      );
      await expect(page).toHaveURL(/\/otp\/verify$/);
      await expect(page.getByText("Please check your messages")).toBeVisible();
      await expect(page.getByText("We've sent you a code to")).toContainText(
        phoneNumber,
      );
    });

    await test.step("A short code is not accepted, the right one is", async () => {
      const code = page.getByRole("textbox", {
        name: "Enter the verification code sent to your phone",
      });
      await code.fill(PATIENT_TEST_OTP.slice(0, 4));
      await page.getByRole("button", { name: "Verify OTP" }).click();
      await expect(
        page.getByText("Your one-time password must be 5 characters."),
      ).toBeVisible();
      await code.fill(PATIENT_TEST_OTP);
      await page.getByRole("button", { name: "Verify OTP" }).click();
      await expect(page).toHaveURL(/\/book-appointment$/);
      await expect(
        page.getByText(`Book an appointment with ${PORTAL_PRACTITIONER}`),
      ).toBeVisible();
    });

    await test.step("A day with only a private session has no slots", async () => {
      await pickBookingDay(page, setup.privateOnlyDay);
      await expect(page.getByText("No slots available")).toBeVisible();
      await expect(portalSlot(page, "11:00")).toHaveCount(0);
    });

    await test.step("Only the public session's slots are offered", async () => {
      await pickBookingDay(page, setup.day);
      await expect(
        page.getByRole("heading", { name: setup.publicSession }),
      ).toBeVisible();
      await expect(portalSlot(page, "09:00")).toHaveAccessibleName(
        "09:00 10 left",
      );
      await expect(portalSlot(page, "09:15")).toHaveAccessibleName(
        "09:15 10 left",
      );
      await expect(
        page.getByRole("heading", { name: setup.privateSession }),
      ).toHaveCount(0);
      await expect(portalSlot(page, "11:00")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Continue" })).toHaveCount(
        0,
      );
    });

    await test.step("Choose a slot and the patient", async () => {
      await page
        .getByPlaceholder("Enter a note for this appointment")
        .fill(note);
      await portalSlot(page, "09:15").click();
      await page.getByRole("button", { name: "Continue" }).click();
      await expect(page).toHaveURL(/\/patient-select\?/);
      await expect(page.getByText("Select/Register Patient")).toBeVisible();
      const card = page
        .locator('[data-slot="card"]')
        .filter({ hasText: patient.name });
      await expect(card).toContainText("Date of Birth / Age:15 Jan 1990");
      await expect(card).toContainText("Sex:Female");
      await expect(page.getByRole("button", { name: "Confirm" })).toHaveCount(
        0,
      );
      await card.click();
    });

    let appointmentId = "";

    await test.step("Confirm opens the success page", async () => {
      await page.getByRole("button", { name: "Confirm" }).click();
      await expectToast(page, "Appointment created successfully");
      await expect(page).toHaveURL(
        new RegExp(`/facility/${setup.facilityId}/appointments/[^/]+/success$`),
      );
      appointmentId = page.url().split("/").at(-2)!;
      await expectSuccessPage(page, {
        patient: patient.name,
        day: setup.day,
        time: "09:15 AM",
      });
    });

    await test.step("Staff see the patient booked it", async () => {
      const context = await staffContext(browser, baseURL);
      try {
        const staff = await context.newPage();
        await staff.goto(
          `/facility/${setup.facilityId}/patient/${patient.id}/appointments/${appointmentId}`,
        );
        await expect(appointmentStatus(staff)).toHaveText("Booked");
        await expect(bookedBy(staff)).toContainText(
          `${patient.name} (Patient)`,
        );
        await expect(noteCard(staff)).toContainText(note);
      } finally {
        await context.close();
      }
    });
  });

  test("a slot that fills up before Confirm is refused", async ({
    page,
    request,
  }) => {
    test.fixme(
      true,
      "Written for the patient portal before its redesign (#17587): rework for the new pages",
    );
    const setup = await bookableFacility(request, { tokensPerSlot: 1 });
    const phoneNumber = randomPatientPhone();
    const patient = await createPortalPatient({ phoneNumber });
    const { token } = await signInAsPortalPatient(page, request, phoneNumber);

    await openBooking(page, setup.facilityId);
    await pickBookingDay(page, setup.day);
    await expect(portalSlot(page, "09:00")).toHaveAccessibleName(
      "09:00 1 left",
    );
    await portalSlot(page, "09:00").click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page
      .locator('[data-slot="card"]')
      .filter({ hasText: patient.name })
      .click();

    // Someone else takes the only place before the patient confirms.
    const slot = await firstPublicSlot(request, setup);
    await bookAppointment(
      request,
      slot.id,
      await createTestPatient("Walk-in"),
      {
        facilityId: setup.facilityId,
      },
    );

    await page.getByRole("button", { name: "Confirm" }).click();
    await expectToast(page, "Slot is already full");
    await expect(page).toHaveURL(/\/patient-select\?/);
    expect(await portalAppointments(request, token)).toHaveLength(0);
  });

  test("a full slot is not offered", async ({ page, request }) => {
    test.fixme(
      true,
      "Written for the patient portal before its redesign (#17587): rework for the new pages",
    );
    const setup = await bookableFacility(request, { tokensPerSlot: 1 });
    const slot = await firstPublicSlot(request, setup);
    await bookAppointment(
      request,
      slot.id,
      await createTestPatient("Walk-in"),
      {
        facilityId: setup.facilityId,
      },
    );
    await signInAsPortalPatient(page, request, randomPatientPhone());

    await openBooking(page, setup.facilityId);
    await pickBookingDay(page, setup.day);

    await expect(portalSlot(page, "09:15")).toHaveAccessibleName(
      "09:15 1 left",
    );
    await expect(portalSlot(page, "09:00")).toHaveCount(0);
  });

  test("registers a new patient and books the chosen slot", async ({
    page,
    request,
  }) => {
    test.fixme(
      true,
      "Written for the patient portal before its redesign (#17587): rework for the new pages",
    );
    const setup = await bookableFacility(request);
    const phoneNumber = randomPatientPhone();
    await signInAsPortalPatient(page, request, phoneNumber);
    const name = `Portal Newcomer ${faker.string.alpha(8)}`;
    const note = `First visit ${faker.lorem.words(2)}`;

    await test.step("A phone number without patients offers registration", async () => {
      await openBooking(page, setup.facilityId);
      await page
        .getByPlaceholder("Enter a note for this appointment")
        .fill(note);
      await pickBookingDay(page, setup.day);
      await portalSlot(page, "09:00").click();
      await page.getByRole("button", { name: "Continue" }).click();
      await expect(
        page.getByText(
          "No patients found with this phone number. Please create a new patient to proceed with booking appointment.",
        ),
      ).toBeVisible();
      await page.getByRole("link", { name: "Add New Patient" }).click();
      await expect(page).toHaveURL(/\/patient-registration\?/);
      await expect(
        page.getByRole("heading", { name: "Patient Registration" }),
      ).toBeVisible();
      await expect(page.getByText("Phone Number Verified")).toContainText(
        phoneNumber,
      );
    });

    await test.step("Fill in the patient's details and register", async () => {
      await page.getByPlaceholder("Type Name").fill(name);
      await page.getByRole("radio", { name: "Female" }).check();
      await page.getByPlaceholder("DD", { exact: true }).fill("14");
      await page.getByPlaceholder("MM", { exact: true }).fill("02");
      await page.getByPlaceholder("YYYY", { exact: true }).fill("1988");
      await formItem(page, "Current Address and Route to Home")
        .getByRole("textbox")
        .fill(faker.location.streetAddress());
      await formItem(page, "PIN Code")
        .getByRole("spinbutton")
        .fill(`68${faker.string.numeric(4)}`);
      await selectComboboxOption(page.getByRole("combobox").nth(0), {
        name: "Kerala",
        exact: true,
      });
      await selectComboboxOption(page.getByRole("combobox").nth(1), {
        name: "Ernakulam",
        exact: true,
      });
      await page.getByRole("button", { name: "Register Patient" }).click();
      await expectToast(page, "Patient created successfully");
      await expectToast(page, "Appointment created successfully");
      await expectSuccessPage(page, {
        patient: name,
        day: setup.day,
        time: "09:00 AM",
      });
    });

    await test.step("The new patient and the appointment are in the portal", async () => {
      await page.goto("/patient/home");
      await expect(
        page.getByRole("combobox", { name, exact: true }),
      ).toBeVisible();
      await expect(appointmentCards(page)).toHaveCount(1);
      await expect(appointmentCards(page)).toContainText(setup.facilityName);
      await expect(appointmentCards(page)).toContainText("Booked");
      await expect(appointmentCards(page)).toContainText("09:00 am");
    });
  });

  test("validates the registration form", async ({ page, request }) => {
    test.fixme(
      true,
      "Written for the patient portal before its redesign (#17587): rework for the new pages",
    );
    const setup = await bookableFacility(request);
    const slot = await firstPublicSlot(request, setup);
    await signInAsPortalPatient(page, request, randomPatientPhone());
    const search = new URLSearchParams({ slotId: slot.id, reason: "Check-up" });
    const booking = `/facility/${setup.facilityId}/appointments/${setup.publicSchedule.resourceId}`;
    await page.goto(`${booking}/patient-registration?${search}`);
    const register = page.getByRole("button", { name: "Register Patient" });
    let patientCreates = 0;
    page.on("request", (sent) => {
      if (sent.method() === "POST" && sent.url().includes("/otp/patient/")) {
        patientCreates++;
      }
    });

    await test.step("Every field is required", async () => {
      await register.click();
      await expect(formMessage(page, "Patient Name")).toHaveText(
        "This field is required",
      );
      await expect(formMessage(page, /^Sex/)).toHaveText("Gender is required");
      await expect(
        formMessage(page, "Current Address and Route to Home"),
      ).toHaveText("This field is required");
      await expect(formMessage(page, "PIN Code")).toHaveText("Required");
      await expect(areaMessage(page)).toHaveText("Required");
    });

    await test.step("Short names, wrong PIN codes and a state are refused", async () => {
      await page.getByPlaceholder("Type Name").fill("Al");
      await formItem(page, "PIN Code").getByRole("spinbutton").fill("12345");
      await selectComboboxOption(page.getByRole("combobox").nth(0), {
        name: "Kerala",
        exact: true,
      });
      await register.click();
      await expect(formMessage(page, "Patient Name")).toHaveText(
        "Must be at least 3 characters",
      );
      await expect(formMessage(page, "PIN Code")).toHaveText(
        "Pincode must be 6 digits",
      );
      // Kerala has districts: the area must be chosen down to the last level.
      await expect(areaMessage(page)).toHaveText("Organization is required");
    });

    await test.step("The date of birth is required", async () => {
      await page.getByPlaceholder("Type Name").fill("Alina Joseph");
      await page.getByRole("radio", { name: "Female" }).check();
      await formItem(page, "Current Address and Route to Home")
        .getByRole("textbox")
        .fill(faker.location.streetAddress());
      await formItem(page, "PIN Code").getByRole("spinbutton").fill("682001");
      await selectComboboxOption(page.getByRole("combobox").nth(1), {
        name: "Ernakulam",
        exact: true,
      });
      await register.click();
      await expect(formMessage(page, /^Date of Birth\s*\*?$/)).toHaveText(
        "This field is required",
      );
      await expect(formMessage(page, "Patient Name")).toHaveCount(0);
      await expect(areaMessage(page)).toHaveCount(0);
    });

    await test.step("Age stores only the year of birth", async () => {
      await page.getByRole("radio", { name: "Age", exact: true }).check();
      await expect(
        page.getByText("Only year of birth will be stored for age."),
      ).toBeVisible();
      const age = page.getByPlaceholder("Type Patient Age");
      await age.fill("30");
      await expect(
        page.getByText(
          `Year of Birth: ${Number(facilityDay(0).slice(0, 4)) - 30}`,
        ),
      ).toBeVisible();
      await age.fill("0");
      await expect(page.getByText("Invalid age")).toBeVisible();
      await age.fill("-1");
      await register.click();
      await expect(formMessage(page, /^Age/)).toHaveText(
        "Age cannot be less than 0",
      );
      expect(patientCreates, "No patient was registered").toBe(0);
    });

    await test.step("Leaving with unsaved changes asks first", async () => {
      page.once("dialog", async (dialog) => {
        expect(dialog.message()).toBe(
          "You have unsaved changes. Are you sure you want to leave?",
        );
        await dialog.dismiss();
      });
      await page.getByRole("button", { name: "Cancel" }).click();
      await expect(page).toHaveURL(/\/patient-registration\?/);

      page.once("dialog", (dialog) => dialog.accept());
      await page.getByRole("button", { name: "Cancel" }).click();
      await expect(page).toHaveURL(`${booking}/patient-select?${search}`);
      await expect(page.getByText("Select/Register Patient")).toBeVisible();
    });
  });
});
