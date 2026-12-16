import { faker } from "@faker-js/faker";
import { expect, test, type APIRequestContext } from "@playwright/test";

import {
  FACILITY_TIME_ZONE,
  createPractitioner,
  facilityDay,
  readPatient,
  slotAllocated,
} from "tests/helper/appointments";
import { createTestPatient } from "tests/helper/patient";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import {
  cardDate,
  closeEditTemplateSheet,
  confirmRemovalDialog,
  editTemplateSheet,
  exceptionCard,
  fillSession,
  fillValidPeriod,
  openCalendarDay,
  openEditTemplateSheet,
  practitionerSchedulePath,
  scheduleButton,
  sessionDeleteButton,
  showScheduleMonth,
  showScheduleTab,
  templateCard,
  templateLockIcon,
  validPeriodText,
} from "tests/helper/scheduleHome";
import {
  bookAppointment,
  createException,
  createSchedule,
  getSlots,
  type CreateScheduleOptions,
} from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";

/**
 * A schedule template after it is created: viewing it on the calendar,
 * editing it, adding and removing sessions, and deleting it.
 * Docs: flows/scheduling/schedule/view-schedule-templates.mdx,
 * edit-schedule-template.mdx, add-or-remove-schedule-session.mdx,
 * delete-schedule-template.mdx.
 */

test.use({
  storageState: "tests/.auth/user.json",
  timezoneId: FACILITY_TIME_ZONE,
});

/**
 * A new practitioner with one template (one session, 09:00–10:00 in 15
 * minute slots, every day) from tomorrow to three days from now, so the
 * practitioner's month has no other template or exception.
 */
async function practitionerTemplate(
  request: APIRequestContext,
  options: CreateScheduleOptions = {},
) {
  const practitioner = await createPractitioner();
  const sessionName = `Morning OP ${faker.string.alphanumeric(6)}`;
  const schedule = await createSchedule(request, {
    resourceId: practitioner.id,
    day: facilityDay(1),
    until: facilityDay(3),
    start: "09:00",
    end: "10:00",
    name: `OP ${faker.string.alphanumeric(8)}`,
    sessionName,
    ...options,
  });
  return {
    practitioner,
    schedule,
    sessionName,
    path: practitionerSchedulePath(schedule.facilityId, practitioner.username),
  };
}

/** Books a new patient on the first slot of the schedule on `day`. */
async function bookOn(
  request: APIRequestContext,
  schedule: Awaited<ReturnType<typeof createSchedule>>,
  day: string,
) {
  const [slot] = await getSlots(request, schedule, day, {
    scheduleId: schedule.id,
  });
  const patientId = await createTestPatient("Schedule booking");
  await bookAppointment(request, slot.id, patientId);
  return { slot, patientId };
}

async function readSchedule(
  request: APIRequestContext,
  facilityId: string,
  scheduleId: string,
) {
  const response = await request.get(
    `${apiBaseUrl()}/api/v1/facility/${facilityId}/schedule/${scheduleId}/`,
    { headers: adminApiHeaders() },
  );
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()) as {
    name: string;
    is_public: boolean;
    valid_from: string;
    valid_to: string;
  };
}

test("a template card shows its weekdays, sessions, period and the lock of a private template", async ({
  page,
  request,
}) => {
  const { schedule, sessionName, path } = await practitionerTemplate(request, {
    daysOfWeek: [0, 2, 4],
    start: "14:00",
    end: "16:00",
    slotMinutes: 20,
  });
  const card = templateCard(page, schedule.name);

  await test.step("The card shows the weekdays, the period and the session", async () => {
    await page.goto(path);
    await showScheduleMonth(page, schedule.day);
    await expect(card).toContainText("Scheduled for: Mon, Wed, Fri");
    await expect(card).toContainText(
      `Valid from ${cardDate(facilityDay(1))} till ${cardDate(facilityDay(3))}`,
    );
    const session = card.getByRole("listitem");
    await expect(session).toHaveCount(1);
    await expect(session).toContainText(sessionName);
    await expect(session).toContainText("Appointment|6 slots of 20 mins.");
    await expect(session).toContainText("2 PM - 4 PM");
  });

  await test.step("The lock says the template is private", async () => {
    await templateLockIcon(card).hover();
    await expect(page.locator('[data-slot="tooltip-content"]')).toHaveText(
      "This schedule is private",
    );
  });
});

test("renames a template and makes it public, which removes its lock", async ({
  page,
  request,
}) => {
  const { schedule, path } = await practitionerTemplate(request);
  const newName = `Renamed OP ${faker.string.alphanumeric(8)}`;
  await page.goto(path);
  await showScheduleMonth(page, schedule.day);
  await expect(
    templateLockIcon(templateCard(page, schedule.name)),
  ).toBeVisible();

  const sheet = await openEditTemplateSheet(page, schedule.name);
  const save = sheet.getByRole("button", { name: "Save", exact: true });
  const isPublic = sheet.getByRole("checkbox", {
    name: "Make the template public",
  });

  await test.step("The sheet starts with the saved template", async () => {
    await expect(
      sheet.getByRole("button", { name: /^Valid Period/ }),
    ).toHaveText(validPeriodText(facilityDay(1), facilityDay(3)));
    await expect(isPublic).not.toBeChecked();
    // Nothing to save until something changes.
    await expect(save).toBeDisabled();
  });

  await sheet.getByRole("textbox", { name: "Template Name *" }).fill(newName);
  await isPublic.check();
  await save.click();

  await expectToast(page, "Schedule template updated successfully");
  // The sheet stays open; the cards behind it are hidden until it closes.
  await closeEditTemplateSheet(page);
  const card = templateCard(page, newName);
  await expect(card).toBeVisible();
  await expect(templateCard(page, schedule.name)).toHaveCount(0);
  await expect(templateLockIcon(card)).toHaveCount(0);

  await page.reload();
  await showScheduleMonth(page, schedule.day);
  await expect(templateCard(page, newName)).toBeVisible();
  await expect(templateLockIcon(templateCard(page, newName))).toHaveCount(0);
  const saved = await readSchedule(request, schedule.facilityId, schedule.id);
  expect(saved.name).toBe(newName);
  expect(saved.is_public).toBe(true);

  await test.step("Making it private again warns about self-service booking", async () => {
    const reopened = await openEditTemplateSheet(page, newName);
    const checkbox = reopened.getByRole("checkbox", {
      name: "Make the template public",
    });
    await expect(checkbox).toBeChecked();
    await checkbox.uncheck();
    await expect(
      reopened.getByText(
        "Existing appointments will not be affected. This will only prevent patients from booking new appointments through self-service.",
      ),
    ).toBeVisible();
  });
});

test("refuses a new period that leaves out a booked slot", async ({
  page,
  request,
}) => {
  const { schedule, path } = await practitionerTemplate(request, {
    until: facilityDay(5),
  });
  await bookOn(request, schedule, facilityDay(3));

  await test.step("A period that ends before the booked day is refused", async () => {
    await page.goto(path);
    await showScheduleMonth(page, schedule.day);
    const sheet = await openEditTemplateSheet(page, schedule.name);
    await fillValidPeriod(page, sheet, facilityDay(1), facilityDay(2));
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await expectToast(
      page,
      "Cannot modify schedule validity as it would exclude some allocated slots. Old range has 1 allocated slots while new range has 0 allocated slots.",
    );
    await closeEditTemplateSheet(page);
  });

  await test.step("After a reload the template keeps its period", async () => {
    await page.reload();
    await showScheduleMonth(page, schedule.day);
    await expect(templateCard(page, schedule.name)).toContainText(
      `till ${cardDate(facilityDay(5))}`,
    );
    expect(
      (await readSchedule(request, schedule.facilityId, schedule.id)).valid_to,
    ).toContain(facilityDay(5));
  });
});

// Expected: renaming a template whose period is unchanged saves, even with a
// booking on its last day. Actual: "Cannot modify schedule validity as it
// would exclude some allocated slots. Old range has 1 allocated slots while
// new range has 0 allocated slots." The sheet sends valid_to as a date
// (src/pages/Scheduling/components/EditScheduleTemplateSheet.tsx:280-281),
// which the backend reads as 00:00 of the last day, so the last day's
// bookings fall outside the "new" range.
test.fixme("renaming a template keeps a booking on its last day", async ({
  page,
  request,
}) => {
  const { schedule, path } = await practitionerTemplate(request);
  await bookOn(request, schedule, facilityDay(3));
  const newName = `Renamed OP ${faker.string.alphanumeric(8)}`;
  await page.goto(path);
  await showScheduleMonth(page, schedule.day);

  const sheet = await openEditTemplateSheet(page, schedule.name);
  await sheet.getByRole("textbox", { name: "Template Name *" }).fill(newName);
  await sheet.getByRole("button", { name: "Save", exact: true }).click();

  await expectToast(page, "Schedule template updated successfully");
  await expect(templateCard(page, newName)).toBeVisible();
});

test("adds a session, then removes sessions until none is left", async ({
  page,
  request,
}) => {
  const {
    schedule,
    sessionName: morning,
    path,
  } = await practitionerTemplate(request);
  const sessionName = `Evening OP ${faker.string.alphanumeric(6)}`;
  await page.goto(path);
  await showScheduleMonth(page, schedule.day);
  const sheet = await openEditTemplateSheet(page, schedule.name);
  const card = templateCard(page, schedule.name);

  await test.step("Add an evening session on Mondays and Wednesdays", async () => {
    await sheet.getByRole("button", { name: "Add another session" }).click();
    await fillSession(sheet, {
      title: sessionName,
      start: "14:00",
      end: "15:00",
      slotMinutes: 30,
      patientsPerSlot: 3,
    });
    await expect(
      sheet.getByText(
        "Allocating 2 slots in this session provides approximately 10 mins. for each patient.",
      ),
    ).toBeVisible();
    await sheet.getByRole("button", { name: "Monday", exact: true }).click();
    await sheet.getByRole("button", { name: "Wednesday", exact: true }).click();
    await sheet.getByRole("button", { name: "Create", exact: true }).click();

    await expectToast(page, "Availability created successfully");
    await expect(
      sheet.getByRole("textbox", { name: "Session Title *" }),
    ).toHaveCount(0);
    await expect(sheet.getByText(sessionName, { exact: true })).toBeVisible();
    await expect(sheet).toContainText(
      /Slot Configuration\s*30\s*minutes\s*×\s*3\s*Patients\s*≈ 10 min per patient/,
    );
    await expect(sheet).toContainText(
      /Session Capacity\s*2\s*Slots\s*×\s*3\s*Patients\s*= 6 Total Patients/,
    );
    await closeEditTemplateSheet(page);
    const evening = card.getByRole("listitem").filter({ hasText: sessionName });
    await expect(evening).toContainText("Appointment|2 slots of 30 mins.");
    await expect(evening).toContainText("2 PM - 3 PM");
    await expect(card.getByRole("listitem")).toHaveCount(2);
    await openEditTemplateSheet(page, schedule.name);
  });

  await test.step("Remove the evening session", async () => {
    await sessionDeleteButton(sheet, sessionName).click();
    const dialog = confirmRemovalDialog(page);
    await expect(dialog.getByRole("alert")).toContainText(
      "This will permanently remove the session and cannot be undone",
    );
    await dialog.getByRole("button", { name: /^Delete/ }).click();

    await expectToast(page, "Schedule availability deleted successfully");
    await expect(sheet.getByText(sessionName, { exact: true })).toHaveCount(0);
    await expect(sheet.getByText(morning, { exact: true })).toBeVisible();
  });

  await test.step("Remove the last session", async () => {
    await sessionDeleteButton(sheet, morning).click();
    await confirmRemovalDialog(page)
      .getByRole("button", { name: /^Delete/ })
      .click();
    await expect(sheet.getByText("No availabilities yet")).toBeVisible();
    await closeEditTemplateSheet(page);
    await expect(card).toBeVisible();
    await expect(card.getByRole("listitem")).toHaveCount(0);
  });
});

test("refuses a session that overlaps another and removing a session with future bookings", async ({
  page,
  request,
}) => {
  const { schedule, sessionName, path } = await practitionerTemplate(request);
  const touchingSession = `Touching session ${faker.string.alphanumeric(6)}`;
  await page.goto(path);
  await showScheduleMonth(page, schedule.day);
  const sheet = await openEditTemplateSheet(page, schedule.name);

  await test.step("A session that starts when another ends overlaps it", async () => {
    await sheet.getByRole("button", { name: "Add another session" }).click();
    await fillSession(sheet, {
      title: touchingSession,
      start: "10:00",
      end: "11:00",
      slotMinutes: 15,
      patientsPerSlot: 2,
    });
    await sheet.getByRole("button", { name: "Monday", exact: true }).click();
    await sheet.getByRole("button", { name: "Create", exact: true }).click();

    await expectToast(
      page,
      "Value error, Availability time ranges are overlapping",
    );
    // The new session form stays open with its values.
    await expect(
      sheet.getByRole("textbox", { name: "Session Title *" }),
    ).toHaveValue(touchingSession);
    await sheet.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(
      sheet.getByRole("textbox", { name: "Session Title *" }),
    ).toHaveCount(0);
    await expect(sheet.getByText(touchingSession)).toHaveCount(0);
  });

  await test.step("A session with a future booking stays", async () => {
    await bookOn(request, schedule, facilityDay(2));
    await sessionDeleteButton(sheet, sessionName).click();
    await confirmRemovalDialog(page)
      .getByRole("button", { name: /^Delete/ })
      .click();

    await expectToast(
      page,
      "Cannot delete availability as there are future bookings associated with it",
    );
    // The sheet stays open after a reload: its template is in the URL.
    await page.reload();
    // The reload opens the calendar on the current month again, and the
    // sheet shows only while its template's card is listed.
    await showScheduleMonth(page, schedule.day);
    await expect(
      editTemplateSheet(page).getByText(sessionName, { exact: true }),
    ).toBeVisible();
  });
});

test("deletes a template and keeps the practitioner's exceptions", async ({
  page,
  request,
}) => {
  const { schedule, practitioner, path } = await practitionerTemplate(request);
  const reason = `Conference ${faker.string.alphanumeric(6)}`;
  await createException(
    request,
    { resourceType: "practitioner", resourceId: practitioner.id },
    { reason, validFrom: facilityDay(1), startTime: "12:00", endTime: "13:00" },
  );

  await test.step("Delete removes the template after confirming", async () => {
    await page.goto(path);
    await showScheduleMonth(page, schedule.day);
    const sheet = await openEditTemplateSheet(page, schedule.name);
    await sheet.getByRole("button", { name: "Delete", exact: true }).click();
    const dialog = confirmRemovalDialog(page);
    await expect(dialog.getByRole("alert")).toContainText(
      "This will permanently remove the scheduled template and cannot be undone",
    );
    await dialog.getByRole("button", { name: /^Delete/ }).click();
    await expectToast(page, "Template has been deleted");
    // The sheet belongs to the card, so it goes with the template.
    await expect(sheet).toBeHidden();
    await expect(templateCard(page, schedule.name)).toHaveCount(0);
    await expect(
      page.getByText("No schedule templates found for this month.", {
        exact: true,
      }),
    ).toBeVisible();
  });

  await test.step("The practitioner's exception stays", async () => {
    await showScheduleTab(page, "Exceptions");
    await expect(exceptionCard(page, reason)).toContainText(
      `12 PM - 1 PM on ${cardDate(facilityDay(1))}`,
    );
  });
});

test("refuses to delete a template with future bookings", async ({
  page,
  request,
}) => {
  const { schedule, path } = await practitionerTemplate(request);
  await bookOn(request, schedule, facilityDay(2));

  await test.step("Deleting the template is refused", async () => {
    await page.goto(path);
    await showScheduleMonth(page, schedule.day);
    const sheet = await openEditTemplateSheet(page, schedule.name);
    await sheet.getByRole("button", { name: "Delete", exact: true }).click();
    await confirmRemovalDialog(page)
      .getByRole("button", { name: /^Delete/ })
      .click();
    await expectToast(
      page,
      "Cannot delete schedule as there are future bookings associated with it",
    );
    await closeEditTemplateSheet(page);
  });

  await test.step("After a reload the template is still listed", async () => {
    await page.reload();
    await showScheduleMonth(page, schedule.day);
    await expect(templateCard(page, schedule.name)).toBeVisible();
  });
});

test("a calendar day shows its sessions and exceptions, and links to its appointments", async ({
  page,
  request,
}) => {
  const day = facilityDay(2);
  const { schedule, sessionName, practitioner, path } =
    await practitionerTemplate(request, { day, until: day });
  const reason = `Ward round ${faker.string.alphanumeric(6)}`;
  const first = await bookOn(request, schedule, day);
  const second = await createTestPatient("Schedule booking");
  await bookAppointment(request, first.slot.id, second);
  // The exception takes the last two of the four slots.
  await createException(
    request,
    { resourceType: "practitioner", resourceId: practitioner.id },
    { reason, validFrom: day, startTime: "09:30", endTime: "10:00" },
  );

  const popup =
    await test.step("The day shows its session and exception", async () => {
      await page.goto(path);
      const dayPopup = await openCalendarDay(page, day);
      await expect(
        dayPopup.getByRole("heading", { name: schedule.name, level: 3 }),
      ).toBeVisible();
      await expect(dayPopup.getByRole("heading", { level: 4 })).toHaveText(
        sessionName,
      );
      await expect(dayPopup).toContainText("Appointment|9 AM - 10 AM");
      await expect(dayPopup).toContainText("4 slots 2 slots of 15 mins.");
      await expect(dayPopup).toContainText(`Exception: ${reason}`);
      await expect(dayPopup).toContainText("9:30 AM-10 AM");
      await expect(
        dayPopup.getByRole("button", { name: "Add Exception", exact: true }),
      ).toBeVisible();
      return dayPopup;
    });

  await test.step("The appointments link lists the day's bookings", async () => {
    await popup
      .getByRole("link", { name: "View 2 scheduled appointments" })
      .click();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === `/facility/${schedule.facilityId}/appointments` &&
        url.searchParams.get("practitioners") === practitioner.id &&
        url.searchParams.get("date_from") === day &&
        url.searchParams.get("date_to") === day,
    );
    for (const patientId of [first.patientId, second]) {
      await expect(
        page.getByRole("heading", {
          name: (await readPatient(request, patientId)).name,
          level: 3,
        }),
      ).toBeVisible();
    }
    expect(await slotAllocated(request, schedule, first.slot.id)).toBe(2);
  });
});

test("a past day offers no exception, and a day without sessions lists none", async ({
  page,
  request,
}) => {
  const day = facilityDay(2);
  const { schedule, path } = await practitionerTemplate(request, {
    day,
    until: day,
  });

  await test.step("A past day offers no exception", async () => {
    await page.goto(path);
    const past = await openCalendarDay(page, facilityDay(-1));
    await expect(
      past.getByRole("button", { name: "Add Exception", exact: true }),
    ).toHaveCount(0);
    await expect(past.getByRole("heading")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(past).toBeHidden();
  });

  await test.step("A day without sessions lists none", async () => {
    const empty = await openCalendarDay(page, facilityDay(3));
    await expect(
      empty.getByRole("button", { name: "Add Exception", exact: true }),
    ).toBeVisible();
    await expect(
      empty.getByRole("heading", { name: schedule.name }),
    ).toHaveCount(0);
    await expect(scheduleButton(page, "Create Template")).toBeVisible();
  });
});
