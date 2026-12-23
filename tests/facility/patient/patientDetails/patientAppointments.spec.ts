import { expect, type Locator, type Page, test } from "@playwright/test";
import { format, parseISO } from "date-fns";
import {
  appointmentStatus,
  createPractitioner,
  FACILITY_TIME_ZONE,
  facilityDay,
  type Practitioner,
  scheduleInformation,
} from "tests/helper/appointments";
import { createTestPatient } from "tests/helper/patient";
import { openPatientHome, patientHomePath } from "tests/helper/patientHome";
import { createSeededPatient } from "tests/helper/patientSeed";
import {
  apiRequest,
  createRoleUser,
  newSignedInPage,
} from "tests/helper/roleUser";
import {
  bookAppointment,
  createSchedule,
  ensureTokenCategory,
  generateToken,
  getSlots,
  setAppointmentStatus,
} from "tests/helper/scheduling";
import { getFacilityId } from "tests/support/facilityId";

import type { AppointmentRead } from "@/types/scheduling/schedule";
import type { APIRequestContext } from "@playwright/test";

test.use({
  storageState: "tests/.auth/user.json",
  // Schedules run on the facility's days; the browser reads them the same.
  timezoneId: FACILITY_TIME_ZONE,
});

// A patient's appointments and tokens, on the profile's Appointments tab and
// on Patient Home, from appointments booked through the API. Slots can't be
// booked in the past, so the browser's clock moves ahead of the bookings
// where a test needs "past" or "today".

/** Noon (facility time) on a facility day, for the browser's clock. */
const noonOn = (day: string) => new Date(`${day}T12:00:00+05:30`);
/** A day as the appointment lists show it ("Mon, 07 Dec"). */
const listDay = (day: string) => format(parseISO(day), "EEE, dd MMM");

/** Books the patient on the first slots (15 minutes from 00:00) of a day. */
async function bookOn(
  request: APIRequestContext,
  practitioner: Practitioner,
  patientId: string,
  day: string,
  count = 1,
): Promise<AppointmentRead[]> {
  const schedule = await createSchedule(request, {
    resourceId: practitioner.id,
    day,
    start: "00:00",
    end: "01:00",
    slotMinutes: 15,
  });
  const slots = await getSlots(request, schedule, day, {
    scheduleId: schedule.id,
  });
  const booked: AppointmentRead[] = [];
  for (const slot of slots.slice(0, count)) {
    booked.push(await bookAppointment(request, slot.id, patientId));
  }
  return booked;
}

type AppointmentList = "Upcoming" | "Past" | "Cancelled";

/** The data rows of an appointment list (the header row excluded). */
const appointmentRows = (scope: Locator) =>
  scope.getByRole("row").filter({ has: scope.page().getByRole("cell") });

const listTab = (page: Page, name: AppointmentList) =>
  page.getByRole("tab", { name, exact: true });
const listPanel = (page: Page, name: AppointmentList) =>
  page.getByRole("tabpanel", { name, exact: true });

test.describe("View a patient's appointments and tokens", () => {
  let facilityId: string;
  let facilityName: string;
  let practitioner: Practitioner;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    facilityName = (
      await apiRequest<{ name: string }>(`/api/v1/facility/${facilityId}/`)
    ).name;
    practitioner = await createPractitioner();
  });

  test("the profile's Appointments tab groups upcoming, past and cancelled appointments", async ({
    page,
    request,
  }) => {
    const patientId = await createTestPatient("Appointments");
    const pastDay = facilityDay(1);
    const upcomingDay = facilityDay(5);
    const [fulfilled, cancelled] = await bookOn(
      request,
      practitioner,
      patientId,
      pastDay,
      2,
    );
    await setAppointmentStatus(request, fulfilled.id, "fulfilled");
    await setAppointmentStatus(request, cancelled.id, "cancelled");
    const [upcoming] = await bookOn(
      request,
      practitioner,
      patientId,
      upcomingDay,
    );
    // Today, in the browser, falls between the two booked days.
    await page.clock.install({ time: noonOn(facilityDay(3)) });

    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/appointments`,
    );
    await expect(
      page.getByRole("tab", { name: "Appointments", exact: true }),
    ).toHaveAttribute("aria-selected", "true");

    await test.step("Upcoming lists the booked appointment with its facility", async () => {
      await expect(listTab(page, "Upcoming")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      const list = listPanel(page, "Upcoming");
      await expect(list.getByRole("columnheader")).toHaveText([
        "Date",
        "Time",
        "Resource",
        "Status",
      ]);
      const rows = appointmentRows(list);
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText(listDay(upcomingDay));
      await expect(rows).toContainText("12:00 AM - 12:15 AM");
      await expect(rows).toContainText(practitioner.name);
      // Opened outside a facility's pages, so each row names its facility.
      await expect(rows).toContainText(facilityName);
      await expect(rows.locator('[data-slot="badge"]')).toHaveText("Booked");
    });

    await test.step("Past lists the fulfilled appointment", async () => {
      await listTab(page, "Past").click();
      const rows = appointmentRows(listPanel(page, "Past"));
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText(listDay(pastDay));
      await expect(rows.locator('[data-slot="badge"]')).toHaveText("Fulfilled");
    });

    await test.step("Cancelled lists the cancelled appointment", async () => {
      await listTab(page, "Cancelled").click();
      const rows = appointmentRows(listPanel(page, "Cancelled"));
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText("12:15 AM - 12:30 AM");
      await expect(rows.locator('[data-slot="badge"]')).toHaveText("Cancelled");
    });

    await test.step("An appointment opens Appointment Details", async () => {
      await listTab(page, "Upcoming").click();
      await appointmentRows(listPanel(page, "Upcoming")).click();
      await expect(page).toHaveURL(
        `/facility/${facilityId}/patient/${patientId}/appointments/${upcoming.id}`,
      );
      await expect(scheduleInformation(page)).toContainText(
        "12:00 AM - 12:15 AM",
      );
      await expect(appointmentStatus(page)).toHaveText("Booked");
    });
  });

  test("a patient without appointments sees No appointments found in every list", async ({
    page,
  }) => {
    const patientId = await createTestPatient("No Appointments");
    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/appointments`,
    );
    for (const name of ["Upcoming", "Past", "Cancelled"] as const) {
      await test.step(`${name} says No appointments found`, async () => {
        await listTab(page, name).click();
        await expect(listTab(page, name)).toHaveAttribute(
          "aria-selected",
          "true",
        );
        await expect(
          listPanel(page, name).getByText("No appointments found", {
            exact: true,
          }),
        ).toBeVisible();
      });
    }
  });

  test("Patient Home shows today's appointment, links to all of them and lists the tokens", async ({
    page,
    request,
  }) => {
    const patientId = await createTestPatient("Appointments Home");
    const day = facilityDay(1);
    const [first, second] = await bookOn(
      request,
      practitioner,
      patientId,
      day,
      2,
    );
    const category = await ensureTokenCategory(request, "practitioner");
    const token = await generateToken(request, first.id, category.id);
    const tokenNumber = `${category.shorthand}-${String(token.number).padStart(3, "0")}`;
    await page.clock.install({ time: noonOn(day) });

    await openPatientHome(page, facilityId, patientId);

    await test.step("The Upcoming Appointment card shows the first of today's", async () => {
      await expect(
        page.getByRole("heading", {
          level: 5,
          name: "Upcoming Appointment",
          exact: true,
        }),
      ).toBeVisible();
      const card = page
        .getByRole("link")
        .filter({ hasText: practitioner.name });
      await expect(card).toHaveCount(1);
      await expect(card).toHaveAttribute(
        "href",
        `/facility/${facilityId}/patient/${patientId}/appointments/${first.id}`,
      );
      await expect(card).toContainText(
        `12:00 AM; ${format(parseISO(day), "dd/MM/yyyy")}`,
      );
      await expect(card.locator('[data-slot="badge"]')).toHaveText("Booked");
    });

    await test.step("The tokens panel counts and lists today's token", async () => {
      const heading = page.getByRole("heading", {
        level: 3,
        name: "Tokens",
        exact: true,
      });
      await expect(heading).toBeVisible();
      await expect(heading.locator("xpath=following-sibling::*[1]")).toHaveText(
        "1",
      );
      await expect(page.getByText(tokenNumber, { exact: true })).toBeVisible();
    });

    await test.step("View all appointments opens the Appointments tab", async () => {
      await page
        .getByRole("button", { name: "View all appointments (2)", exact: true })
        .click();
      await expect(
        page.getByRole("tab", { name: "Appointments", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      const rows = appointmentRows(listPanel(page, "Upcoming"));
      await expect(rows).toHaveCount(2);
      await expect(rows.nth(0)).toContainText("12:15 AM - 12:30 AM");
      await expect(rows.nth(1)).toContainText("12:00 AM - 12:15 AM");
      // Inside the facility, the rows don't repeat its name.
      await expect(rows.first()).not.toContainText(facilityName);
      await rows.nth(0).click();
      await expect(page).toHaveURL(new RegExp(`/appointments/${second.id}$`));
    });
  });

  test("Patient Home without appointments or tokens says so", async ({
    page,
  }) => {
    const patientId = await createTestPatient("No Tokens");
    await openPatientHome(page, facilityId, patientId);

    await test.step("The tokens panel counts none", async () => {
      const heading = page.getByRole("heading", {
        level: 3,
        name: "Tokens",
        exact: true,
      });
      await expect(heading.locator("xpath=following-sibling::*[1]")).toHaveText(
        "0",
      );
      await expect(
        page.getByText("No tokens available", { exact: true }),
      ).toBeVisible();
    });

    await test.step("There is no Upcoming Appointment card", async () => {
      await expect(
        page.getByRole("heading", { name: "Upcoming Appointment" }),
      ).toHaveCount(0);
    });
  });

  test("a role that can't update bookings sees today's appointment but no Appointments tab", async ({
    browser,
    request,
  }) => {
    // An Administrator lists bookings but cannot change them.
    const patient = await createSeededPatient();
    const day = facilityDay(1);
    await bookOn(request, practitioner, patient.id, day);
    const administrator = await createRoleUser({ role: "Administrator" });
    const { context, page } = await newSignedInPage(browser, administrator, {
      timezoneId: FACILITY_TIME_ZONE,
    });
    try {
      await test.step("Patient Home shows today's appointment", async () => {
        await page.clock.install({ time: noonOn(day) });
        await page.goto(patientHomePath(facilityId, patient));
        await expect(
          page.getByRole("heading", { level: 5, name: patient.name }),
        ).toBeVisible();
        await expect(
          page.getByRole("heading", { name: "Upcoming Appointment" }),
        ).toBeVisible();
        await expect(
          page.getByRole("link").filter({ hasText: practitioner.name }),
        ).toBeVisible();
      });

      await test.step("There is no Appointments tab or Schedule Appointment", async () => {
        // Nor an Encounters tab: an Administrator cannot list encounters.
        for (const tab of ["Appointments", "Encounters"]) {
          await expect(
            page.getByRole("tab", { name: tab, exact: true }),
          ).toHaveCount(0);
        }
        await expect(
          page.getByRole("button", { name: "S Schedule Appointment" }),
        ).toHaveCount(0);
      });
    } finally {
      await context.close();
    }
  });
});
