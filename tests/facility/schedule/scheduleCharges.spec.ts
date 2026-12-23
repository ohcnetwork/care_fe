import { faker } from "@faker-js/faker";
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";

import {
  FACILITY_TIME_ZONE,
  createPractitioner,
  facilityDay,
  readAppointment,
} from "tests/helper/appointments";
import { createChargeItemDefinition } from "tests/helper/billing";
import { getFieldErrorMessage } from "tests/helper/error";
import { createDepartment } from "tests/helper/facilitySeed";
import { createTestPatient } from "tests/helper/patient";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import {
  createRoleUser,
  newSignedInPage,
  setFacilityOrganizationRole,
} from "tests/helper/roleUser";
import {
  practitionerSchedulePath,
  showScheduleMonth,
  templateCard,
} from "tests/helper/scheduleHome";
import {
  bookAppointment,
  createSchedule,
  getSlots,
} from "tests/helper/scheduling";
import { expectToast, selectFromCategoryPicker } from "tests/helper/ui";

/**
 * Manage Charges on a schedule template: the consultation charge and the
 * re-visit rule, the charge item a booking then gets, and who can save it.
 * Docs: flows/scheduling/schedule/set-schedule-charges.mdx.
 */

test.use({ timezoneId: FACILITY_TIME_ZONE });

/** A new practitioner's template, from tomorrow to three days from now. */
async function practitionerTemplate(request: APIRequestContext) {
  const practitioner = await createPractitioner();
  const schedule = await createSchedule(request, {
    resourceId: practitioner.id,
    day: facilityDay(1),
    until: facilityDay(3),
    name: `Charged OP ${faker.string.alphanumeric(8)}`,
  });
  return {
    practitioner,
    schedule,
    path: practitionerSchedulePath(schedule.facilityId, practitioner.username),
  };
}

async function readScheduleCharges(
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
    charge_item_definition: { slug: string } | null;
    revisit_allowed_days: number | null;
    revisit_charge_item_definition: { slug: string } | null;
  };
}

/** The **Select Charge Item Definitions** sheet. */
const chargesSheet = (page: Page) =>
  page.getByRole("dialog", {
    name: "Select Charge Item Definitions",
    exact: true,
  });

/** The charge item definition picker under a label of the charges sheet. */
const chargePicker = (sheet: Locator, label: string) =>
  sheet.getByText(label, { exact: true }).locator("..").getByRole("combobox");

async function openManageCharges(page: Page, templateName: string) {
  await templateCard(page, templateName)
    .getByRole("button", { name: "Manage Charges", exact: true })
    .click();
  const sheet = chargesSheet(page);
  await expect(sheet).toBeVisible();
  return sheet;
}

test.describe("Facility admin", () => {
  test.use({ storageState: "tests/.auth/facilityAdmin.json" });

  test("sets the consultation and re-visit charges, and a booking carries the charge", async ({
    page,
    request,
  }) => {
    const { schedule, path } = await practitionerTemplate(request);
    const suffix = faker.string.alphanumeric(8);
    const consultation = await createChargeItemDefinition(schedule.facilityId, {
      title: `OP consultation ${suffix}`,
      amount: "300",
    });
    const revisit = await createChargeItemDefinition(schedule.facilityId, {
      title: `OP re-visit ${suffix}`,
      amount: "100",
    });
    await page.goto(path);
    await showScheduleMonth(page, schedule.day);

    const sheet = await openManageCharges(page, schedule.name);
    const save = sheet.getByRole("button", { name: "Save", exact: true });
    const days = sheet.getByRole("spinbutton", {
      name: "Re-visit allowed days",
    });
    const revisitPicker = chargePicker(sheet, "Re-visit consultation charge");

    await test.step("The consultation charge is needed to save", async () => {
      await expect(
        sheet.getByText("Select or Create Charge Item Definitions"),
      ).toBeVisible();
      await expect(save).toBeDisabled();
      await selectFromCategoryPicker(
        page,
        chargePicker(sheet, "Consultation Charge"),
        { search: consultation.title },
      );
      await expect(chargePicker(sheet, "Consultation Charge")).toContainText(
        consultation.title,
      );
      await expect(save).toBeEnabled();
    });

    await test.step("Re-visit allowed days is required", async () => {
      await expect(days).toHaveValue("");
      await save.click();
      await expect(getFieldErrorMessage(days)).toHaveText(
        "This field is required",
      );
      await expect(sheet).toBeVisible();
    });

    await test.step("The re-visit charge needs re-visit days", async () => {
      await days.fill("0");
      await expect(revisitPicker).toBeDisabled();
      await days.fill("7");
      await expect(revisitPicker).toBeEnabled();
      await selectFromCategoryPicker(page, revisitPicker, {
        search: revisit.title,
      });
      await expect(revisitPicker).toContainText(revisit.title);
    });

    await save.click();

    await expectToast(page, "Charge item definition updated successfully");
    await expect(sheet).toBeHidden();

    await test.step("The sheet opens with the saved charges", async () => {
      const reopened = await openManageCharges(page, schedule.name);
      await expect(chargePicker(reopened, "Consultation Charge")).toContainText(
        consultation.title,
      );
      await expect(
        reopened.getByRole("spinbutton", { name: "Re-visit allowed days" }),
      ).toHaveValue("7");
      await expect(
        chargePicker(reopened, "Re-visit consultation charge"),
      ).toContainText(revisit.title);
      await reopened
        .getByRole("button", { name: "Cancel", exact: true })
        .click();
      await expect(reopened).toBeHidden();
    });

    const saved = await readScheduleCharges(
      request,
      schedule.facilityId,
      schedule.id,
    );
    expect(saved.charge_item_definition?.slug).toBe(consultation.slug);
    expect(saved.revisit_allowed_days).toBe(7);
    expect(saved.revisit_charge_item_definition?.slug).toBe(revisit.slug);

    await test.step("A new booking gets the consultation charge", async () => {
      const [slot] = await getSlots(request, schedule, schedule.day, {
        scheduleId: schedule.id,
      });
      const patientId = await createTestPatient("Charged booking");
      const appointment = await bookAppointment(request, slot.id, patientId);
      await page.goto(
        `/facility/${schedule.facilityId}/patient/${patientId}/appointments/${appointment.id}`,
      );
      await expect(page.getByText(consultation.title)).toBeVisible();
      await expect(page.getByText(revisit.title)).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: /Create Invoice/ }),
      ).toBeVisible();
      expect(
        (await readAppointment(request, schedule.facilityId, appointment.id))
          .charge_item?.status,
      ).toBe("billable");
    });
  });
});

test.describe("Nurse", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("a nurse can edit the template but gets no Manage Charges", async ({
    page,
    request,
  }) => {
    const { schedule, path } = await practitionerTemplate(request);
    const card = templateCard(page, schedule.name);

    await test.step("Open the practitioner's schedule", async () => {
      await page.goto(path);
      await showScheduleMonth(page, schedule.day);
    });

    await test.step("The template offers Edit but not Manage Charges", async () => {
      await expect(
        card.getByRole("button", { name: "Edit Schedule Template" }),
      ).toBeVisible();
      await expect(
        card.getByRole("button", { name: "Manage Charges" }),
      ).toHaveCount(0);
    });
  });
});

test("a facility admin outside the Administration organization sees Manage Charges, but the save is refused", async ({
  browser,
  request,
}) => {
  const { schedule, practitioner, path } = await practitionerTemplate(request);
  const consultation = await createChargeItemDefinition(schedule.facilityId, {
    title: `Dept consultation ${faker.string.alphanumeric(8)}`,
  });
  // The practitioner and the facility admin share a department, which lets
  // the admin open the practitioner's schedule.
  const department = await createDepartment(request, schedule.facilityId);
  await setFacilityOrganizationRole({
    userId: practitioner.id,
    role: "Doctor",
    organizationId: department.id,
  });
  const departmentAdmin = await createRoleUser({
    role: "Facility Admin",
    facilityOrganizationId: department.id,
  });
  const { context, page } = await newSignedInPage(browser, departmentAdmin, {
    timezoneId: FACILITY_TIME_ZONE,
  });
  try {
    const sheet =
      await test.step("Manage Charges opens for the department admin", async () => {
        await page.goto(path);
        await showScheduleMonth(page, schedule.day);
        return openManageCharges(page, schedule.name);
      });

    await test.step("Saving a consultation charge is refused", async () => {
      await selectFromCategoryPicker(
        page,
        chargePicker(sheet, "Consultation Charge"),
        { search: consultation.title },
      );
      await sheet
        .getByRole("spinbutton", { name: "Re-visit allowed days" })
        .fill("0");
      await sheet.getByRole("button", { name: "Save", exact: true }).click();
      await expectToast(
        page,
        "You do not have permission to set charge item definition",
      );
    });

    await test.step("The schedule keeps no charge", async () => {
      const saved = await readScheduleCharges(
        request,
        schedule.facilityId,
        schedule.id,
      );
      expect(saved.charge_item_definition).toBeNull();
    });
  } finally {
    await context.close();
  }
});
