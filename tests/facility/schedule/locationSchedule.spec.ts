import { faker } from "@faker-js/faker";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

import {
  FACILITY_TIME_ZONE,
  facilityDay,
  readPatient,
} from "tests/helper/appointments";
import { createLocation } from "tests/helper/locations";
import { createTestPatient } from "tests/helper/patient";
import {
  cardDate,
  fillCreateTemplateSheet,
  locationSchedulePath,
  openCalendarDay,
  serviceSchedulePath,
  showScheduleMonth,
  templateCard,
  templateLockIcon,
} from "tests/helper/scheduleHome";
import {
  bookAppointment,
  createHealthcareService,
  getSlots,
  type SchedulableResource,
} from "tests/helper/scheduling";
import { expectToast, getCardByTitle } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Schedules of a location and of a healthcare service: creating a template
 * on their schedule page, and finding the bookings on their Appointments
 * page. Docs: flows/scheduling/schedule/create-schedule-template.mdx,
 * view-schedule-templates.mdx, appointment/find-appointments.mdx.
 */

test.use({
  storageState: "tests/.auth/user.json",
  timezoneId: FACILITY_TIME_ZONE,
});

const SESSION = {
  start: "10:00",
  end: "11:00",
  slotMinutes: 20,
  patientsPerSlot: 2,
} as const;

/**
 * Creates a template with one session on `day` through the schedule page
 * that is open, and checks the request, the toast and the new card.
 */
async function createTemplateOnPage(
  page: Page,
  resource: SchedulableResource,
  day: string,
) {
  const suffix = faker.string.alphanumeric(8);
  const name = `Clinic hours ${suffix}`;
  const sessionTitle = `Morning clinic ${suffix}`;
  await expect(
    page.getByText("No schedule templates found for this month.", {
      exact: true,
    }),
  ).toBeVisible();

  const sheet = await fillCreateTemplateSheet(page, {
    name,
    from: day,
    to: day,
    session: { title: sessionTitle, ...SESSION },
  });
  await expect(
    sheet.getByText(
      "Allocating 3 slots in this session provides approximately 10 mins. for each patient.",
    ),
  ).toBeVisible();

  const created = page.waitForRequest(
    (request) =>
      request.method() === "POST" &&
      new URL(request.url()).pathname ===
        `/api/v1/facility/${getFacilityId()}/schedule/`,
  );
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  expect((await created).postDataJSON()).toMatchObject({
    name,
    resource_type: resource.resourceType,
    resource_id: resource.resourceId,
    is_public: false,
  });
  await expectToast(page, "Schedule template created successfully");
  await expect(sheet).toBeHidden();

  await showScheduleMonth(page, day);
  const card = templateCard(page, name);
  await expect(card).toContainText(
    "Scheduled for: Mon, Tue, Wed, Thu, Fri, Sat, Sun",
  );
  const session = card.getByRole("listitem");
  await expect(session).toContainText(sessionTitle);
  await expect(session).toContainText("Appointment|3 slots of 20 mins.");
  await expect(session).toContainText("10 AM - 11 AM");
  await expect(card).toContainText(
    `Valid from ${cardDate(day)} till ${cardDate(day)}`,
  );
  await expect(templateLockIcon(card)).toBeVisible();

  const popup = await openCalendarDay(page, day);
  await expect(popup.getByRole("heading", { name, level: 3 })).toBeVisible();
  await expect(popup).toContainText("3 slots of 20 mins.");
  await page.keyboard.press("Escape");
  return { name };
}

/** Books a new patient on the resource's first slot of the day. */
async function bookFirstSlot(
  request: APIRequestContext,
  resource: SchedulableResource,
  day: string,
) {
  const slots = await getSlots(request, resource, day);
  expect(slots).toHaveLength(3);
  const patientId = await createTestPatient("Resource booking");
  const appointment = await bookAppointment(request, slots[0].id, patientId);
  return {
    appointment,
    patientName: (await readPatient(request, patientId)).name,
  };
}

test("creates a location's schedule template, and its booking shows on the location's appointments", async ({
  page,
  request,
}) => {
  const facilityId = getFacilityId();
  const day = facilityDay(2);
  const location = await createLocation(request, facilityId, {
    name: `Consultation room ${faker.string.alphanumeric(8)}`,
  });
  const resource: SchedulableResource = {
    resourceType: "location",
    resourceId: location.id,
  };

  await test.step("Create a template on the location's schedule", async () => {
    await page.goto(locationSchedulePath(facilityId, location.id));
    await createTemplateOnPage(page, resource, day);
  });

  const { appointment, patientName } = await bookFirstSlot(
    request,
    resource,
    day,
  );

  await test.step("The booking opens from the location's appointments", async () => {
    await page.goto(
      `/facility/${facilityId}/locations/${location.id}/appointments?date_from=${day}&date_to=${day}`,
    );
    // A location's page has no Practitioners filter.
    await expect(
      page.getByRole("combobox", { name: "Select Practitioners" }),
    ).toHaveCount(0);
    await page.getByRole("heading", { name: patientName, level: 3 }).click();
    await expect(page).toHaveURL(
      `/facility/${facilityId}/locations/${location.id}/appointments/${appointment.id}`,
    );
    await expect(getCardByTitle(page, /^Location$/)).toContainText(
      location.name,
    );
  });
});

test("creates a healthcare service's schedule template, and its booking shows on the service's appointments", async ({
  page,
  request,
}) => {
  const facilityId = getFacilityId();
  const day = facilityDay(2);
  const service = await createHealthcareService(request, facilityId, {
    name: `Physiotherapy ${faker.string.alphanumeric(8)}`,
  });
  const resource: SchedulableResource = {
    resourceType: "healthcare_service",
    resourceId: service.id,
  };

  await test.step("Create a template on the service's schedule", async () => {
    await page.goto(serviceSchedulePath(facilityId, service.id));
    await createTemplateOnPage(page, resource, day);
  });

  const { appointment, patientName } = await bookFirstSlot(
    request,
    resource,
    day,
  );

  await test.step("The booking opens from the service's appointments", async () => {
    await page.goto(
      `/facility/${facilityId}/services/${service.id}/appointments?date_from=${day}&date_to=${day}`,
    );
    await page.getByRole("heading", { name: patientName, level: 3 }).click();
    await expect(page).toHaveURL(
      `/facility/${facilityId}/services/${service.id}/appointments/${appointment.id}`,
    );
    await expect(getCardByTitle(page, /^Healthcare Service$/)).toContainText(
      service.name,
    );
  });
});
