import { faker } from "@faker-js/faker";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { addMonths, format, parseISO } from "date-fns";

import {
  FACILITY_TIME_ZONE,
  createPractitioner,
  facilityDay,
  slotAllocated,
} from "tests/helper/appointments";
import { getFieldErrorMessage } from "tests/helper/error";
import { createTestPatient } from "tests/helper/patient";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import {
  cardDate,
  confirmRemovalDialog,
  exceptionCard,
  fillValidPeriod,
  openCalendarDay,
  practitionerSchedulePath,
  scheduleButton,
  showScheduleMonth,
  showScheduleTab,
  templateCard,
  validPeriodText,
} from "tests/helper/scheduleHome";
import {
  bookAppointment,
  createException,
  createSchedule,
  getSlots,
} from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Schedule exceptions: adding one (from the Exceptions tab or a calendar
 * day), the refusals, viewing them month by month, and removing one.
 * Docs: flows/scheduling/exception/create-schedule-exception.mdx,
 * view-schedule-exceptions.mdx, remove-schedule-exception.mdx.
 */

test.use({
  storageState: "tests/.auth/user.json",
  timezoneId: FACILITY_TIME_ZONE,
});

const NO_EXCEPTIONS = "No scheduled exceptions found";

/**
 * A new practitioner whose only template has four 15-minute slots
 * (09:00–10:00) on `day`, so its exceptions and slots are its own.
 */
async function practitionerWithSlots(request: APIRequestContext, day: string) {
  const practitioner = await createPractitioner();
  const schedule = await createSchedule(request, {
    resourceId: practitioner.id,
    day,
    start: "09:00",
    end: "10:00",
    slotMinutes: 15,
  });
  const resource = {
    resourceType: "practitioner" as const,
    resourceId: practitioner.id,
  };
  return {
    practitioner,
    schedule,
    resource,
    path: practitionerSchedulePath(schedule.facilityId, practitioner.username),
    /** The schedule's free slots on the day, as the booking sheet gets them. */
    slots: () => getSlots(request, resource, day, { scheduleId: schedule.id }),
  };
}

/** The Add Schedule Exceptions sheet. */
const exceptionSheet = (page: Page) =>
  page.getByRole("dialog", { name: "Add Schedule Exceptions", exact: true });

test("adds a full-day exception from a calendar day, and the day's slots go", async ({
  page,
  request,
}) => {
  const day = facilityDay(3);
  const fixture = await practitionerWithSlots(request, day);
  const reason = `Holiday leave ${faker.string.alphanumeric(6)}`;
  expect(await fixture.slots()).toHaveLength(4);
  await page.goto(fixture.path);

  const popup = await openCalendarDay(page, day);
  await popup
    .getByRole("button", { name: "Add Exception", exact: true })
    .click();

  const sheet = exceptionSheet(page);

  await test.step("The sheet starts on the chosen day", async () => {
    await expect(sheet).toBeVisible();
    await expect(page).toHaveURL(
      (url) =>
        url.searchParams.get("tab") === "exceptions" &&
        url.searchParams.get("valid_from") === day &&
        url.searchParams.get("valid_to") === day,
    );
    await expect(
      sheet.getByRole("button", { name: /^Valid Period/ }),
    ).toHaveText(validPeriodText(day, day));
  });

  await test.step("Full Day Unavailable blocks 00:00 to 23:59", async () => {
    await sheet.getByRole("textbox", { name: "Reason *" }).fill(reason);
    await sheet.getByRole("checkbox", { name: "Full Day Unavailable" }).check();
    await expect(sheet.getByRole("textbox", { name: "From *" })).toHaveValue(
      "00:00",
    );
    await expect(sheet.getByRole("textbox", { name: "From *" })).toBeDisabled();
    await expect(sheet.getByRole("textbox", { name: "To *" })).toHaveValue(
      "23:59",
    );
    await expect(sheet.getByRole("textbox", { name: "To *" })).toBeDisabled();
  });

  await sheet
    .getByRole("button", { name: "Confirm Unavailability", exact: true })
    .click();

  await expectToast(page, "Exception created successfully");
  await expect(sheet).toBeHidden();
  await expect(exceptionCard(page, reason)).toContainText(
    `12 AM - 11:59 PM on ${cardDate(day)}`,
  );

  await test.step("The day keeps its session but has no slots left", async () => {
    const reopened = await openCalendarDay(page, day);
    await expect(reopened).toContainText(`Exception: ${reason}`);
    await expect(reopened).toContainText("12 AM-11:59 PM");
    await expect(reopened).toContainText("4 slots 0 slots of 15 mins.");
    await page.keyboard.press("Escape");
    expect(await fixture.slots()).toHaveLength(0);
  });
});

test("checks the exception's times and dates before saving", async ({
  page,
  request,
}) => {
  const day = facilityDay(3);
  const fixture = await practitionerWithSlots(request, day);
  const reason = `Training ${faker.string.alphanumeric(6)}`;
  const sheet = exceptionSheet(page);
  const confirm = sheet.getByRole("button", {
    name: "Confirm Unavailability",
    exact: true,
  });
  const from = sheet.getByRole("textbox", { name: "From *" });
  const to = sheet.getByRole("textbox", { name: "To *" });
  await page.goto(fixture.path);
  await showScheduleTab(page, "Exceptions");
  await expect(page.getByText(NO_EXCEPTIONS, { exact: true })).toBeVisible();

  await test.step("Every field is required", async () => {
    await scheduleButton(page, "Add Exception").click();
    await confirm.click();
    await expect(
      getFieldErrorMessage(sheet.getByRole("textbox", { name: "Reason *" })),
    ).toHaveText("This field is required");
    await expect(
      getFieldErrorMessage(
        sheet.getByRole("button", { name: /^Valid Period/ }),
      ),
    ).toHaveText("This field is required");
    await expect(getFieldErrorMessage(from)).toHaveText("Required");
    await expect(getFieldErrorMessage(to)).toHaveText("Required");
  });

  await test.step("From must be before To", async () => {
    await sheet.getByRole("textbox", { name: "Reason *" }).fill(reason);
    await fillValidPeriod(page, sheet, day, day);
    await from.fill("11:00");
    await to.fill("10:00");
    await confirm.click();
    await expect(
      sheet.getByText("Start time must be before end time", { exact: true }),
    ).toBeVisible();
  });

  await test.step("Today, From must be later than now", async () => {
    await page.goto(
      `${fixture.path}?tab=exceptions&sheet=add_exception&valid_from=${facilityDay(0)}&valid_to=${facilityDay(0)}`,
    );
    await sheet.getByRole("textbox", { name: "Reason *" }).fill(reason);
    await from.fill("00:00");
    await to.fill("23:58");
    await confirm.click();
    await expect(
      sheet.getByText("Start time must be a future time", { exact: true }),
    ).toBeVisible();
  });

  await test.step("A past day is refused", async () => {
    await page.goto(
      `${fixture.path}?tab=exceptions&sheet=add_exception&valid_from=${facilityDay(-1)}&valid_to=${facilityDay(-1)}`,
    );
    await sheet.getByRole("textbox", { name: "Reason *" }).fill(reason);
    await sheet.getByRole("checkbox", { name: "Full Day Unavailable" }).check();
    await confirm.click();
    await expect(
      sheet.getByText("Schedule exception cannot be created for the past", {
        exact: true,
      }),
    ).toBeVisible();
  });

  await sheet.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText(NO_EXCEPTIONS, { exact: true })).toBeVisible();
  expect(await fixture.slots()).toHaveLength(4);
});

test("refuses an exception over a booked slot", async ({ page, request }) => {
  const day = facilityDay(3);
  const fixture = await practitionerWithSlots(request, day);
  const [slot] = await fixture.slots();
  await bookAppointment(
    request,
    slot.id,
    await createTestPatient("Exception booking"),
  );
  const sheet = exceptionSheet(page);

  await test.step("An exception over the booked slot is refused", async () => {
    await page.goto(
      `${fixture.path}?tab=exceptions&sheet=add_exception&valid_from=${day}&valid_to=${day}`,
    );
    await sheet
      .getByRole("textbox", { name: "Reason *" })
      .fill(`Meeting ${faker.string.alphanumeric(6)}`);
    // The booked slot starts at 09:00, inside the exception.
    await sheet.getByRole("textbox", { name: "From *" }).fill("08:00");
    await sheet.getByRole("textbox", { name: "To *" }).fill("09:30");
    await sheet
      .getByRole("button", { name: "Confirm Unavailability", exact: true })
      .click();
    await expectToast(page, "There are bookings during this exception");
    await expect(sheet).toBeVisible();
  });

  await test.step("No exception is added; the booking and the slots are untouched", async () => {
    await sheet.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByText(NO_EXCEPTIONS, { exact: true })).toBeVisible();
    expect(await slotAllocated(request, fixture.schedule, slot.id)).toBe(1);
    expect(await fixture.slots()).toHaveLength(4);
  });
});

test("removes an exception, and its slots come back", async ({
  page,
  request,
}) => {
  const day = facilityDay(3);
  const fixture = await practitionerWithSlots(request, day);
  const reason = `Department meeting ${faker.string.alphanumeric(6)}`;
  await createException(request, fixture.resource, {
    reason,
    validFrom: day,
    startTime: "09:30",
    endTime: "10:00",
  });
  expect(await fixture.slots()).toHaveLength(2);
  const card = exceptionCard(page, reason);

  await test.step("The Exceptions tab lists the exception", async () => {
    await page.goto(fixture.path);
    await showScheduleMonth(page, day);
    await showScheduleTab(page, "Exceptions");
    await expect(card).toContainText(`9:30 AM - 10 AM on ${cardDate(day)}`);
  });

  await test.step("Remove deletes it after confirming", async () => {
    await card.getByRole("button", { name: "Remove", exact: true }).click();
    const dialog = confirmRemovalDialog(page);
    await expect(dialog.getByRole("alert")).toContainText(
      "This will permanently remove the exception and cannot be undone",
    );
    await dialog.getByRole("button", { name: /^Delete/ }).click();
    await expectToast(page, "Exception deleted");
    await expect(card).toHaveCount(0);
    await expect(page.getByText(NO_EXCEPTIONS, { exact: true })).toBeVisible();
  });

  await test.step("Its slots come back", async () => {
    const popup = await openCalendarDay(page, day);
    await expect(popup).toContainText("4 slots of 15 mins.");
    await expect(popup).not.toContainText("Exception:");
    expect(await fixture.slots()).toHaveLength(4);
  });
});

test("lists only the exceptions of the month on the calendar", async ({
  page,
  request,
}) => {
  const practitioner = await createPractitioner();
  const resource = {
    resourceType: "practitioner" as const,
    resourceId: practitioner.id,
  };
  // Next month and the month after, both wholly in the future.
  const nextMonth = format(addMonths(parseISO(facilityDay(0)), 1), "yyyy-MM");
  const laterMonth = format(addMonths(parseISO(facilityDay(0)), 2), "yyyy-MM");
  const suffix = faker.string.alphanumeric(6);
  const oneDay = { reason: `Conference ${suffix}`, day: `${nextMonth}-05` };
  const severalDays = {
    reason: `Annual leave ${suffix}`,
    from: `${nextMonth}-10`,
    to: `${nextMonth}-12`,
  };
  const later = { reason: `Camp ${suffix}`, day: `${laterMonth}-05` };
  await createException(request, resource, {
    reason: oneDay.reason,
    validFrom: oneDay.day,
    startTime: "14:00",
    endTime: "16:00",
  });
  await createException(request, resource, {
    reason: severalDays.reason,
    validFrom: severalDays.from,
    validTo: severalDays.to,
  });
  await createException(request, resource, {
    reason: later.reason,
    validFrom: later.day,
  });

  await page.goto(
    `${practitionerSchedulePath(getFacilityId(), practitioner.username)}?tab=exceptions`,
  );

  await test.step("This month has none", async () => {
    await expect(page.getByText(NO_EXCEPTIONS, { exact: true })).toBeVisible();
  });

  await test.step("Next month lists its single-day and multi-day exceptions", async () => {
    await showScheduleMonth(page, oneDay.day);
    await expect(exceptionCard(page, oneDay.reason)).toContainText(
      `2 PM - 4 PM on ${cardDate(oneDay.day)}`,
    );
    await expect(exceptionCard(page, severalDays.reason)).toContainText(
      `12 AM - 11:59 PM from ${cardDate(severalDays.from)} to ${cardDate(severalDays.to)}`,
    );
    await expect(exceptionCard(page, later.reason)).toHaveCount(0);
    await expect(
      page.getByRole("listitem").filter({ hasText: suffix }),
    ).toHaveCount(2);
  });

  await test.step("The month after lists only its own", async () => {
    await showScheduleMonth(page, later.day);
    await expect(exceptionCard(page, later.reason)).toBeVisible();
    await expect(
      page.getByRole("listitem").filter({ hasText: suffix }),
    ).toHaveCount(1);
  });

  await test.step("A calendar day shows its exception", async () => {
    const popup = await openCalendarDay(page, later.day);
    await expect(popup).toContainText(`Exception: ${later.reason}`);
  });
});

test("a user without Can Create on Schedule sees the schedule but cannot change it", async ({
  browser,
  request,
}) => {
  const day = facilityDay(3);
  const fixture = await practitionerWithSlots(request, day);
  const reason = `Leave ${faker.string.alphanumeric(6)}`;
  await createException(request, fixture.resource, {
    reason,
    validFrom: day,
    startTime: "09:30",
    endTime: "10:00",
  });
  // Administrators can list schedules but not write them.
  const administrator = await createRoleUser({ role: "Administrator" });
  const { context, page } = await newSignedInPage(browser, administrator, {
    timezoneId: FACILITY_TIME_ZONE,
  });
  try {
    await test.step("The schedule shows without template or exception actions", async () => {
      await page.goto(fixture.path);
      await showScheduleMonth(page, day);
      const card = templateCard(page, fixture.schedule.name);
      await expect(card).toBeVisible();
      await expect(scheduleButton(page, "Create Template")).toHaveCount(0);
      await expect(
        card.getByRole("button", { name: "Edit Schedule Template" }),
      ).toHaveCount(0);
      await expect(
        card.getByRole("button", { name: "Manage Charges" }),
      ).toHaveCount(0);
      const popup = await openCalendarDay(page, day);
      await expect(
        popup.getByRole("button", { name: "Add Exception", exact: true }),
      ).toHaveCount(0);
      await page.keyboard.press("Escape");
    });

    await test.step("The Exceptions tab has no Add Exception", async () => {
      await showScheduleTab(page, "Exceptions");
      await expect(scheduleButton(page, "Add Exception")).toHaveCount(0);
    });

    await test.step("Remove shows for everyone; the backend refuses it", async () => {
      const exception = exceptionCard(page, reason);
      await exception
        .getByRole("button", { name: "Remove", exact: true })
        .click();
      await confirmRemovalDialog(page)
        .getByRole("button", { name: /^Delete/ })
        .click();
      await expectToast(page, "You do not have permission to update schedule");
      await page.reload();
      // The reload opens the calendar on the current month again.
      await showScheduleMonth(page, day);
      await expect(exception).toBeVisible();
    });
  } finally {
    await context.close();
  }
});
