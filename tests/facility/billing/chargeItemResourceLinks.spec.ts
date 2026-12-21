import { faker } from "@faker-js/faker";
import { expect, type Locator, test } from "@playwright/test";
import {
  createPharmacyPatient,
  dispenseViaApi,
  seedMedicine,
} from "tests/facility/services/pharmacy/pharmacySetup";
import {
  appointmentStatus,
  createPractitioner,
  FACILITY_TIME_ZONE,
  facilityDay,
  setScheduleCharge,
} from "tests/helper/appointments";
import {
  createAccount,
  createChargeItemDefinition,
  listChargeItems,
} from "tests/helper/billing";
import { chargeItemRow, gotoAccountTab } from "tests/helper/chargeItems";
import {
  bookAppointment,
  createSchedule,
  getSlots,
} from "tests/helper/scheduling";

import {
  LAB_TESTS,
  orderLabTest,
  requestCard,
} from "../patient/encounter/serviceRequests/specimen";

test.use({
  storageState: "tests/.auth/staff.json",
  timezoneId: FACILITY_TIME_ZONE,
});

test("the Resource column links each charge item to the request, appointment or dispense it came from", async ({
  page,
  request,
}) => {
  const patient = await createPharmacyPatient();
  const { facilityId } = patient;
  const account = await createAccount(facilityId, patient.id, {
    name: `E2E Resources ${faker.string.alphanumeric(8)}`,
  });

  // A lab order, a booking of a schedule with a consultation charge, and a
  // pharmacy dispense: each adds a charge item to the account.
  const order = await orderLabTest(
    facilityId,
    patient.encounterId,
    LAB_TESTS.urinalysis,
  );
  const practitioner = await createPractitioner();
  const schedule = await createSchedule(request, {
    facilityId,
    resourceId: practitioner.id,
    day: facilityDay(2),
    start: "10:00",
    end: "10:30",
  });
  const consultation = await createChargeItemDefinition(facilityId, {
    title: `E2E OP consultation ${faker.string.alphanumeric(8)}`,
    amount: "250",
  });
  await setScheduleCharge(request, schedule, consultation.slug);
  const [slot] = await getSlots(request, schedule, schedule.day, {
    facilityId,
    scheduleId: schedule.id,
  });
  const appointment = await bookAppointment(request, slot.id, patient.id, {
    facilityId,
  });
  const medicine = await seedMedicine();
  const dispense = await dispenseViaApi(patient, medicine);

  const items = await listChargeItems(facilityId, account.id);
  const itemOf = (resource: string) => {
    const item = items.find(
      ({ service_resource }) => service_resource === resource,
    );
    expect(item, `a ${resource} charge item`).toBeDefined();
    return item!;
  };
  const cases: {
    resource: string;
    label: string;
    title: string;
    path: string;
    opened: () => Locator;
  }[] = [
    {
      resource: "service_request",
      label: "Service Request",
      title: itemOf("service_request").title,
      path: `/facility/${facilityId}/service_requests/${order.id}`,
      opened: () => requestCard(page, order.title),
    },
    {
      resource: "appointment",
      label: "Appointment",
      title: consultation.title,
      path: `/facility/${facilityId}/patient/${patient.id}/appointments/${appointment.id}`,
      opened: () => appointmentStatus(page),
    },
    {
      resource: "medication_dispense",
      label: "Medication Dispense",
      title: itemOf("medication_dispense").title,
      path: `/facility/${facilityId}/locations/${patient.pharmacy.id}/medication_dispense/order/${dispense.orderId}`,
      opened: () => page.getByText(medicine.productKnowledge.name).first(),
    },
  ];
  expect(itemOf("appointment").title).toBe(consultation.title);

  for (const { label, title, path, opened } of cases) {
    await test.step(`${label} opens the ${label.toLowerCase()}`, async () => {
      const panel = await gotoAccountTab(
        page,
        facilityId,
        account.id,
        "charge_items",
      );
      const link = chargeItemRow(panel, title).getByRole("link", {
        name: label,
        exact: true,
      });
      await expect(link).toBeVisible();
      await link.click();
      await expect(page).toHaveURL((url) => url.pathname === path);
      await expect(opened()).toBeVisible();
    });
  }
});
