import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";

import {
  FACILITY_TIME_ZONE,
  appointmentStatus,
  createPractitioner,
  facilityDay,
  readAppointment,
  readPatient,
  setScheduleCharge,
} from "tests/helper/appointments";
import { createChargeItemDefinition } from "tests/helper/billing";
import { invoiceLines, submitCreateInvoice } from "tests/helper/invoices";
import { createTestPatient } from "tests/helper/patient";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import {
  bookAppointment,
  createSchedule,
  getSlots,
} from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";

/**
 * Invoicing an appointment's consultation charge from Appointment Details,
 * and opening the patient's accounts from its Quick Actions, as Staff.
 */

test.use({
  storageState: "tests/.auth/staff.json",
  timezoneId: FACILITY_TIME_ZONE,
});

test("invoices the consultation charge of a booked appointment and opens the patient's accounts", async ({
  page,
  request,
}) => {
  const practitioner = await createPractitioner();
  const schedule = await createSchedule(request, {
    resourceId: practitioner.id,
    day: facilityDay(2),
    start: "10:00",
    end: "10:30",
  });
  const charge = await createChargeItemDefinition(schedule.facilityId, {
    title: `OP consultation ${faker.string.alphanumeric(8)}`,
    amount: "250",
  });
  await setScheduleCharge(request, schedule, charge.slug);
  const [slot] = await getSlots(request, schedule, schedule.day, {
    scheduleId: schedule.id,
  });
  const patientId = await createTestPatient("Appointment invoice");
  const patient = await readPatient(request, patientId);
  const appointment = await bookAppointment(request, slot.id, patientId, {
    facilityId: schedule.facilityId,
  });
  const facilityId = schedule.facilityId;
  const path = `/facility/${facilityId}/patient/${patientId}/appointments/${appointment.id}`;
  const createInvoice = page.getByRole("button", { name: /^Create Invoice/ });

  await test.step("The appointment carries the consultation charge", async () => {
    await page.goto(path);
    await expect(appointmentStatus(page)).toHaveText("Booked");
    await expect(page.getByText(charge.title)).toBeVisible();
    await expect(createInvoice).toBeVisible();
  });

  await test.step("Create Invoice invoices the charge", async () => {
    await createInvoice.click();
    const sheet = page.getByRole("dialog", { name: "Create Invoice" });
    await expect(sheet).toBeVisible();
    await expect(
      sheet.getByRole("row").filter({ hasText: charge.title }),
    ).toHaveCount(1);
    await expect(sheet.getByText("Selected 1 item.")).toBeVisible();
    await submitCreateInvoice(
      page,
      facilityId,
      sheet.getByRole("button", { name: /^Create Invoice/ }),
    );
    await expectToast(page, "Invoice Created Successfully");
    await expect(page).toHaveURL(/\/billing\/invoices\/[0-9a-f-]{36}\?/);
    await expect(
      invoiceLines(page).getByRole("row").filter({ hasText: charge.title }),
    ).toHaveCount(1);
    const saved = await readAppointment(request, facilityId, appointment.id);
    expect(saved.charge_item?.status).toBe("billed");
  });

  await test.step("Back on the appointment, Create Invoice is gone", async () => {
    await page
      .getByRole("alert")
      .filter({ hasText: "Invoice Created" })
      .getByRole("button", { name: /^Back to Appointment/ })
      .click();
    await expect(page).toHaveURL((url) => url.pathname === path);
    await expect(page.getByText(charge.title)).toBeVisible();
    await expect(createInvoice).toHaveCount(0);
  });

  await test.step("Accounts opens the patient's active accounts", async () => {
    const accounts = await request.get(
      `${apiBaseUrl()}/api/v1/facility/${facilityId}/account/`,
      { headers: adminApiHeaders(), params: { patient: patientId } },
    );
    expect(accounts.ok(), await accounts.text()).toBe(true);
    const { results } = (await accounts.json()) as {
      results: { id: string; name: string; status: string }[];
    };
    expect(results).toHaveLength(1);
    expect(results[0].status).toBe("active");
    await page.getByRole("link", { name: /^\d Accounts$/ }).click();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === `/facility/${facilityId}/billing/account` &&
        url.searchParams.get("status") === "active" &&
        url.searchParams.get("patient_filter") === patientId,
    );
    const row = page.getByRole("row").filter({ hasText: results[0].name });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(patient.name);
  });
});
