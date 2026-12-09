import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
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

/** The local calendar date `days` from today, as "YYYY-MM-DD". */
function localDate(days = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
}

/** The first and last day of an order's fixed dates, as "YYYY-MM-DD". */
function datesOf(order: StoredOrder, step = 0) {
  const period = order.dosage_instruction[step].timing.repeat.bounds_period;
  return [period?.start.slice(0, 10), period?.end.slice(0, 10)];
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

/** Creates a medication template through the API, for the admin user. */
async function seedTemplate(
  name: string,
  medication: ReturnType<typeof order>,
) {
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

  test("copied dates that started before today move to start today", async ({
    page,
  }) => {
    const seeded = await seedOrders(patientId, encounterId, [
      // An 8-day course that is over.
      order(IBUPROFEN, {
        status: "ended",
        authoredOn: daysAgo(30),
        bounds: {
          bounds_period: { start: periodDate(30), end: periodDate(23, true) },
        },
      }),
      // A course that has not started yet.
      order(ASPIRIN, {
        status: "active",
        authoredOn: daysAgo(1),
        bounds: {
          bounds_period: { start: periodDate(-3), end: periodDate(-9, true) },
        },
      }),
    ]);

    await addFromHistory(page, [IBUPROFEN, ASPIRIN]);
    await save(page);

    const copies = (await listOrders(patientId, encounterId)).filter(
      (o) => !seeded.includes(o.id),
    );
    const copyOf = (medicine: Medicine) =>
      copies.find((c) => c.medication.code === medicine.code)!;
    expect(datesOf(copyOf(IBUPROFEN))).toEqual([localDate(0), localDate(7)]);
    expect(datesOf(copyOf(ASPIRIN))).toEqual([
      periodDate(-3).slice(0, 10),
      periodDate(-9).slice(0, 10),
    ]);
  });

  test("past dates applied from a template move to start today", async ({
    page,
  }) => {
    const templateName = `E2E Fixed dates ${faker.string.alphanumeric(8)}`;
    await seedTemplate(
      templateName,
      order(IBUPROFEN, {
        status: "active",
        authoredOn: daysAgo(30),
        bounds: {
          bounds_period: { start: periodDate(30), end: periodDate(23, true) },
        },
      }),
    );

    await applyTemplate(page, templateName);
    await save(page);

    const [copy] = await listOrders(patientId, encounterId);
    expect(datesOf(copy)).toEqual([localDate(0), localDate(7)]);
  });

  test("every step of a tapered course moves by the same number of days", async ({
    page,
  }) => {
    const taper = order(IBUPROFEN, {
      status: "ended",
      authoredOn: daysAgo(30),
      bounds: {
        bounds_period: { start: periodDate(30), end: periodDate(26, true) },
      },
    });
    const [firstStep] = taper.dosage_instruction;
    taper.dosage_instruction.push({
      ...firstStep,
      timing: {
        ...firstStep.timing,
        repeat: {
          ...firstStep.timing.repeat,
          bounds_period: { start: periodDate(25), end: periodDate(21, true) },
        },
      },
    });
    const seeded = await seedOrders(patientId, encounterId, [taper]);

    await addFromHistory(page, [IBUPROFEN]);
    await save(page);

    const [copy] = (await listOrders(patientId, encounterId)).filter(
      (o) => !seeded.includes(o.id),
    );
    expect(datesOf(copy, 0)).toEqual([localDate(0), localDate(4)]);
    expect(datesOf(copy, 1)).toEqual([localDate(5), localDate(9)]);
  });

  test("an as-needed copy's dates move too, and stay editable", async ({
    page,
  }) => {
    const seeded = await seedOrders(patientId, encounterId, [
      order(IBUPROFEN, {
        status: "active",
        authoredOn: daysAgo(30),
        bounds: {
          bounds_period: { start: periodDate(2), end: periodDate(-5, true) },
        },
        asNeeded: true,
      }),
    ]);

    await addFromHistory(page, [IBUPROFEN]);
    await expect(page.getByRole("textbox", { name: "Duration" })).toBeEnabled();
    await save(page);

    const [copy] = (await listOrders(patientId, encounterId)).filter(
      (o) => !seeded.includes(o.id),
    );
    expect(copy.dosage_instruction[0].as_needed_boolean).toBe(true);
    expect(datesOf(copy)).toEqual([localDate(0), localDate(7)]);
  });
});
