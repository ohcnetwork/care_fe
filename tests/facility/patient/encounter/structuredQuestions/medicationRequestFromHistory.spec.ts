import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import { createTestEncounter } from "tests/helper/encounter";
import {
  createStatementViaApi,
  dosageInstruction,
  prescribeViaApi,
  type MedicationRequestStatus,
  type OrderOptions,
} from "tests/helper/medication";
import { createTestPatient } from "tests/helper/patient";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const ASPIRIN = { code: "319775004", display: "Aspirin 75 mg oral tablet" };
const DOXEPIN = { code: "444789000", display: "Doxepin 3 mg oral tablet" };
const IBUPROFEN = {
  code: "329652003",
  display: "Ibuprofen 200 mg oral tablet",
};

type Medicine = typeof ASPIRIN;

const PAST_DATES = "These dates are in the past";
const PAST_START = "The start date is in the past";

interface Bounds {
  bounds_duration?: { value: string; unit: string };
  bounds_period?: { start: string; end: string };
}

interface StoredOrder {
  id: string;
  status: string;
  note?: string | null;
  status_reason?: string | null;
  authored_on: string;
  medication: Medicine;
  dosage_instruction: {
    as_needed_boolean: boolean;
    timing: { repeat: Bounds };
  }[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

function daysAgo(days: number): string {
  return new Date(Date.now() - days * DAY_MS).toISOString();
}

/** A period bound is a calendar date stored at UTC midnight (or end of day). */
function periodBound(date: string, endOfDay = false): string {
  return `${date}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`;
}

/** A negative `daysBack` is a date in the future. */
function periodDate(daysBack: number, endOfDay = false): string {
  return periodBound(daysAgo(daysBack).slice(0, 10), endOfDay);
}

/** "2026-10-12": a day of the month that is `monthsBack` months before this one. */
function dayOfPastMonth(monthsBack: number, day: number): string {
  const now = new Date();
  const month = new Date(now.getFullYear(), now.getMonth() - monthsBack, 1);
  return `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** "Nov 2026": the date range picker's caption for a period bound's month. */
function monthLabel(periodBound: string): string {
  return new Date(`${periodBound.slice(0, 10)}T00:00:00`).toLocaleString(
    "en-US",
    { month: "short", year: "numeric" },
  );
}

function order(
  medicine: Medicine,
  {
    status,
    statusReason,
    authoredOn,
    bounds,
    asNeeded = false,
  }: {
    status: MedicationRequestStatus;
    statusReason?: string;
    authoredOn: string;
    bounds: Bounds;
    /** An as-needed (SOS) order: no frequency code, but still a course. */
    asNeeded?: boolean;
  },
): OrderOptions {
  // Twice a day, one tablet a dose
  return {
    medication: medicine,
    status,
    statusReason,
    authoredOn,
    bounds,
    asNeeded,
    frequency: "BID",
    dose: { value: "1" },
  };
}

/** Creates past orders for the encounter through the API; returns their ids. */
async function seedOrders(
  patientId: string,
  encounterId: string,
  orders: OrderOptions[],
): Promise<string[]> {
  const ids: string[] = [];
  for (const options of orders) {
    const { id } = await prescribeViaApi({
      patientId,
      encounterId,
      ...options,
    });
    ids.push(id);
  }
  return ids;
}

async function listOrders(
  patientId: string,
  encounterId: string,
): Promise<StoredOrder[]> {
  const response = await fetch(
    `${apiBaseUrl()}/api/v1/patient/${patientId}/medication/request/?encounter=${encounterId}&limit=50`,
    { headers: adminApiHeaders() },
  );
  if (!response.ok) {
    throw new Error(`Failed to list orders: ${response.status}`);
  }
  return ((await response.json()) as { results: StoredOrder[] }).results;
}

async function addFromHistory(
  page: Page,
  medicines: Medicine[],
  tab: "Past Prescriptions" | "Medication Statements" = "Past Prescriptions",
) {
  await page.getByRole("button", { name: "Medication History" }).click();
  const history = page.getByRole("dialog", { name: "Medication History" });
  if (tab !== "Past Prescriptions") {
    await history.getByRole("tab", { name: tab }).click();
  }
  for (const medicine of medicines) {
    await history
      .locator('[data-slot="table-body"] tr')
      .filter({ hasText: medicine.display })
      .getByRole("checkbox")
      .click();
  }
  await history.getByRole("button", { name: "Add Selected" }).click();
  await expect(history).toBeHidden();
}

/** Saves a medication template for the signed-in admin through the API. */
async function seedTemplate(name: string, options: OrderOptions) {
  const medication = {
    status: options.status,
    status_reason: options.statusReason,
    intent: "order",
    category: "inpatient",
    priority: "routine",
    do_not_perform: false,
    medication: { system: "http://snomed.info/sct", ...options.medication },
    authored_on: options.authoredOn,
    dosage_instruction: dosageInstruction(options),
  };
  const response = await fetch(
    `${apiBaseUrl()}/api/v1/questionnaire_response_template/`,
    {
      method: "POST",
      headers: adminApiHeaders(),
      body: JSON.stringify({
        name,
        description: "",
        facility: getFacilityId(),
        template_data: {
          medication_request: [medication],
          service_request: [],
        },
        users: ["admin"],
        facility_organizations: [],
      }),
    },
  );
  if (!response.ok) {
    throw new Error(
      `Failed to seed template: ${response.status} — ${await response.text()}`,
    );
  }
}

async function applyTemplate(page: Page, name: string) {
  await page.getByRole("button", { name: /^Templates/ }).click();
  const sheet = page.getByRole("dialog", { name: "Response Templates" });
  await sheet.getByPlaceholder("Search templates").fill(name);
  const apply = sheet.getByRole("button", { name: "Apply", exact: true });
  await expect(apply).toHaveCount(1);
  await apply.click();
  await expect(sheet).toBeHidden();
}

async function save(page: Page) {
  await page.getByRole("button", { name: "Save Changes" }).click();
  await expect(
    page.getByText("Questionnaire submitted successfully"),
  ).toBeVisible();
}

test.describe("Re-prescribing from medication history", () => {
  let patientId: string;
  let encounterId: string;

  test.beforeEach(async ({ page }) => {
    // History lists every order of the patient, so each test gets its own.
    const facilityId = getFacilityId();
    patientId = await createTestPatient("E2E Represcribe");
    encounterId = await createTestEncounter(facilityId, patientId);
    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/questionnaire/medication_request`,
    );
  });

  test("the copy is a new active order dated today with the same duration", async ({
    page,
  }) => {
    const seeded = await seedOrders(patientId, encounterId, [
      order(ASPIRIN, {
        status: "active",
        authoredOn: daysAgo(21),
        bounds: { bounds_duration: { value: "14", unit: "d" } },
      }),
      order(DOXEPIN, {
        status: "ended",
        statusReason: "altchoice",
        authoredOn: daysAgo(3),
        bounds: { bounds_duration: { value: "5", unit: "d" } },
      }),
    ]);
    const startedAt = Date.now();

    await addFromHistory(page, [ASPIRIN, DOXEPIN]);
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expect(
      page.getByText("Questionnaire submitted successfully"),
    ).toBeVisible();

    const copies = (await listOrders(patientId, encounterId)).filter(
      (o) => !seeded.includes(o.id),
    );
    expect(copies).toHaveLength(2);
    for (const copy of copies) {
      expect(copy.status).toBe("active");
      expect(copy.status_reason ?? null).toBeNull();
      // Dated when it was added from history, not when the old order was.
      expect(new Date(copy.authored_on).getTime()).toBeGreaterThan(
        startedAt - 60_000,
      );
    }
    const durationOf = (medicine: Medicine) =>
      copies.find((c) => c.medication.code === medicine.code)
        ?.dosage_instruction[0].timing.repeat.bounds_duration;
    expect(durationOf(ASPIRIN)).toEqual({ value: "14", unit: "d" });
    expect(durationOf(DOXEPIN)).toEqual({ value: "5", unit: "d" });
  });

  test("copied past dates get a warning and save as they are, from history and a template", async ({
    page,
  }) => {
    const period = { start: periodDate(30), end: periodDate(23, true) };
    const seeded = await seedOrders(patientId, encounterId, [
      order(IBUPROFEN, {
        status: "active",
        authoredOn: daysAgo(30),
        bounds: { bounds_period: period },
      }),
    ]);
    const templateName = `E2E Fixed dates ${faker.string.alphanumeric(8)}`;
    const pastDates = page.getByText(PAST_DATES);

    await addFromHistory(page, [IBUPROFEN]);
    await expect(pastDates).toHaveCount(1);
    await expect(
      page.getByRole("textbox", { name: "Duration" }),
    ).toHaveAccessibleDescription(PAST_DATES);

    await test.step("Save the copy as a new template", async () => {
      await page.getByRole("button", { name: "Medication actions" }).click();
      await page.getByRole("menuitem", { name: "Add to template" }).click();
      const dialog = page.getByRole("dialog", { name: "Add to template" });
      await dialog.getByRole("button", { name: /Create New Template/ }).click();
      await page
        .getByRole("textbox", { name: "Template Name" })
        .fill(templateName);
      await page.getByRole("button", { name: "Create Template" }).click();
      await expect(
        page.getByText(`Template "${templateName}" created with medication`),
      ).toBeVisible();
    });

    await test.step("Apply the template on top of the copy", async () => {
      await applyTemplate(page, templateName);
      await expect(page.getByRole("textbox", { name: "Duration" })).toHaveCount(
        2,
      );
      await expect(pastDates).toHaveCount(2);
    });

    await save(page);

    const copies = (await listOrders(patientId, encounterId)).filter(
      (o) => !seeded.includes(o.id),
    );
    expect(copies).toHaveLength(2);
    for (const copy of copies) {
      expect(copy.status).toBe("active");
      const { bounds_period } = copy.dosage_instruction[0].timing.repeat;
      expect(bounds_period?.start.slice(0, 10)).toBe(period.start.slice(0, 10));
      expect(bounds_period?.end.slice(0, 10)).toBe(period.end.slice(0, 10));
    }
  });

  test("other past dates can be picked for a copy", async ({ page }) => {
    // 1st to 8th of the month before last: the whole course is in the past.
    const period = {
      start: periodBound(dayOfPastMonth(2, 1)),
      end: periodBound(dayOfPastMonth(2, 8), true),
    };
    const seeded = await seedOrders(patientId, encounterId, [
      order(IBUPROFEN, {
        status: "active",
        authoredOn: daysAgo(60),
        bounds: { bounds_period: period },
      }),
    ]);

    await addFromHistory(page, [IBUPROFEN]);

    await test.step("Pick other past dates", async () => {
      await page.getByRole("textbox", { name: "Duration" }).click();
      const popover = page.locator('[data-slot="popover-content"]');
      // The calendar opens on the copied dates, not on today's month.
      await expect(popover.getByText(monthLabel(period.start))).toBeVisible();
      // The first click sets the start, the second the end.
      for (const day of [3, 12]) {
        await popover
          .locator(`[data-day="${dayOfPastMonth(2, day)}"] button`)
          .click();
      }
      await popover.getByRole("button", { name: "Apply" }).click();
    });

    await expect(page.getByText(PAST_DATES)).toBeVisible();

    await save(page);

    const [copy] = (await listOrders(patientId, encounterId)).filter(
      (o) => !seeded.includes(o.id),
    );
    const { bounds_period } = copy.dosage_instruction[0].timing.repeat;
    expect(bounds_period?.start.slice(0, 10)).toBe(dayOfPastMonth(2, 3));
    expect(bounds_period?.end.slice(0, 10)).toBe(dayOfPastMonth(2, 12));
  });

  test("a template row starts active, whatever status it was saved with", async ({
    page,
  }) => {
    const templateName = `E2E Completed ${faker.string.alphanumeric(8)}`;
    await seedTemplate(
      templateName,
      order(IBUPROFEN, {
        status: "completed",
        statusReason: "altchoice",
        authoredOn: daysAgo(30),
        bounds: { bounds_duration: { value: "5", unit: "d" } },
      }),
    );

    await test.step("Apply the template", async () => {
      await applyTemplate(page, templateName);
      // An inactive row would be read-only.
      await expect(
        page.getByRole("textbox", { name: "Duration" }),
      ).toBeEnabled();
    });

    await save(page);

    const [copy] = await listOrders(patientId, encounterId);
    expect(copy.status).toBe("active");
    expect(copy.status_reason ?? null).toBeNull();
  });

  test("on a phone, a collapsed copy shows the warning too", async ({
    page,
  }) => {
    const period = { start: periodDate(30), end: periodDate(23, true) };
    await seedOrders(
      patientId,
      encounterId,
      [IBUPROFEN, ASPIRIN].map((medicine) =>
        order(medicine, {
          status: "active",
          authoredOn: daysAgo(30),
          bounds: { bounds_period: period },
        }),
      ),
    );

    await addFromHistory(page, [IBUPROFEN, ASPIRIN]);
    await page.setViewportSize({ width: 375, height: 812 });

    // Only the first copy opens; the other one shows a summary.
    const collapsedCard = page
      .getByRole("button", { name: "Expand medication" })
      .locator('xpath=ancestor::*[@data-slot="card"][1]');
    await expect(collapsedCard).toHaveCount(1);
    await expect(collapsedCard.getByText(PAST_DATES)).toBeVisible();
    // The open copy's Duration is a button on a phone.
    await expect(
      page.getByRole("combobox", { name: "Duration" }),
    ).toHaveAccessibleDescription(PAST_DATES);
  });

  test("an as-needed copy saves with its past dates kept", async ({ page }) => {
    const period = { start: periodDate(30), end: periodDate(23, true) };
    const seeded = await seedOrders(patientId, encounterId, [
      order(IBUPROFEN, {
        status: "active",
        authoredOn: daysAgo(30),
        bounds: { bounds_period: period },
        asNeeded: true,
      }),
    ]);

    await addFromHistory(page, [IBUPROFEN]);
    await expect(page.getByRole("textbox", { name: "Duration" })).toBeEnabled();
    await expect(page.getByText(PAST_DATES)).toBeVisible();

    await save(page);

    const [copy] = (await listOrders(patientId, encounterId)).filter(
      (o) => !seeded.includes(o.id),
    );
    const [instruction] = copy.dosage_instruction;
    expect(instruction.as_needed_boolean).toBe(true);
    const { bounds_period } = instruction.timing.repeat;
    expect(bounds_period?.start.slice(0, 10)).toBe(period.start.slice(0, 10));
    expect(bounds_period?.end.slice(0, 10)).toBe(period.end.slice(0, 10));
  });

  test("a medication statement copies only the medicine and its note", async ({
    page,
  }) => {
    const note = `Taken for sleep ${faker.string.alphanumeric(6)}`;
    const statement = await createStatementViaApi({
      patientId,
      encounterId,
      medication: DOXEPIN,
      dosageText: "1 tablet at night",
      note,
    });

    await addFromHistory(page, [DOXEPIN], "Medication Statements");

    await test.step("The copy has the medicine and note but no dose or frequency", async () => {
      await expect(
        page.getByText(DOXEPIN.display, { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("textbox", { name: "Enter additional notes" }),
      ).toHaveValue(note);
      await expect(
        page.getByRole("combobox", { name: "Enter a number..." }),
      ).toHaveValue("");
      await expect(
        page.getByRole("combobox").filter({ hasText: "eg. 1-0-1" }),
      ).toBeVisible();
    });

    await test.step("Dose and frequency must be filled before saving", async () => {
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expect(
        page.getByText("Dosage*This field is required"),
      ).toBeVisible();
      await expect(
        page.getByText("Frequency*eg. 1-0-1This field"),
      ).toBeVisible();
      expect(await listOrders(patientId, encounterId)).toHaveLength(0);
    });

    await test.step("Once filled, it saves as an order with the note", async () => {
      await page.getByRole("combobox", { name: "Enter a number..." }).fill("1");
      await page
        .getByRole("option", { name: "1 tablets", exact: true })
        .click();
      await page.getByRole("combobox").filter({ hasText: "eg. 1-0-1" }).click();
      await page.getByPlaceholder("Type eg. 1-0-1").fill("1-0-1");
      await page
        .getByRole("option", { name: "1-0-1 (Twice a day)", exact: true })
        .click();
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expect(
        page.getByText("Questionnaire submitted successfully"),
      ).toBeVisible();
    });

    const [copy] = await listOrders(patientId, encounterId);
    expect(copy.medication.code).toBe(DOXEPIN.code);
    expect(copy.status).toBe("active");
    expect(copy.note).toBe(note);
    // The statement itself is left as it was.
    const source = await apiRequest<{ status: string; note: string }>(
      "GET",
      `/api/v1/patient/${patientId}/medication/statement/${statement.id}/`,
    );
    expect(source.status).toBe("active");
    expect(source.note).toBe(note);
  });

  test("entered-in-error records are not offered and the copied order is left unchanged", async ({
    page,
  }) => {
    const [ended] = await seedOrders(patientId, encounterId, [
      order(DOXEPIN, {
        status: "ended",
        statusReason: "altchoice",
        authoredOn: daysAgo(3),
        bounds: { bounds_duration: { value: "5", unit: "d" } },
      }),
      order(ASPIRIN, {
        status: "entered_in_error",
        authoredOn: daysAgo(2),
        bounds: { bounds_duration: { value: "5", unit: "d" } },
      }),
    ]);
    await createStatementViaApi({
      patientId,
      encounterId,
      medication: IBUPROFEN,
      status: "entered_in_error",
    });
    await createStatementViaApi({
      patientId,
      encounterId,
      medication: DOXEPIN,
    });

    await page.getByRole("button", { name: "Medication History" }).click();
    const history = page.getByRole("dialog", { name: "Medication History" });
    const rows = history.locator('[data-slot="table-body"] tr');

    await test.step("Past Prescriptions leaves out the entered-in-error order", async () => {
      await expect(rows.filter({ hasText: DOXEPIN.display })).toHaveCount(1);
      await expect(rows.filter({ hasText: ASPIRIN.display })).toHaveCount(0);
    });

    await test.step("Medication Statements leaves out the entered-in-error statement", async () => {
      await history.getByRole("tab", { name: "Medication Statements" }).click();
      await expect(rows.filter({ hasText: DOXEPIN.display })).toHaveCount(1);
      await expect(rows.filter({ hasText: IBUPROFEN.display })).toHaveCount(0);
      await history.getByRole("tab", { name: "Past Prescriptions" }).click();
      await expect(rows.filter({ hasText: DOXEPIN.display })).toHaveCount(1);
    });

    await test.step("Copying the ended order leaves it ended", async () => {
      await rows
        .filter({ hasText: DOXEPIN.display })
        .getByRole("checkbox")
        .click();
      await history.getByRole("button", { name: "Add Selected" }).click();
      await expect(history).toBeHidden();
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expect(
        page.getByText("Questionnaire submitted successfully"),
      ).toBeVisible();
      const doxepinOrders = (await listOrders(patientId, encounterId)).filter(
        (o) => o.medication.code === DOXEPIN.code,
      );
      expect(doxepinOrders).toHaveLength(2);
      const source = doxepinOrders.find((o) => o.id === ended);
      expect(source?.status).toBe("ended");
      expect(source?.status_reason).toBe("altchoice");
    });
  });

  test("an as-needed copy's dates can be changed", async ({ page }) => {
    const period = { start: periodDate(2), end: periodDate(-5, true) };
    const seeded = await seedOrders(patientId, encounterId, [
      order(IBUPROFEN, {
        status: "active",
        authoredOn: daysAgo(30),
        bounds: { bounds_period: period },
        asNeeded: true,
      }),
    ]);
    const pastStart = page.getByText(PAST_START);

    await addFromHistory(page, [IBUPROFEN]);
    await expect(pastStart).toBeVisible();

    await test.step("Replace the dates with a duration", async () => {
      const duration = page.getByRole("textbox", { name: "Duration" });
      await expect(duration).toBeEnabled();
      await duration.click();
      await duration.fill("7 days");
      await page
        .locator('[data-slot="popover-content"]')
        .getByRole("button", { name: "7 days", exact: true })
        .click();
      await expect(pastStart).toHaveCount(0);
    });

    await save(page);

    const [copy] = (await listOrders(patientId, encounterId)).filter(
      (o) => !seeded.includes(o.id),
    );
    const [instruction] = copy.dosage_instruction;
    expect(instruction.as_needed_boolean).toBe(true);
    expect(instruction.timing.repeat.bounds_duration).toEqual({
      value: "7",
      unit: "d",
    });
    // The fixed dates take precedence, so they must be gone.
    expect(instruction.timing.repeat.bounds_period ?? null).toBeNull();
  });
});
