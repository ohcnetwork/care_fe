import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import {
  closeMedicationSearch,
  setDuration,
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
    status: string;
    statusReason?: string;
    authoredOn: string;
    bounds: Bounds;
    /** An as-needed (SOS) order: no frequency code, but still a course. */
    asNeeded?: boolean;
  },
) {
  return {
    status,
    status_reason: statusReason,
    intent: "order",
    category: "inpatient",
    priority: "routine",
    do_not_perform: false,
    medication: { system: "http://snomed.info/sct", ...medicine },
    authored_on: authoredOn,
    dosage_instruction: [
      {
        as_needed_boolean: asNeeded,
        timing: {
          ...(!asNeeded && {
            code: {
              system:
                "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
              code: "BID",
              display: "Two times a day",
            },
          }),
          repeat: { frequency: 2, period: "1", period_unit: "d", ...bounds },
        },
        dose_and_rate: {
          type: "ordered",
          dose_quantity: {
            value: "1",
            unit: {
              system: "http://unitsofmeasure.org",
              code: "{tbl}",
              display: "tablets",
            },
          },
        },
      },
    ],
  };
}

/** Creates past orders for the encounter through the API; returns their ids. */
async function seedOrders(
  patientId: string,
  encounterId: string,
  orders: ReturnType<typeof order>[],
): Promise<string[]> {
  const response = await fetch(
    `${apiBaseUrl()}/api/v1/patient/${patientId}/medication/request/upsert/`,
    {
      method: "POST",
      headers: adminApiHeaders(),
      body: JSON.stringify({
        datapoints: orders.map((o) => ({
          ...o,
          encounter: encounterId,
          create_prescription: {
            alternate_identifier: `E2E-${faker.string.alphanumeric(10)}`,
          },
        })),
      }),
    },
  );
  if (!response.ok) {
    throw new Error(
      `Failed to seed orders: ${response.status} — ${await response.text()}`,
    );
  }
  return ((await response.json()) as { id: string }[]).map((o) => o.id);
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

async function addFromHistory(page: Page, medicines: Medicine[]) {
  // The desktop add field opens by itself on an empty form; a phone's doesn't.
  if ((page.viewportSize()?.width ?? 0) >= 768) {
    await closeMedicationSearch(page);
  }
  await page.getByRole("button", { name: "Medication History" }).click();
  const history = page.getByRole("dialog", { name: "Medication History" });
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
