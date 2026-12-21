import { faker } from "@faker-js/faker";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { addDays, format, parseISO } from "date-fns";

import type { TokenRead } from "@/types/tokens/token/token";

import {
  FACILITY_TIME_ZONE,
  appointmentStatus,
  createPractitioner,
  facilityDay,
  quickAction,
  readPatient,
  setScheduleCharge,
} from "tests/helper/appointments";
import { createChargeItemDefinition } from "tests/helper/billing";
import { createTestPatient } from "tests/helper/patient";
import {
  printCalls,
  readPrintedText,
  stubWindowPrint,
} from "tests/helper/printPdf";
import {
  bookAppointment,
  createSchedule,
  ensureTokenCategory,
  generateToken,
  getSlots,
  setAppointmentStatus,
} from "tests/helper/scheduling";

/**
 * Printing one appointment from Appointment Details, and printing the list
 * of appointments from the List view.
 * Docs: flows/scheduling/appointment/print-appointment.mdx,
 * print-appointment-list.mdx.
 */

test.use({
  storageState: "tests/.auth/user.json",
  timezoneId: FACILITY_TIME_ZONE,
});

/** The token number as the app prints it, e.g. "GEN-001". */
const tokenNumber = (token: TokenRead) =>
  `${token.category.shorthand}-${String(token.number).padStart(3, "0")}`;

/**
 * A new practitioner with 15-minute slots (10 places each) from 10:00 to
 * `end` on `day`, and a booking function for new patients on them.
 */
async function practitionerSlot(
  request: APIRequestContext,
  day = facilityDay(2),
  end = "10:15",
) {
  const practitioner = await createPractitioner();
  const sessionName = `OP session ${faker.string.alphanumeric(6)}`;
  const schedule = await createSchedule(request, {
    resourceId: practitioner.id,
    day,
    start: "10:00",
    end,
    sessionName,
  });
  const slots = await getSlots(request, schedule, day, {
    scheduleId: schedule.id,
  });
  const facilityId = schedule.facilityId;
  return {
    practitioner,
    schedule,
    sessionName,
    facilityId,
    day,
    /** Books a new patient on the slot at `slotIndex` (the first by default). */
    async book(note = "", slotIndex = 0) {
      const patientId = await createTestPatient("Print");
      const appointment = await bookAppointment(
        request,
        slots[slotIndex].id,
        patientId,
        { note },
      );
      return {
        patientId,
        appointment,
        name: (await readPatient(request, patientId)).name,
        path: `/facility/${facilityId}/patient/${patientId}/appointments/${appointment.id}`,
      };
    },
    async token(appointmentId: string) {
      return generateToken(
        request,
        appointmentId,
        (await ensureTokenCategory(request, "practitioner")).id,
      );
    },
  };
}

const printButton = (page: Page) =>
  page.getByRole("button", { name: /^Print/ });

/** Waits until the print preview has rendered its PDF. */
async function expectPreviewReady(page: Page, heading: string) {
  await expect(
    page.getByRole("heading", { name: heading, level: 2 }),
  ).toBeVisible();
  await expect(printButton(page)).toBeEnabled({ timeout: 30_000 });
}

test.describe("Print an appointment", () => {
  test("Print Appointment (key 3) prints the patient, the slot, the token and the schedule's charge", async ({
    page,
    request,
  }) => {
    const fixture = await practitionerSlot(request);
    const charge = await createChargeItemDefinition(fixture.facilityId, {
      title: `OP consultation ${faker.string.alphanumeric(8)}`,
      amount: "250",
    });
    await setScheduleCharge(request, fixture.schedule, charge.slug);
    const note = `Bring earlier reports ${faker.string.alphanumeric(6)}`;
    const booked = await fixture.book(note);
    const token = await fixture.token(booked.appointment.id);
    await stubWindowPrint(page, { canShare: false });

    await test.step("Open the booked appointment", async () => {
      await page.goto(booked.path);
      await expect(appointmentStatus(page)).toHaveText("Booked");
      await expect(
        page.getByRole("link", { name: /Print Appointment$/ }),
      ).toBeVisible();
    });

    await test.step("Key 3 opens the print preview", async () => {
      await page.keyboard.press("3");

      await expect(page).toHaveURL(`${booked.path}/print`);
      await expectPreviewReady(page, "Appointment Details");
    });

    await test.step("The preview shows the patient, the slot, the token and the charge", async () => {
      const text = await readPrintedText(page);
      expect(text).toContain("Appointment Details");
      expect(text).toContain(
        `${format(parseISO(fixture.day), "dd MMM, yyyy, EEE")} | 10:00 AM - 10:15 AM`,
      );
      expect(text).toContain(
        `Practitioner: ${fixture.practitioner.name} | ${fixture.sessionName}`,
      );
      expect(text).toContain(`Patient : ${booked.name} |`);
      expect(text).toContain(`Token No. ${tokenNumber(token)}`);
      expect(text).toMatch(
        new RegExp(
          `Charges .* 1\\. ${charge.title} 250\\.00 - Total Amount : ₹250\\.00`,
        ),
      );
      expect(text).toContain(note);
    });

    await test.step("Print opens the browser's print dialog", async () => {
      await printButton(page).click();
      await expect.poll(() => printCalls(page)).toHaveLength(1);
    });
  });

  test("the preview still shows the appointment when its charge items fail to load", async ({
    page,
    request,
  }) => {
    const fixture = await practitionerSlot(request);
    const charge = await createChargeItemDefinition(fixture.facilityId, {
      title: `OP consultation ${faker.string.alphanumeric(8)}`,
    });
    await setScheduleCharge(request, fixture.schedule, charge.slug);
    const booked = await fixture.book();
    await page.route(
      (url) =>
        url.pathname.endsWith("/charge_item/") &&
        url.searchParams.get("service_resource_id") === booked.appointment.id,
      (route) => route.fulfill({ status: 500, json: { detail: "Down" } }),
    );

    await test.step("Open the print preview", async () => {
      await page.goto(`${booked.path}/print`);

      await expectPreviewReady(page, "Appointment Details");
    });

    await test.step("The preview leaves out only the charges", async () => {
      const text = await readPrintedText(page);
      expect(text).toContain(`Patient : ${booked.name} |`);
      expect(text).toContain(`Practitioner: ${fixture.practitioner.name}`);
      expect(text).not.toContain("Charges");
      expect(text).not.toContain(charge.title);
    });
  });

  test("a no-show appointment has no Print Appointment", async ({
    page,
    request,
  }) => {
    const fixture = await practitionerSlot(request);
    const booked = await fixture.book();
    await setAppointmentStatus(request, booked.appointment.id, "noshow", {
      facilityId: fixture.facilityId,
    });

    await test.step("Open the no-show appointment", async () => {
      await page.goto(booked.path);

      await expect(appointmentStatus(page)).toHaveText("No-show");
    });

    await test.step("Print Appointment is not offered", async () => {
      await expect(page.getByRole("link", { name: /Accounts$/ })).toBeVisible();
      await expect(
        page.getByRole("link", { name: /Print Appointment$/ }),
      ).toHaveCount(0);
      await expect(quickAction(page, "Print Appointment")).toHaveCount(0);
    });
  });
});

test.describe("Print a list of appointments", () => {
  /** The facility's Appointments page in the List view. */
  async function openList(
    page: Page,
    facilityId: string,
    params: Record<string, string>,
  ) {
    await page.goto(
      `/facility/${facilityId}/appointments?${new URLSearchParams(params)}`,
    );
    await page.getByRole("tab", { name: "List", exact: true }).click();
    await expect(
      page.getByRole("tab", { name: "Booked", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
  }

  test("prints the booked appointments of the list with their tokens", async ({
    page,
    request,
  }) => {
    const fixture = await practitionerSlot(request);
    const first = await fixture.book();
    const second = await fixture.book();
    const cancelled = await fixture.book();
    await setAppointmentStatus(request, cancelled.appointment.id, "cancelled", {
      facilityId: fixture.facilityId,
    });
    const firstToken = await fixture.token(first.appointment.id);
    const secondToken = await fixture.token(second.appointment.id);
    await stubWindowPrint(page, { canShare: false });

    await test.step("Open the list of booked appointments", async () => {
      await openList(page, fixture.facilityId, {
        practitioners: fixture.practitioner.id,
        date_from: fixture.day,
        date_to: fixture.day,
      });
      await expect(
        page.getByRole("rowgroup").last().getByRole("row"),
      ).toHaveCount(2);
    });

    await test.step("Print opens the list preview", async () => {
      await page.getByRole("link", { name: /^Print/ }).click();

      await expect(page).toHaveURL(
        (url) =>
          url.pathname === `/facility/${fixture.facilityId}/appointments/print`,
      );
      await expectPreviewReady(page, "Appointments");
    });

    await test.step("The preview lists the booked appointments with their tokens", async () => {
      const text = await readPrintedText(page);
      const shown = format(parseISO(fixture.day), "dd MMM yyyy");
      expect(text).toContain("APPOINTMENTS");
      expect(text).toContain(`Date Range : ${shown} - ${shown}`);
      expect(text).toContain(`Practitioner : ${fixture.practitioner.name}`);
      expect(text).toContain("Generated on:");
      expect(text).toContain("Total Appointments : 2");
      // One practitioner: no Practitioner column.
      expect(text).toContain("Patient Appointment Time Token No. Status");
      for (const [row, token] of [
        [first, firstToken],
        [second, secondToken],
      ] as const) {
        expect(text).toMatch(
          new RegExp(
            `${row.name} .*? ${format(parseISO(fixture.day), "EEE, dd MMM yyyy")} 10:00 am ${tokenNumber(token)} Booked`,
          ),
        );
      }
      expect(text).not.toContain(cancelled.name);
    });

    await test.step("Print opens the browser's print dialog", async () => {
      await printButton(page).click();
      await expect.poll(() => printCalls(page)).toHaveLength(1);
    });
  });

  test("Sort by Token No. orders the rows by token number", async ({
    page,
    request,
  }) => {
    // Without sorting, the rows follow the slot times. The later slot gets
    // the first token.
    const fixture = await practitionerSlot(request, facilityDay(2), "10:30");
    const first = await fixture.book("", 0);
    const second = await fixture.book("", 1);
    await fixture.token(second.appointment.id);
    await fixture.token(first.appointment.id);

    await test.step("Open the print preview", async () => {
      await page.goto(
        `/facility/${fixture.facilityId}/appointments/print?practitioners=${fixture.practitioner.id}&date_from=${fixture.day}&date_to=${fixture.day}`,
      );
      await expectPreviewReady(page, "Appointments");
    });

    /** The patients in the order the PDF lists them; empty while it renders. */
    const order = async () => {
      // The preview replaces its PDF when an option changes.
      const text = await readPrintedText(page).catch(() => "");
      return [first.name, second.name]
        .filter((name) => text.includes(name))
        .sort((a, b) => text.indexOf(a) - text.indexOf(b));
    };
    const sort = page.getByRole("switch", { name: "Sort by Token No." });

    await test.step("Without sorting, the rows follow the slot times", async () => {
      await expect(sort).not.toBeChecked();
      await expect.poll(order).toEqual([first.name, second.name]);
    });

    await test.step("Sort by Token No. puts the first token first", async () => {
      await sort.click();

      await expect(sort).toBeChecked();
      await expect.poll(order).toEqual([second.name, first.name]);
    });
  });

  test("two practitioners add a Practitioner column", async ({
    page,
    request,
  }) => {
    const one = await practitionerSlot(request);
    const other = await practitionerSlot(request, one.day);
    const first = await one.book();
    const second = await other.book();

    await test.step("Open the print preview for both practitioners", async () => {
      await page.goto(
        `/facility/${one.facilityId}/appointments/print?practitioners=${one.practitioner.id},${other.practitioner.id}&date_from=${one.day}&date_to=${one.day}`,
      );

      await expectPreviewReady(page, "Appointments");
    });

    await test.step("The list has a Practitioner column", async () => {
      const text = await readPrintedText(page);
      expect(text).toContain("Total Appointments : 2");
      expect(text).toContain(
        "Patient Practitioner Appointment Time Token No. Status",
      );
      expect(text).not.toContain("Practitioner :");
      expect(text).toMatch(
        new RegExp(`${first.name} .*? ${one.practitioner.name} `),
      );
      expect(text).toMatch(
        new RegExp(`${second.name} .*? ${other.practitioner.name} `),
      );
    });
  });

  test("Print is disabled for a date range of 31 days or more", async ({
    page,
    request,
  }) => {
    // The list needs a practitioner with a schedule in the facility.
    const { facilityId, practitioner } = await practitionerSlot(request);
    const from = facilityDay(0);
    const plus = (days: number) =>
      format(addDays(parseISO(from), days), "yyyy-MM-dd");
    const range = (days: number) => ({
      practitioners: practitioner.id,
      date_from: from,
      date_to: plus(days),
    });

    await test.step("A 31-day range disables Print", async () => {
      await openList(page, facilityId, range(31));
      await expect(page.getByRole("button", { name: /^Print/ })).toBeDisabled();
      await expect(page.getByRole("link", { name: /^Print/ })).toHaveCount(0);
    });

    await test.step("A 30-day range offers Print", async () => {
      await openList(page, facilityId, range(30));
      await expect(page.getByRole("link", { name: /^Print/ })).toBeVisible();
    });
  });
});
