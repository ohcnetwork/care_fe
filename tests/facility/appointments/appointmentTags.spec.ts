import { expect, test } from "@playwright/test";

import {
  FACILITY_TIME_ZONE,
  appointmentStatus,
  appointmentTagsBar,
  createPractitioner,
  facilityDay,
  pickTag,
  readAppointment,
  readPatient,
} from "tests/helper/appointments";
import { openMultiFilter } from "tests/helper/multiFilter";
import { createTestPatient } from "tests/helper/patient";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import {
  bookAppointment,
  createAppointmentTagConfig,
  createSchedule,
  createTestAppointment,
  getSlots,
} from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Adding, changing and removing the tags of an appointment.
 * Docs: flows/scheduling/appointment/manage-appointment-tags.mdx.
 */

test.use({
  storageState: "tests/.auth/user.json",
  timezoneId: FACILITY_TIME_ZONE,
});

test("adds and removes an appointment tag", async ({ page, request }) => {
  const tag = await createAppointmentTagConfig(request);
  const practitioner = await createPractitioner();
  const { facilityId, appointment, path } = await createTestAppointment(
    request,
    {
      resourceId: practitioner.id,
      day: facilityDay(2),
      patientNamePrefix: "Appointment tags",
    },
  );
  await page.goto(path);
  await expect(appointmentStatus(page)).toHaveText("Booked");
  await expect(appointmentTagsBar(page)).toContainText("No tags assigned");

  await pickTag(
    page,
    page.getByRole("button", { name: "Add Tags", exact: true }),
    tag.display,
  );
  await expectToast(page, "Tags updated successfully");
  await expect(appointmentTagsBar(page)).toContainText(tag.display);
  await expect(appointmentTagsBar(page)).not.toContainText("No tags assigned");
  const manage = page.getByRole("button", { name: "Manage Tags", exact: true });
  await expect(manage).toBeVisible();

  await page.reload();
  await expect(appointmentTagsBar(page)).toContainText(tag.display);
  expect(
    (await readAppointment(request, facilityId, appointment.id)).tags.map(
      ({ id }) => id,
    ),
  ).toEqual([tag.id]);

  await test.step("Remove the tag", async () => {
    await manage.click();
    // A selected tag is listed first, under the selected tags.
    await page
      .getByRole("menuitemcheckbox", { name: tag.display, exact: true })
      .first()
      .click();
    await expectToast(page, "Tags updated successfully");
    await page.keyboard.press("Escape");
    await expect(appointmentTagsBar(page)).toContainText("No tags assigned");
    await expect(
      page.getByRole("button", { name: "Add Tags", exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(appointmentTagsBar(page)).toContainText("No tags assigned");
    expect(
      (await readAppointment(request, facilityId, appointment.id)).tags,
    ).toEqual([]);
  });
});

test("a tagged appointment is found with Filter by Tags", async ({
  page,
  request,
}) => {
  const facilityId = getFacilityId();
  const tag = await createAppointmentTagConfig(request);
  const practitioner = await createPractitioner();
  const day = facilityDay(2);
  const schedule = await createSchedule(request, {
    resourceId: practitioner.id,
    day,
  });
  const [slot] = await getSlots(request, schedule, day, {
    scheduleId: schedule.id,
  });
  const tagged = await createTestPatient("Tagged appointment");
  const untagged = await createTestPatient("Untagged appointment");
  await bookAppointment(request, slot.id, tagged, { tags: [tag.id] });
  await bookAppointment(request, slot.id, untagged);
  const taggedName = (await readPatient(request, tagged)).name;
  const untaggedName = (await readPatient(request, untagged)).name;

  await page.goto(
    `/facility/${facilityId}/appointments?practitioners=${practitioner.id}&date_from=${day}&date_to=${day}`,
  );
  const booked = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { level: 3 }) });
  await expect(booked).toHaveCount(2);

  await openMultiFilter(page, /^Tags$/);
  await page.getByPlaceholder("Search tags...").fill(tag.display);
  await page
    .getByRole("menuitemcheckbox", { name: tag.display, exact: true })
    .click();
  await page.keyboard.press("Escape");

  await expect(page).toHaveURL(new RegExp(`tags=${tag.id}`));
  await expect(booked).toHaveCount(1);
  await expect(
    page.getByRole("heading", { name: taggedName, level: 3 }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: untaggedName, level: 3 }),
  ).toHaveCount(0);
});

test("an Administrator sees Add Tags but cannot save a tag", async ({
  browser,
  request,
}) => {
  const tag = await createAppointmentTagConfig(request);
  const practitioner = await createPractitioner();
  const { facilityId, appointment, path } = await createTestAppointment(
    request,
    {
      resourceId: practitioner.id,
      day: facilityDay(2),
      patientNamePrefix: "Appointment tags denied",
    },
  );
  // Administrator holds Can list bookings and Can Read Tag Config, but not
  // Can update bookings.
  const administrator = await createRoleUser({ role: "Administrator" });
  const { context, page } = await newSignedInPage(browser, administrator);
  try {
    await page.goto(path);
    await expect(appointmentStatus(page)).toHaveText("Booked");
    await pickTag(
      page,
      page.getByRole("button", { name: "Add Tags", exact: true }),
      tag.display,
    );
    await expectToast(page, "You do not have permission to update bookings");
    await expect(appointmentTagsBar(page)).toContainText("No tags assigned");
    await page.reload();
    await expect(appointmentTagsBar(page)).toContainText("No tags assigned");
    expect(
      (await readAppointment(request, facilityId, appointment.id)).tags,
    ).toEqual([]);
  } finally {
    await context.close();
  }
});
