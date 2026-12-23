import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  createActionConfiguration,
  deleteActionConfiguration,
  getActionConfiguration,
  logMessageStep,
  patientNameCondition,
  tagPatientStep,
} from "tests/helper/actionConfigurations";
import {
  FACILITY_TIME_ZONE,
  bookingSheet,
  calendarDay,
  choosePractitioner,
  createPractitioner,
  facilityDay,
  readPatient,
  showMonth,
  type Practitioner,
} from "tests/helper/appointments";
import { createTestPatient } from "tests/helper/patient";
import { openPatientHome } from "tests/helper/patientHome";
import {
  archiveTagConfig,
  createPatientTagConfig,
} from "tests/helper/patientSeed";
import { apiRequest } from "tests/helper/roleUser";
import { createSchedule } from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * An appointment action configuration runs when staff book an appointment
 * (flows/platform/action/create-an-action-configuration.mdx and
 * edit-or-delete-an-action-configuration.mdx): its results show as toasts
 * after "Appointment created successfully", it changes the patient, and it
 * follows edits and stops once deleted.
 *
 * Configurations run on every booking in the instance, so this one holds
 * only for this test's patient (by name) and is deleted in `finally`.
 */

test.use({
  storageState: "tests/.auth/user.json",
  timezoneId: FACILITY_TIME_ZONE,
});

const LOG_STEP = "Log a message (test)";
const TAG_STEP = "Tag the patient";

/** Toasts raised since the last {@link markToasts}. */
const newToasts = (page: Page) =>
  page.locator(
    ".toaster.group [data-sonner-toast]:not([data-e2e-earlier-toast])",
  );

/** Marks the toasts on screen, so {@link newToasts} skips them. */
async function markToasts(page: Page) {
  await page
    .locator(".toaster.group [data-sonner-toast]")
    .evaluateAll((elements) =>
      elements.forEach((element) =>
        element.setAttribute("data-e2e-earlier-toast", ""),
      ),
    );
}

/** A new toast with this title and this description. */
const resultToast = (page: Page, title: string, message: string) =>
  newToasts(page)
    .filter({ has: page.locator("[data-title]", { hasText: title }) })
    .filter({
      has: page
        .locator("[data-description]")
        .getByText(message, { exact: true }),
    });

/**
 * Books the practitioner's first free slot on `day` for the patient from
 * Patient Home, and waits for the booking's success toast.
 */
async function bookFromPatientHome(
  page: Page,
  patientId: string,
  practitioner: Practitioner,
  day: string,
) {
  await openPatientHome(page, getFacilityId(), patientId);
  await page.getByRole("button", { name: /Schedule Appointment$/ }).click();
  const sheet = bookingSheet(page);
  await expect(sheet).toBeVisible();
  await choosePractitioner(page, sheet, practitioner);
  await showMonth(sheet, day);
  await calendarDay(sheet, day).click();
  await expect(
    sheet.getByRole("button", { name: /^\d{2}:\d{2} /, pressed: true }),
  ).toBeVisible();
  await markToasts(page);
  const created = page.waitForResponse(
    (response) =>
      response.url().endsWith("/create_appointment/") &&
      response.request().method() === "POST",
  );
  await sheet
    .getByRole("button", { name: "Confirm Appointment", exact: true })
    .click();
  expect((await created).ok()).toBe(true);
  await expect(
    newToasts(page).filter({ hasText: "Appointment created successfully" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/appointments\/[^/?]+\?showSuccess=true$/);
}

/** The patient's deployment-wide tags, read as the admin. */
async function instanceTagIds(patientId: string): Promise<string[]> {
  const patient = await apiRequest<{ instance_tags: { id: string }[] }>(
    `/api/v1/patient/${patientId}/`,
  );
  return patient.instance_tags.map(({ id }) => id);
}

/** The "Patient Tags:" line of the patient's profile header. */
const patientHeaderTags = (page: Page) =>
  page.getByText("Patient Tags:", { exact: true }).locator("..");

test("an appointment configuration runs on booking only for the matching patient, follows edits and stops after delete", async ({
  page,
  request,
}) => {
  // Four bookings through the sheet, an edit and a delete.
  test.slow();
  const stamp = faker.string.alphanumeric(8);
  const facilityId = getFacilityId();
  const practitioner = await createPractitioner();
  const day = facilityDay(2);
  // One place per slot: each booking takes the next free slot, and the
  // matching patient never books the same slot twice.
  await createSchedule(request, {
    resourceId: practitioner.id,
    day,
    start: "10:00",
    end: "11:00",
    slotMinutes: 15,
    tokensPerSlot: 1,
  });
  const [matchingId, otherId] = await Promise.all([
    createTestPatient(`Action match ${stamp}`),
    createTestPatient(`Action other ${stamp}`),
  ]);
  const matching = await readPatient(request, matchingId);
  // An active patient tag for the whole instance, archived afterwards.
  const tag = await createPatientTagConfig({
    display: `Booking action tag ${stamp}`,
  });
  const message = `Booked for follow-up ${stamp}`;
  const editedMessage = `Booked, call the patient ${stamp}`;
  let configurationId: string | undefined;

  try {
    const configuration = await createActionConfiguration({
      name: `Booking actions ${stamp}`,
      description: "Runs only for the E2E patient",
      condition: patientNameCondition(matching.name),
      steps: [logMessageStep(message), tagPatientStep(tag.id)],
    });
    configurationId = configuration.id;

    await test.step("Booking for the matching patient shows each step's result", async () => {
      await bookFromPatientHome(page, matchingId, practitioner, day);
      await expect(resultToast(page, LOG_STEP, message)).toBeVisible();
      await expect(
        resultToast(page, TAG_STEP, `Tagged with “${tag.display}”`),
      ).toBeVisible();
      expect(await instanceTagIds(matchingId)).toEqual([tag.id]);
    });

    await test.step("The patient's profile shows the tag", async () => {
      await page.goto(
        `/facility/${facilityId}/patient/${matchingId}/demography`,
      );
      await expect(patientHeaderTags(page)).toContainText(tag.display);
    });

    await test.step("Booking for another patient runs nothing", async () => {
      await bookFromPatientHome(page, otherId, practitioner, day);
      await expect(newToasts(page).filter({ hasText: message })).toHaveCount(0);
      await expect(
        newToasts(page).filter({ hasText: tag.display }),
      ).toHaveCount(0);
      expect(await instanceTagIds(otherId)).toEqual([]);
    });

    await test.step("An edited message shows on the next booking", async () => {
      await page.goto(`/admin/actions/${configuration.id}`);
      await page.getByRole("button", { name: "Action 1", exact: true }).click();
      const messageField = page.getByRole("textbox", { name: "Message" });
      await expect(messageField).toHaveValue(message);
      await messageField.fill(editedMessage);
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expectToast(page, "Action configuration updated");
      expect(
        (await getActionConfiguration(configuration.id))?.actions[0]
          .instructions[0].params.message,
      ).toBe(editedMessage);

      await bookFromPatientHome(page, matchingId, practitioner, day);
      await expect(resultToast(page, LOG_STEP, editedMessage)).toBeVisible();
      await expect(
        resultToast(page, TAG_STEP, "Tag already set"),
      ).toBeVisible();
      await expect(newToasts(page).filter({ hasText: message })).toHaveCount(0);
    });

    await test.step("After delete, booking runs nothing", async () => {
      await page.goto(`/admin/actions/${configuration.id}`);
      await page.getByRole("button", { name: "Delete", exact: true }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Delete", exact: true })
        .click();
      await expectToast(page, "Action configuration deleted");
      await expect(page).toHaveURL(/\/admin\/actions$/);
      expect(await getActionConfiguration(configuration.id)).toBeUndefined();

      await bookFromPatientHome(page, matchingId, practitioner, day);
      await expect(
        newToasts(page).filter({ hasText: editedMessage }),
      ).toHaveCount(0);
      await expect(
        newToasts(page).filter({ has: page.getByText(TAG_STEP) }),
      ).toHaveCount(0);
    });
  } finally {
    if (configurationId) await deleteActionConfiguration(configurationId);
    await archiveTagConfig(tag);
  }
});
