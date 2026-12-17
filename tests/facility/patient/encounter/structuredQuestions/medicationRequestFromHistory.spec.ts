import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import { createTestEncounter } from "tests/helper/encounter";
import {
  createStatementViaApi,
  prescribeViaApi,
  type MedicationRequestStatus,
  type OrderOptions,
} from "tests/helper/medication";
import {
  closeMedicationSearch,
  setDose,
  setDuration,
  setFrequency,
} from "tests/helper/medicationRequest";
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

const CONFIRM_DATES = "Confirm the copied dates";
const DATES_ENDED = "These dates have ended. Pick new dates.";

function daysAgo(days: number): string {
  return new Date(Date.now() - days * DAY_MS).toISOString();
}

/**
 * A period bound is a calendar date stored at UTC midnight (or end of day).
 * A negative `daysBack` is a date in the future.
 */
function periodDate(daysBack: number, endOfDay = false): string {
  const date = daysAgo(daysBack).slice(0, 10);
  return `${date}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`;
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

/** Opens the Medication History dialog of an empty form. */
async function openHistory(page: Page) {
  // The desktop add field opens by itself on an empty form; a phone's doesn't.
  if ((page.viewportSize()?.width ?? 0) >= 768) {
    await closeMedicationSearch(page);
  }
  await page.getByRole("button", { name: "Medication History" }).click();
  return page.getByRole("dialog", { name: "Medication History" });
}

async function addFromHistory(
  page: Page,
  medicines: Medicine[],
  tab: "Past Prescriptions" | "Medication Statements" = "Past Prescriptions",
) {
  const history = await openHistory(page);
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

  test("copied dates that have ended must be replaced before saving", async ({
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

    await addFromHistory(page, [IBUPROFEN]);
    const datesEnded = page.getByText(DATES_ENDED);
    await expect(datesEnded).toBeVisible();

    await test.step("Saving is blocked", async () => {
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expect(page.getByText("Validation failed")).toBeVisible();
      expect(await listOrders(patientId, encounterId)).toHaveLength(1);
    });

    await test.step("Keeping the ended dates does not clear the prompt", async () => {
      const duration = page.getByRole("combobox", { name: "Duration" });
      await duration.click();
      const popover = page.locator('[data-slot="popover-content"]');
      // The calendar opens on the copied dates, not on today's month.
      await expect(popover.getByText(monthLabel(period.start))).toBeVisible();
      await popover.getByRole("button", { name: "Apply" }).click();
      await expect(datesEnded.first()).toBeVisible();
    });

    await test.step("Replace the dates with a duration", async () => {
      await setDuration(page, IBUPROFEN.display, "7 days");
      await expect(datesEnded).toHaveCount(0);
    });

    await page.getByRole("button", { name: "Save Changes" }).click();
    await expect(
      page.getByText("Questionnaire submitted successfully"),
    ).toBeVisible();

    const [copy] = (await listOrders(patientId, encounterId)).filter(
      (o) => !seeded.includes(o.id),
    );
    const { repeat } = copy.dosage_instruction[0].timing;
    expect(repeat.bounds_duration).toEqual({ value: "7", unit: "d" });
    expect(repeat.bounds_period ?? null).toBeNull();
  });

  test("fixed dates reused through a template still need confirmation", async ({
    page,
  }) => {
    await seedOrders(patientId, encounterId, [
      order(IBUPROFEN, {
        status: "active",
        authoredOn: daysAgo(30),
        bounds: {
          bounds_period: { start: periodDate(30), end: periodDate(23, true) },
        },
      }),
    ]);
    const templateName = `E2E Fixed dates ${faker.string.alphanumeric(8)}`;

    await addFromHistory(page, [IBUPROFEN]);
    const datesEnded = page.getByText(DATES_ENDED);
    await expect(datesEnded).toHaveCount(1);

    await test.step("Save the unconfirmed copy as a new template", async () => {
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
      await page.getByRole("button", { name: /^Templates/ }).click();
      const sheet = page.getByRole("dialog", { name: "Response Templates" });
      await sheet.getByPlaceholder("Search templates").fill(templateName);
      const apply = sheet.getByRole("button", { name: "Apply", exact: true });
      await expect(apply).toHaveCount(1);
      await apply.click();
      await expect(sheet).toBeHidden();
    });

    // Both the copy and the template's row ask for the dates again.
    await expect(datesEnded).toHaveCount(2);
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expect(page.getByText("Validation failed")).toBeVisible();
    expect(await listOrders(patientId, encounterId)).toHaveLength(1);
  });

  test("an as-needed order's current copied dates can be confirmed", async ({
    page,
  }) => {
    const period = { start: periodDate(2), end: periodDate(-5, true) };
    const seeded = await seedOrders(patientId, encounterId, [
      order(IBUPROFEN, {
        status: "active",
        authoredOn: daysAgo(30),
        bounds: { bounds_period: period },
        asNeeded: true,
      }),
    ]);

    await addFromHistory(page, [IBUPROFEN]);
    const confirmDates = page.getByText(CONFIRM_DATES);
    await expect(confirmDates).toBeVisible();

    const duration = page.getByRole("combobox", { name: "Duration" });
    await expect(duration).toBeEnabled();
    await duration.click();
    await page
      .locator('[data-slot="popover-content"]')
      .getByRole("button", { name: "Apply" })
      .click();
    await expect(confirmDates).toHaveCount(0);

    await page.getByRole("button", { name: "Save Changes" }).click();
    await expect(
      page.getByText("Questionnaire submitted successfully"),
    ).toBeVisible();

    const [copy] = (await listOrders(patientId, encounterId)).filter(
      (o) => !seeded.includes(o.id),
    );
    expect(copy.status).toBe("active");
    const [instruction] = copy.dosage_instruction;
    expect(instruction.as_needed_boolean).toBe(true);
    expect(instruction.timing.repeat.bounds_period?.start.slice(0, 10)).toBe(
      period.start.slice(0, 10),
    );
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

    const dose = page.getByRole("combobox", {
      name: `Dose, ${DOXEPIN.display}`,
    });
    const frequency = page.getByRole("combobox", {
      name: new RegExp(`^Frequency, ${DOXEPIN.display}:`),
    });
    // The cell of a field, found from the medicine's row.
    const cellOf = (field: Locator) =>
      page
        .getByRole("row", { name: new RegExp(DOXEPIN.display) })
        .first()
        .getByRole("cell")
        .filter({ has: field });

    await test.step("The copy has the medicine and note but no dose or frequency", async () => {
      await expect(dose).toHaveValue("");
      await expect(frequency).toHaveAccessibleName(
        `Frequency, ${DOXEPIN.display}: Select frequency…`,
      );
      // The copy is the active row, so its note shows in the field.
      await expect(
        page.getByRole("textbox", { name: `Note, ${DOXEPIN.display}` }),
      ).toHaveValue(note);
    });

    await test.step("Dose and frequency must be filled before saving", async () => {
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expect(dose).toHaveAttribute("aria-invalid", "true");
      await expect(cellOf(dose).getByRole("alert")).toHaveText(
        "This field is required",
      );
      await expect(cellOf(frequency).getByRole("alert")).toHaveText(
        "This field is required",
      );
      expect(await listOrders(patientId, encounterId)).toHaveLength(0);
    });

    await test.step("Once filled, it saves as an order with the note", async () => {
      await setDose(page, DOXEPIN.display, 1, "tablets");
      await setFrequency(page, DOXEPIN.display, "1-0-1", "1-0-1 (Twice a day)");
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

    const history = await openHistory(page);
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

  test.describe("on a phone", () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test("points to the medicine whose copied dates need attention", async ({
      page,
    }) => {
      await seedOrders(patientId, encounterId, [
        order(ASPIRIN, {
          status: "active",
          authoredOn: daysAgo(21),
          bounds: { bounds_duration: { value: "14", unit: "d" } },
        }),
        order(IBUPROFEN, {
          status: "active",
          authoredOn: daysAgo(30),
          bounds: {
            bounds_period: { start: periodDate(30), end: periodDate(23, true) },
          },
        }),
        order(DOXEPIN, {
          status: "active",
          authoredOn: daysAgo(3),
          bounds: { bounds_duration: { value: "5", unit: "d" } },
        }),
      ]);

      await addFromHistory(page, [ASPIRIN, IBUPROFEN, DOXEPIN]);

      // The editor opens on the flagged copy, which is neither the first
      // medicine added nor the last.
      const editor = page.getByRole("dialog", { name: IBUPROFEN.display });
      await expect(editor.getByText(DATES_ENDED)).toBeVisible();
      await expect(
        editor.getByRole("button", { name: "Previous medicine" }),
      ).toBeEnabled();
      await expect(
        editor.getByRole("button", { name: "Next medicine" }),
      ).toBeEnabled();
      await editor.getByRole("button", { name: "Done" }).click();
      await expect(editor).toBeHidden();

      await page.getByRole("button", { name: "Save Changes" }).click();
      await expect(
        page
          .getByRole("alert")
          .filter({ hasText: `${IBUPROFEN.display}: ${DATES_ENDED}` }),
      ).toBeVisible();
    });
  });
});
