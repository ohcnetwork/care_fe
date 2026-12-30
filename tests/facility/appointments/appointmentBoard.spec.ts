import { faker } from "@faker-js/faker";
import { format, parseISO } from "date-fns";
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "tests/test";

import type { AppointmentStatus } from "@/types/scheduling/schedule";
import type { TokenRead } from "@/types/tokens/token/token";

import {
  FACILITY_TIME_ZONE,
  appointmentStatus,
  createPractitioner,
  facilityDay,
  noteCard,
  quickAction,
  readPatient,
  scheduleInformation,
} from "tests/helper/appointments";
import { createTestPatient } from "tests/helper/patient";
import { createIdentifierConfig } from "tests/helper/patientSeed";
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
import { expectToast, getCardByTitle } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * The Appointments page of the facility: the board and the list, their
 * filters, and opening an appointment from them.
 * Docs: flows/scheduling/appointment/find-appointments.mdx.
 */

test.use({
  storageState: "tests/.auth/user.json",
  timezoneId: FACILITY_TIME_ZONE,
});

/**
 * A new practitioner with one 15-minute slot (10 places) on `day`, and a
 * booking function for new patients on it. A practitioner of their own
 * keeps the board free of other tests' appointments.
 */
async function practitionerDay(request: APIRequestContext, day: string) {
  const practitioner = await createPractitioner();
  const schedule = await createSchedule(request, {
    resourceId: practitioner.id,
    day,
    start: "10:00",
    end: "10:15",
  });
  const [slot] = await getSlots(request, schedule, day, {
    scheduleId: schedule.id,
  });
  const facilityId = schedule.facilityId;
  return {
    practitioner,
    facilityId,
    /** The facility's Appointments page for the practitioner and the day. */
    boardPath: `/facility/${facilityId}/appointments?practitioners=${practitioner.id}&date_from=${day}&date_to=${day}`,
    /** Books a new patient, then sets the appointment's status. */
    async book(status: `${AppointmentStatus}` = "booked") {
      const patientId = await createTestPatient("Board");
      const appointment = await bookAppointment(request, slot.id, patientId);
      if (status !== "booked") {
        await setAppointmentStatus(request, appointment.id, status);
      }
      return {
        patientId,
        appointment,
        name: (await readPatient(request, patientId)).name,
        path: `/facility/${facilityId}/patient/${patientId}/appointments/${appointment.id}`,
      };
    },
  };
}

/**
 * A column of the board, by its heading. A column is the nearest block
 * around the heading that holds its cards or its empty state.
 */
const boardColumn = (page: Page, name: string) =>
  page
    .getByRole("heading", { level: 2, name, exact: true })
    .locator(
      "xpath=ancestor::div[descendant::ul or descendant::p[normalize-space()='No appointments found']][1]",
    );

/** The number next to a column heading. */
const columnCount = (column: Locator) => column.getByText(/^\d+$/);

/** A card of the board, by the patient's name. */
const boardCard = (column: Locator, patientName: string) =>
  column
    .getByRole("listitem")
    .filter({ has: column.page().getByRole("heading", { name: patientName }) });

/** The token number as the app prints it, e.g. "GEN-001". */
const tokenNumber = (token: TokenRead) =>
  `${token.category.shorthand}-${String(token.number).padStart(3, "0")}`;

const BOARD_COLUMNS = [
  "Booked",
  "Checked-In",
  "In-Consultation",
  "Fulfilled",
  "Non Fulfilled",
] as const;

test("the board and the list place each appointment by its status", async ({
  page,
  request,
}) => {
  const day = facilityDay(2);
  const fixture = await practitionerDay(request, day);
  const booked = await fixture.book();
  const checkedIn = await fixture.book("checked_in");
  const inConsultation = await fixture.book("in_consultation");
  const fulfilled = await fixture.book("fulfilled");
  const cancelled = await fixture.book("cancelled");
  const noShow = await fixture.book("noshow");
  const token = await generateToken(
    request,
    booked.appointment.id,
    (await ensureTokenCategory(request, "practitioner")).id,
  );
  const identifier = await createIdentifierConfig();
  const identifierValue = faker.string.alphanumeric(10);
  await apiRequest(`/api/v1/patient/${booked.patientId}/update_identifier/`, {
    body: { config: identifier.id, value: identifierValue },
  });
  const officialIdentifier = `${identifier.config.display}:${identifierValue}`;

  await page.goto(fixture.boardPath);

  await test.step("Each column holds the appointments of its status", async () => {
    for (const [column, appointment] of [
      ["Booked", booked],
      ["Checked-In", checkedIn],
      ["In-Consultation", inConsultation],
      ["Fulfilled", fulfilled],
    ] as const) {
      const cards = boardColumn(page, column);
      await expect(columnCount(cards)).toHaveText("1");
      await expect(cards.getByRole("listitem")).toHaveCount(1);
      await expect(boardCard(cards, appointment.name)).toContainText(
        `${format(parseISO(day), "EEE, dd MMM yyyy")}, 10:00`,
      );
      // One status per column: no status filter.
      await expect(cards.getByRole("button")).toHaveCount(0);
    }
    const bookedCard = boardCard(boardColumn(page, "Booked"), booked.name);
    await expect(bookedCard).toContainText(`Token${tokenNumber(token)}`);
    await expect(bookedCard).toContainText(officialIdentifier);
    await expect(
      boardCard(boardColumn(page, "Checked-In"), checkedIn.name),
    ).not.toContainText("Token");
  });

  const nonFulfilled = boardColumn(page, "Non Fulfilled");

  await test.step("Non Fulfilled holds the cancelled and no-show appointments with their status", async () => {
    await expect(columnCount(nonFulfilled)).toHaveText("2");
    await expect(boardCard(nonFulfilled, cancelled.name)).toContainText(
      "Cancelled",
    );
    await expect(boardCard(nonFulfilled, noShow.name)).toContainText("No-show");
  });

  await test.step("Its status filter narrows it to No-show", async () => {
    await nonFulfilled.getByRole("button").click();
    const statuses = page.getByRole("listbox", { name: "Suggestions" });
    await expect(statuses.getByRole("option")).toHaveText([
      "Cancelled",
      "Entered in Error",
      "Rescheduled",
      "No-show",
    ]);
    await statuses.getByRole("option", { name: "No-show" }).click();
    await page.keyboard.press("Escape");
    await expect(nonFulfilled.getByRole("listitem")).toHaveCount(1);
    await expect(boardCard(nonFulfilled, noShow.name)).toBeVisible();
    await expect(columnCount(nonFulfilled)).toHaveText("1");
  });

  await test.step("The list shows the Booked tab first, with its columns", async () => {
    await page.getByRole("tab", { name: "List", exact: true }).click();
    await expect(
      page.getByRole("tab", { name: "Booked", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("columnheader")).toHaveText([
      "Patient",
      "Practitioner",
      "Current Status",
      "Token No.",
    ]);
    const rows = page.getByRole("rowgroup").last().getByRole("row");
    await expect(rows).toHaveCount(1);
    await expect(rows.getByRole("cell")).toHaveText([
      new RegExp(`^${booked.name}.*${officialIdentifier}$`),
      fixture.practitioner.name,
      "Booked",
      tokenNumber(token),
    ]);
  });

  await test.step("The Non Fulfilled tab lists both, without tokens", async () => {
    await page.getByRole("tab", { name: "Non Fulfilled", exact: true }).click();
    const rows = page.getByRole("rowgroup").last().getByRole("row");
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: cancelled.name })).toContainText(
      "Cancelled--",
    );
    await expect(rows.filter({ hasText: noShow.name })).toContainText(
      "No-show--",
    );

    await rows.filter({ hasText: noShow.name }).click();
    await expect(page).toHaveURL(noShow.path);
    await expect(appointmentStatus(page)).toHaveText("No-show");
  });
});

test("Scan narrows the board to one patient, and a patient without appointments gets the empty state", async ({
  page,
  request,
}) => {
  const day = facilityDay(2);
  const fixture = await practitionerDay(request, day);
  const first = await fixture.book();
  const second = await fixture.book();
  const withoutAppointments = await createTestPatient("Board none");
  const booked = boardColumn(page, "Booked");
  await page.goto(fixture.boardPath);
  await expect(booked.getByRole("listitem")).toHaveCount(2);

  /** Enters a patient's ID in the Scan dialog, as when the camera is unusable. */
  async function scanPatient(patientId: string) {
    await page.getByRole("button", { name: "Scan Patient QR Code" }).click();
    const dialog = page.getByRole("dialog", { name: "Scan Patient QR Code" });
    await dialog
      .getByRole("textbox", { name: "Enter the Patient ID" })
      .fill(patientId);
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`[?&]patient=${patientId}(&|$)`));
  }

  await test.step("The scanned patient's appointment is the only one left", async () => {
    await scanPatient(first.patientId);
    await expectToast(page, "Patient details scanned successfully");
    await expect(page.getByText("Scanned Patient")).toBeVisible();
    await expect(booked.getByRole("listitem")).toHaveCount(1);
    await expect(boardCard(booked, first.name)).toBeVisible();
    await expect(boardCard(booked, second.name)).toHaveCount(0);
  });

  await test.step("A patient without appointments empties the board and the list", async () => {
    await scanPatient(withoutAppointments);
    for (const column of BOARD_COLUMNS) {
      await expect(columnCount(boardColumn(page, column))).toHaveText("0");
    }
    await expect(
      page.getByText("No appointments found", { exact: true }),
    ).toHaveCount(BOARD_COLUMNS.length);

    await page.getByRole("tab", { name: "List", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "No appointments found", level: 3 }),
    ).toBeVisible();
    await expect(
      page.getByText("Try adjusting your filters or create a new appointment"),
    ).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
  });
});

test("a card opens Appointment Details with its schedule, resource, note and quick actions", async ({
  page,
  request,
}) => {
  const day = facilityDay(2);
  const fixture = await practitionerDay(request, day);
  const booked = await fixture.book();

  await test.step("Open the booked card from the board", async () => {
    await page.goto(fixture.boardPath);
    await boardCard(boardColumn(page, "Booked"), booked.name).click();
    await expect(page).toHaveURL(booked.path);
  });

  await test.step("The details show the status, schedule, resource and note", async () => {
    await expect(appointmentStatus(page)).toHaveText("Booked");
    await expect(scheduleInformation(page)).toContainText(
      format(parseISO(day), "MMMM d, yyyy"),
    );
    await expect(scheduleInformation(page)).toContainText(
      "10:00 AM - 10:15 AM",
    );
    await expect(getCardByTitle(page, /^Practitioner$/)).toContainText(
      fixture.practitioner.name,
    );
    await expect(noteCard(page)).toContainText("No note provided");
  });

  await test.step("The token and quick actions match a future booking", async () => {
    // No token yet, and the appointment is not final.
    await expect(
      page.getByRole("button", { name: /Generate Token/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Quick Actions", level: 3 }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Print Appointment$/ }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /Accounts$/ })).toBeVisible();
    // The slot is more than a day away: the consultation cannot start yet.
    await expect(quickAction(page, "Start Consultation")).toHaveCount(0);
    await expect(quickAction(page, "Create Planned Encounter")).toBeVisible();
  });
});

test("a user without Can list bookings is sent back to the facility overview", async ({
  browser,
  request,
}) => {
  const fixture = await practitionerDay(request, facilityDay(2));
  const booked = await fixture.book();
  // Volunteers belong to the facility but cannot list bookings.
  const volunteer = await createRoleUser({
    role: "Volunteer",
    facilityId: getFacilityId(),
  });
  const { context, page } = await newSignedInPage(browser, volunteer, {
    timezoneId: FACILITY_TIME_ZONE,
  });
  try {
    await test.step("Open the booking as a volunteer", async () => {
      await page.goto(booked.path);
    });

    await test.step("The volunteer is refused and sent to the overview", async () => {
      await expectToast(page, "You do not have permissions to view this page");
      await expect(page).toHaveURL(`/facility/${fixture.facilityId}/overview`);
      await expect(appointmentStatus(page)).toHaveCount(0);
    });
  } finally {
    await context.close();
  }
});
