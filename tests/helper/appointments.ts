import {
  expect,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { format, parse, parseISO } from "date-fns";

import type { AppointmentRead } from "@/types/scheduling/schedule";
import type { TokenRead } from "@/types/tokens/token/token";

import { isCreateLocked, retryOnCreateLock } from "tests/helper/createLock";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import { ApiError, createRoleUser, type RoleUser } from "tests/helper/roleUser";
import { guardRoute } from "tests/helper/route";
import {
  getSlots,
  tokenUrl,
  type CreatedSchedule,
} from "tests/helper/scheduling";
import { getCardByTitle } from "tests/helper/ui";

/**
 * Staff appointment pages: Appointment Details, the Book Appointment sheet,
 * and the API reads that check what they changed.
 *
 * The backend reads schedule days and session times in its TIME_ZONE
 * (Asia/Kolkata). Specs that pick days or read slot times should run the
 * browser in that zone too (`test.use({ timezoneId: FACILITY_TIME_ZONE })`):
 * CI runs in UTC, where a 00:00 slot shows on the day before.
 */
export const FACILITY_TIME_ZONE = "Asia/Kolkata";

/** The day `offset` days from today in the facility's time zone, `yyyy-MM-dd`. */
export function facilityDay(offset = 0): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: FACILITY_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(Date.now() + offset * 86_400_000));
}

/**
 * Session times for a slot that starts within a day from now, whenever the
 * test runs: tomorrow's 00:00 slot. Check-In, Start Consultation, Mark as
 * Fulfilled and Mark as no-show are offered only from a day before the slot.
 */
export const IN_WINDOW_SESSION = {
  day: () => facilityDay(1),
  start: "00:00",
  end: "00:30",
} as const;

/** A practitioner of the facility, with the name the app shows for them. */
export type Practitioner = RoleUser & { name: string };

/**
 * A new practitioner (a Doctor of the facility) with no other schedule, so
 * that a test's slots, day counts and booking lock are its own: other tests'
 * schedules for the shared admin user would add slots and a schedule picker
 * to the same day.
 */
export async function createPractitioner(): Promise<Practitioner> {
  const user = await createRoleUser({ role: "Doctor" });
  return { ...user, name: `${user.firstName} ${user.lastName}` };
}

/** The admin user's name, as **Booked by** shows it. */
export async function adminDisplayName(
  request: APIRequestContext,
): Promise<string> {
  const response = await request.get(
    `${apiBaseUrl()}/api/v1/users/getcurrentuser/`,
    { headers: adminApiHeaders() },
  );
  expect(response.ok()).toBe(true);
  const user = (await response.json()) as {
    first_name: string;
    last_name: string;
  };
  return `${user.first_name} ${user.last_name}`;
}

/** An appointment as the API returns it, with its charge item. */
export type AppointmentWithCharge = AppointmentRead & {
  charge_item: { id: string; status: string } | null;
};

/** The appointment, as the API returns it to the admin. */
export async function readAppointment(
  request: APIRequestContext,
  facilityId: string,
  appointmentId: string,
): Promise<AppointmentWithCharge> {
  const response = await request.get(
    `${apiBaseUrl()}/api/v1/facility/${facilityId}/appointments/${appointmentId}/`,
    { headers: adminApiHeaders() },
  );
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()) as AppointmentWithCharge;
}

/** The patient's name and the details Patient Home is opened with. */
export async function readPatient(
  request: APIRequestContext,
  patientId: string,
): Promise<{ name: string; phone_number: string; date_of_birth: string }> {
  const response = await request.get(
    `${apiBaseUrl()}/api/v1/patient/${patientId}/`,
    { headers: adminApiHeaders() },
  );
  expect(response.ok(), await response.text()).toBe(true);
  return await response.json();
}

/** The token, as the API returns it to the admin. */
export async function readToken(
  request: APIRequestContext,
  token: TokenRead,
  facilityId: string,
): Promise<TokenRead> {
  const response = await request.get(tokenUrl(token, facilityId), {
    headers: adminApiHeaders(),
  });
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()) as TokenRead;
}

/** How many places of a schedule's slot are taken. */
export async function slotAllocated(
  request: APIRequestContext,
  schedule: CreatedSchedule,
  slotId: string,
): Promise<number> {
  const slots = await getSlots(request, schedule, schedule.day, {
    facilityId: schedule.facilityId,
    scheduleId: schedule.id,
  });
  const slot = slots.find((item) => item.id === slotId);
  expect(slot, `Slot ${slotId} of schedule ${schedule.id}`).toBeDefined();
  return slot!.allocated;
}

/**
 * Sets a schedule's consultation charge (Manage Charges) through the API:
 * each new booking then gets a charge item from the definition.
 */
export async function setScheduleCharge(
  request: APIRequestContext,
  schedule: CreatedSchedule,
  chargeItemDefinitionSlug: string,
) {
  const response = await request.post(
    `${apiBaseUrl()}/api/v1/facility/${schedule.facilityId}/schedule/${schedule.id}/set_charge_item_definition/`,
    {
      headers: adminApiHeaders(),
      data: {
        charge_item_definition: chargeItemDefinitionSlug,
        re_visit_allowed_days: 0,
        re_visit_charge_item_definition: null,
      },
    },
  );
  expect(response.ok(), await response.text()).toBe(true);
}

/**
 * Creates an encounter linked to the appointment through the API, as
 * Start Consultation does, and returns its id.
 */
export async function createAppointmentEncounter(
  request: APIRequestContext,
  {
    facilityId,
    patientId,
    appointmentId,
    status = "in_progress",
    organizations = [],
  }: {
    facilityId: string;
    patientId: string;
    appointmentId: string;
    status?: "planned" | "in_progress" | "on_hold";
    organizations?: string[];
  },
): Promise<string> {
  // The backend creates one encounter at a time per facility.
  return retryOnCreateLock(async () => {
    const response = await request.post(`${apiBaseUrl()}/api/v1/encounter/`, {
      headers: adminApiHeaders(),
      data: {
        patient: patientId,
        facility: facilityId,
        appointment: appointmentId,
        status,
        encounter_class: "amb",
        priority: "routine",
        period: { start: new Date().toISOString() },
        organizations,
        tags: [],
      },
    });
    const body = await response.text();
    if (!response.ok()) {
      throw new ApiError(
        response.status(),
        body,
        `Encounter create failed: ${response.status()} ${body}`,
      );
    }
    return (JSON.parse(body) as { id: string }).id;
  });
}

/**
 * The backend creates one encounter per facility at a time and refuses a
 * parallel create with "Encounter creation failed, try again after a while"
 * (rolled back). Parallel tests make that likely, and the app then shows
 * its fallback instead of the flow under test, so resend the page's
 * encounter create on that refusal, as the API helpers do.
 */
export async function retryEncounterCreateOnLock(page: Page) {
  await page.route(
    "**/api/v1/encounter/",
    guardRoute(async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      try {
        await route.fulfill(
          await retryOnCreateLock(async () => {
            const response = await route.fetch();
            const body = await response.text();
            if (isCreateLocked(response.status(), body)) {
              throw new ApiError(response.status(), body, body);
            }
            return { response, body };
          }),
        );
      } catch (error) {
        // Still refused once the retries are used up: the page gets that.
        if (!(error instanceof ApiError)) throw error;
        await route.fulfill({
          status: error.status,
          contentType: "application/json",
          body: error.body,
        });
      }
    }),
  );
}

// ---------------------------------------------------------------------------
// Appointment Details
// ---------------------------------------------------------------------------

/** The **Schedule Information** card of Appointment Details. */
export const scheduleInformation = (page: Page) =>
  getCardByTitle(page, "Schedule Information");

/** The status badge in the title of the **Schedule Information** card. */
export const appointmentStatus = (page: Page) =>
  scheduleInformation(page).locator(
    '[data-slot="card-title"] [data-slot="badge"]',
  );

/** The **Booked by** entry of the **Schedule Information** card. */
export const bookedBy = (page: Page) =>
  scheduleInformation(page)
    .getByText("Booked by", { exact: true })
    .locator("..");

/** The **Note** card of Appointment Details. */
export const noteCard = (page: Page) => getCardByTitle(page, /^Note$/);

/** The card under the patient header that lists the appointment's tags. */
export const appointmentTagsBar = (page: Page) =>
  page.locator('[data-slot="card"]').filter({
    has: page.getByRole("button", { name: /^(Add|Manage) Tags$/ }),
  });

/** The **Check-In** button in the patient card (its name ends with the `C` shortcut). */
export const checkInButton = (page: Page) =>
  page.getByRole("button", { name: /^Check-In\b/ });

/** The menu button (three dots) that opens the **Actions** menu. */
export const actionsButton = (page: Page) =>
  page.getByRole("button", { name: "Actions", exact: true });

/** Opens the **Actions** menu of Appointment Details and returns it. */
export async function openActionsMenu(page: Page): Promise<Locator> {
  await actionsButton(page).click();
  const menu = page.getByRole("menu", { name: "Actions" });
  await expect(menu).toBeVisible();
  return menu;
}

/** A **Quick Actions** entry; its name starts with its shortcut key. */
export const quickAction = (page: Page, title: string) =>
  page.getByRole("button", { name: new RegExp(`^\\d ${title}$`) });

/**
 * Replaces the text of a rich text editor (the note fields of the
 * appointment dialogs). Clearing first leaves it empty, as a user would.
 */
export async function replaceEditorText(editor: Locator, text: string) {
  await expect(editor).toBeEditable();
  await editor.click();
  await editor.press("ControlOrMeta+a");
  await editor.press("Delete");
  await expect(editor).toHaveText("");
  if (text) await editor.pressSequentially(text);
}

/**
 * Picks a tag in a tag menu opened from `trigger`: searches for it, checks
 * it, and closes the menu.
 */
export async function pickTag(page: Page, trigger: Locator, display: string) {
  await trigger.click();
  await page.getByPlaceholder("Search tags...").fill(display);
  await page
    .getByRole("menuitemcheckbox", { name: display, exact: true })
    .click();
  await page.keyboard.press("Escape");
  await expect(page.getByPlaceholder("Search tags...")).toBeHidden();
}

// ---------------------------------------------------------------------------
// Book Appointment sheet
// ---------------------------------------------------------------------------

/** The **Book Appointment** sheet. */
export const bookingSheet = (page: Page) =>
  page.getByRole("dialog", { name: "Book Appointment", exact: true });

/** Chooses a practitioner in the sheet's **Select Practitioner** field. */
export async function choosePractitioner(
  page: Page,
  scope: Locator,
  practitioner: Practitioner,
) {
  const field = scope.getByRole("combobox", {
    name: "Select Practitioner",
    exact: true,
  });
  await field.click();
  await page
    .getByPlaceholder("Search departments and practitioners")
    .fill(practitioner.name);
  await page.getByRole("option").filter({ hasText: practitioner.name }).click();
  await expect(field).toContainText(practitioner.name);
}

/**
 * Shows the month of `day` (`yyyy-MM-dd`) in the sheet's calendar. The
 * calendar opens on the current month.
 */
export async function showMonth(scope: Locator, day: string) {
  const heading = format(parseISO(day), "MMMM yyyy");
  const target = day.slice(0, 7);
  for (let step = 0; step < 12; step++) {
    if (await scope.getByText(heading, { exact: true }).isVisible()) return;
    const shown = await scope
      .getByText(/^[A-Z][a-z]+ \d{4}$/)
      .first()
      .textContent();
    const shownMonth = format(
      parse(shown ?? "", "MMMM yyyy", new Date()),
      "yyyy-MM",
    );
    await scope
      .getByRole("button", {
        name: shownMonth < target ? "Next Month" : "Previous Month",
      })
      .click();
  }
  await expect(scope.getByText(heading, { exact: true })).toBeVisible();
}

/**
 * The calendar button of a day of the shown month. Its name is the day of
 * the month, then the places left ("7 8 left") or "--" when it has none.
 */
export const calendarDay = (scope: Locator, day: string) =>
  scope.getByRole("button", {
    name: new RegExp(`^${Number(day.slice(8))} (\\d+ left|--)$`),
  });

/**
 * The "N Available Time Slots" count of the slot panel. The panel renders a
 * second copy for phones, hidden on wider screens.
 */
export const availableSlotsCount = (scope: Locator) =>
  scope.getByText(/^\d+ Available Time Slots$/).filter({ visible: true });

/** A slot button of the slot panel by its start time (`HH:mm`). */
export const slotButton = (scope: Locator, time: string) =>
  scope.getByRole("button", { name: new RegExp(`^${time} `) });
