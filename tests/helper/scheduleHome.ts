import { expect, type Locator, type Page } from "@playwright/test";
import { format, parse, parseISO } from "date-fns";

/**
 * The schedule page (`ScheduleHome`) of a practitioner (the user's
 * **Availability** tab), a location or a healthcare service: its calendar,
 * day pop-ups, template cards, the Edit Schedule Template sheet, and the
 * Exceptions tab. Days are `yyyy-MM-dd` in the browser's time zone; run the
 * specs in the facility's (`FACILITY_TIME_ZONE` in `tests/helper/appointments.ts`).
 */

/** The **Availability** tab of a practitioner, by username. */
export const practitionerSchedulePath = (
  facilityId: string,
  username: string,
) => `/facility/${facilityId}/users/${username}/availability`;

/** The **Schedule** page of a location. */
export const locationSchedulePath = (facilityId: string, locationId: string) =>
  `/facility/${facilityId}/locations/${locationId}/schedule`;

/** The **Schedule** page of a healthcare service. */
export const serviceSchedulePath = (facilityId: string, serviceId: string) =>
  `/facility/${facilityId}/services/${serviceId}/schedule`;

/** `yyyy-MM-dd` as the template cards and exception cards print it. */
export const cardDate = (day: string) =>
  format(parseISO(day), "EEE, dd MMM yyyy");

/** A button of the schedule page: **Schedule**, **Exceptions**, **Create Template**, … */
export const scheduleButton = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

/**
 * Shows the **Schedule** or the **Exceptions** list next to the calendar.
 * The tab is written to the URL (`tab=exceptions`).
 */
export async function showScheduleTab(
  page: Page,
  tab: "Schedule" | "Exceptions",
) {
  await scheduleButton(page, tab).click();
  await expect(page).toHaveURL(
    tab === "Exceptions" ? /[?&]tab=exceptions/ : /[?&]tab=schedule/,
  );
}

/** The calendar's month heading, e.g. "December 2026". */
const monthHeading = (page: Page) => page.getByText(/^[A-Z][a-z]+ \d{4}$/);

/**
 * Shows the month of `day` on the schedule calendar, which opens on the
 * current month. The template and exception lists follow the month.
 */
export async function showScheduleMonth(page: Page, day: string) {
  const heading = format(parseISO(day), "MMMM yyyy");
  const target = day.slice(0, 7);
  for (let step = 0; step < 24; step++) {
    const shown = await monthHeading(page).first().textContent();
    if (shown === heading) break;
    const shownMonth = format(
      parse(shown ?? "", "MMMM yyyy", new Date()),
      "yyyy-MM",
    );
    await page
      .getByRole("button", {
        name: shownMonth < target ? "Next Month" : "Previous Month",
        exact: true,
      })
      .click();
    await expect(monthHeading(page).first()).not.toHaveText(shown ?? "");
  }
  await expect(monthHeading(page).first()).toHaveText(heading);
}

/** A day of the shown month on the schedule calendar; its name is the day number. */
export const calendarDayButton = (page: Page, day: string) =>
  page.getByRole("button", { name: String(Number(day.slice(8))), exact: true });

/**
 * Opens the pop-up of a calendar day and returns it. It shows the day's
 * sessions, exceptions, **Add Exception** and the link to its appointments.
 */
export async function openCalendarDay(page: Page, day: string) {
  await showScheduleMonth(page, day);
  await calendarDayButton(page, day).click();
  const popup = page.getByRole("dialog").filter({
    has: page.getByText(format(parseISO(day), "MMM d, yyyy"), { exact: true }),
  });
  await expect(popup).toBeVisible();
  return popup;
}

/** The card of a schedule template, by its name. */
export const templateCard = (page: Page, name: string) =>
  page
    .getByRole("listitem")
    .filter({ hasText: "Scheduled for:" })
    .filter({ has: page.getByText(name, { exact: true }) });

/**
 * The lock icon of a private template card. It has no role or name; its
 * tooltip says "This schedule is private".
 */
export const templateLockIcon = (card: Locator) =>
  card.locator("svg.lucide-lock");

/** The **Edit Schedule Template** sheet. */
export const editTemplateSheet = (page: Page) =>
  page.getByRole("dialog", { name: "Edit Schedule Template", exact: true });

/**
 * Opens the edit sheet of a template from its card and waits until the
 * saved template (and its encounter defaults) has loaded into the form.
 */
export async function openEditTemplateSheet(page: Page, name: string) {
  await templateCard(page, name)
    .getByRole("button", { name: "Edit Schedule Template", exact: true })
    .click();
  const sheet = editTemplateSheet(page);
  await expect(
    sheet.getByRole("textbox", { name: "Template Name *" }),
  ).toHaveValue(name);
  // The encounter defaults stay disabled until the saved ones load.
  await expect(
    sheet.getByRole("combobox", { name: "Type of Encounter" }),
  ).toBeEnabled();
  return sheet;
}

/**
 * Closes the edit sheet with its Close button and waits for the page behind
 * it, whose cards are hidden from the accessibility tree while it is open.
 */
export async function closeEditTemplateSheet(page: Page) {
  const sheet = editTemplateSheet(page);
  await sheet.getByRole("button", { name: "Close", exact: true }).click();
  await expect(sheet).toBeHidden();
}

/**
 * The trash button of a session in the edit sheet. It has no name: it is
 * the only button in the header row of the session's card.
 */
export const sessionDeleteButton = (sheet: Locator, sessionName: string) =>
  sheet
    .getByText(sessionName, { exact: true })
    .locator("xpath=ancestor::div[.//button][1]")
    .getByRole("button");

/** The "Are you sure?" dialog that confirms a removal. */
export const confirmRemovalDialog = (page: Page) =>
  page.getByRole("alertdialog", { name: "Are you sure?", exact: true });

/** The card of a schedule exception on the Exceptions tab, by its reason. */
export const exceptionCard = (page: Page, reason: string) =>
  page
    .getByRole("listitem")
    .filter({ has: page.getByText(reason, { exact: true }) });

/**
 * Sets a **Valid Period** field in `scope` (a sheet) by typing both dates
 * in its date range picker and applying them.
 */
export async function fillValidPeriod(
  page: Page,
  scope: Locator,
  from: string,
  to: string,
) {
  await scope.getByRole("button", { name: /^Valid Period/ }).click();
  const typed = (day: string) => format(parseISO(day), "dd/MM/yyyy");
  await page
    .getByRole("textbox", { name: "Start date", exact: true })
    .fill(typed(from));
  await page
    .getByRole("textbox", { name: "End date", exact: true })
    .fill(typed(to));
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(scope.getByRole("button", { name: /^Valid Period/ })).toHaveText(
    validPeriodText(from, to),
  );
}

/** The text of a filled **Valid Period** field, e.g. "Dec 7 – Dec 9, 2026". */
export function validPeriodText(from: string, to: string) {
  const start = parseISO(from);
  const end = parseISO(to);
  return start.getFullYear() === end.getFullYear()
    ? `${format(start, "MMM d")} – ${format(end, "MMM d, yyyy")}`
    : `${format(start, "MMM d, yyyy")} – ${format(end, "MMM d, yyyy")}`;
}

/** The weekday names of the weekday buttons, Monday first. */
export const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export interface TemplateSession {
  title: string;
  /** `HH:mm` */
  start: string;
  end: string;
  slotMinutes: number;
  patientsPerSlot: number;
}

/**
 * Fills the **Create Schedule Template** sheet with one session and the
 * weekdays given (every day by default). Does not save.
 */
export async function fillCreateTemplateSheet(
  page: Page,
  {
    name,
    from,
    to,
    weekdays = WEEKDAYS,
    session,
  }: {
    name: string;
    from: string;
    to: string;
    weekdays?: readonly string[];
    session: TemplateSession;
  },
) {
  await scheduleButton(page, "Create Template").click();
  const sheet = page.getByRole("dialog", {
    name: "Create Schedule Template",
    exact: true,
  });
  await sheet.getByRole("textbox", { name: "Template Name *" }).fill(name);
  await fillValidPeriod(page, sheet, from, to);
  for (const day of weekdays) {
    await sheet.getByRole("button", { name: day, exact: true }).click();
  }
  await fillSession(sheet, session);
  return sheet;
}

/** Fills the (last) session form of a template sheet. */
export async function fillSession(scope: Locator, session: TemplateSession) {
  await scope
    .getByRole("textbox", { name: "Session Title *" })
    .last()
    .fill(session.title);
  await scope
    .getByRole("textbox", { name: "Start Time *" })
    .last()
    .fill(session.start);
  await scope
    .getByRole("textbox", { name: "End Time *" })
    .last()
    .fill(session.end);
  await scope
    .getByRole("spinbutton", { name: "Slot duration (mins.) *" })
    .last()
    .fill(String(session.slotMinutes));
  await scope
    .getByRole("spinbutton", { name: "Patients per Slot *" })
    .last()
    .fill(String(session.patientsPerSlot));
}
