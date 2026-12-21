import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import {
  appointmentStatus,
  createPractitioner,
  FACILITY_TIME_ZONE,
  facilityDay,
  readAppointment,
  setScheduleCharge,
} from "tests/helper/appointments";
import { createChargeItemDefinition, getInvoice } from "tests/helper/billing";
import {
  invoiceLines,
  invoiceSummary,
  submitCreateInvoice,
} from "tests/helper/invoices";
import { createTestPatient } from "tests/helper/patient";
import { gotoPaymentPage, recordInvoicePayment } from "tests/helper/payments";
import {
  bookAppointment,
  createSchedule,
  getSlots,
} from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";

test.use({
  storageState: "tests/.auth/staff.json",
  timezoneId: FACILITY_TIME_ZONE,
});

test("an appointment's consultation charge is invoiced, paid, and then no longer offers Create Invoice", async ({
  page,
  request,
}) => {
  const practitioner = await createPractitioner();
  const schedule = await createSchedule(request, {
    resourceId: practitioner.id,
    day: facilityDay(2),
    start: "11:00",
    end: "11:30",
  });
  const { facilityId } = schedule;
  const charge = await createChargeItemDefinition(facilityId, {
    title: `E2E Consultation ${faker.string.alphanumeric(8)}`,
    amount: "300",
  });
  await setScheduleCharge(request, schedule, charge.slug);
  const [slot] = await getSlots(request, schedule, schedule.day, {
    scheduleId: schedule.id,
  });
  const patientId = await createTestPatient("Appointment payment");
  const appointment = await bookAppointment(request, slot.id, patientId, {
    facilityId,
  });
  const path = `/facility/${facilityId}/patient/${patientId}/appointments/${appointment.id}`;
  const createInvoice = page.getByRole("button", { name: /^Create Invoice/ });
  const banner = page.getByRole("alert").filter({ hasText: "Invoice Created" });
  let invoiceId = "";

  await test.step("Create Invoice from the appointment's charge items", async () => {
    await page.goto(path);
    await expect(appointmentStatus(page)).toHaveText("Booked");
    await expect(page.getByText(charge.title)).toBeVisible();
    await createInvoice.click();
    const sheet = page.getByRole("dialog", { name: "Create Invoice" });
    await expect(
      sheet.getByRole("row").filter({ hasText: charge.title }),
    ).toHaveCount(1);
    await submitCreateInvoice(
      page,
      facilityId,
      sheet.getByRole("button", { name: /^Create Invoice/ }),
    );
    await expectToast(page, "Invoice Created Successfully");
    await expect(page).toHaveURL(/\/billing\/invoices\/[0-9a-f-]{36}\?/);
    invoiceId = new URL(page.url()).pathname.split("/").pop()!;
    await expect(banner).toBeVisible();
    await expect(
      banner.getByRole("button", { name: /^Back to Appointment/ }),
    ).toBeVisible();
    await expect(
      invoiceLines(page).getByRole("row").filter({ hasText: charge.title }),
    ).toHaveCount(1);
  });

  await test.step("Issue the invoice and record the payment", async () => {
    // Reload it (keeping the way back) once the payment form is ready.
    await gotoPaymentPage(page, page.url(), () =>
      expect(
        page.getByRole("button", { name: /^Issue Invoice/ }),
      ).toBeVisible(),
    );
    await page.getByRole("button", { name: /^Issue Invoice/ }).click();
    await expectToast(page, "Invoice updated successfully");
    const payment = await recordInvoicePayment(page);
    await expectToast(page, "Invoice marked as balanced");
    await payment
      .getByRole("button", { name: "Close", exact: true })
      .last()
      .click();
    await expect(payment).toBeHidden();
    await expect(invoiceSummary(page)).toContainText("Balanced");
    expect((await getInvoice(facilityId, invoiceId)).status).toBe("balanced");
  });

  await test.step("Back to Appointment no longer offers Create Invoice", async () => {
    await banner.getByRole("button", { name: /^Back to Appointment/ }).click();
    await expect(page).toHaveURL((url) => url.pathname === path);
    await expect(page.getByText(charge.title)).toBeVisible();
    await expect(createInvoice).toHaveCount(0);
    const saved = await readAppointment(request, facilityId, appointment.id);
    expect(saved.charge_item?.status).toBe("paid");
  });
});
