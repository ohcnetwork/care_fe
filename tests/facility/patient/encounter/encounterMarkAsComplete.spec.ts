import { faker } from "@faker-js/faker";
import { createTestEncounter } from "tests/helper/encounter";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { expectToast } from "tests/helper/ui";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";
import { expect, test, type Page, type Request, type Route } from "tests/test";

import type { EncounterRead } from "@/types/emr/encounter/encounter";
import type {
  AppointmentRead,
  AppointmentStatus,
  SchedulableResourceType,
} from "@/types/scheduling/schedule";

test.use({ storageState: "tests/.auth/user.json" });

const BATCH_PATH = "**/api/v1/batch_requests/";

interface BatchEntry {
  url: string;
  method: string;
  body: Record<string, unknown>;
}

function updatesUrl(patientId: string, encounterId: string, search = "") {
  return `/facility/${getFacilityId()}/patient/${patientId}/encounter/${encounterId}/updates${search}`;
}

// Records the completion batch without sending it to the backend.
async function captureBatches(
  page: Page,
  onBatch?: (route: Route) => Promise<void>,
) {
  const writes: Request[] = [];
  await page.route(BATCH_PATH, async (route) => {
    writes.push(route.request());
    await onBatch?.(route);
    await route.fulfill({ json: { results: [] } });
  });
  return writes;
}

const batchEntries = (request: Request): BatchEntry[] =>
  request.postDataJSON().requests;

/**
 * Waits until a shortcut runs again: `shortcutActionHandler` ignores a repeat
 * of the same shortcut within 300ms, even when the first press did nothing.
 */
async function settleShortcutDebounce(page: Page) {
  await page.evaluate(
    () => new Promise<void>((resolve) => setTimeout(resolve, 600)),
  );
}

async function fetchStatus(encounterId: string) {
  const response = await fetch(
    `${getApiUrl()}/api/v1/encounter/${encounterId}/`,
    { headers: getApiHeaders() },
  );
  expect(response.ok).toBe(true);
  return ((await response.json()) as { status: string }).status;
}

test.describe("Mark an encounter as complete", () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: "wait" });
  });

  test("completes from the Actions tab without a confirmation dialog", async ({
    page,
  }) => {
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    await page.goto(updatesUrl(patientId, encounterId));

    await page.getByRole("tab", { name: "Actions", exact: true }).click();
    await page
      .getByRole("tabpanel", { name: "Actions", exact: true })
      .getByRole("button", { name: "Complete Encounter", exact: true })
      .click();

    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expectToast(page, "Encounter Completed");
    await expect.poll(() => fetchStatus(encounterId)).toBe("completed");
  });

  test("sends one request when the Complete button is double-clicked", async ({
    page,
  }) => {
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const writes = await captureBatches(page, () => held);
    await page.goto(updatesUrl(patientId, encounterId));
    await page.getByRole("tab", { name: "Actions", exact: true }).click();

    const complete = page
      .getByRole("tabpanel", { name: "Actions", exact: true })
      .getByRole("button", { name: "Complete Encounter", exact: true });
    await complete.dblclick();

    await expect.poll(() => writes.length).toBe(1);
    release();
    // Once the first batch settles, the next click goes through.
    await expect
      .poll(async () => {
        await complete.click();
        return writes.length;
      })
      .toBeGreaterThanOrEqual(2);
    expect(batchEntries(writes[0])).toEqual([
      expect.objectContaining({
        url: `/api/v1/encounter/${encounterId}/`,
        method: "PUT",
        body: expect.objectContaining({ status: "completed" }),
      }),
    ]);
  });

  test("'m c' completes a planned encounter, which shows Start instead of Complete", async ({
    page,
  }) => {
    const { patientId, encounterId } = await createQuestionnaireEncounter(
      getFacilityId(),
      { status: "planned", start: new Date(Date.now() - 24 * 60 * 60 * 1000) },
    );
    const writes = await captureBatches(page);
    await page.goto(updatesUrl(patientId, encounterId));
    await expect(page.getByRole("tab", { name: "Overview" })).toBeVisible();

    await page.keyboard.press("m");
    await page.keyboard.press("c");

    await expect.poll(() => writes.length).toBe(1);
    expect(batchEntries(writes[0])).toEqual([
      expect.objectContaining({
        url: `/api/v1/encounter/${encounterId}/`,
        method: "PUT",
        body: expect.objectContaining({ status: "completed" }),
      }),
    ]);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
  });

  test("hides the appointment bar's encounter actions and ignores 'm c' while a past encounter is selected", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const pastEncounterId = await createTestEncounter(facilityId, patientId, {
      status: "completed",
      period: { start: yesterday, end: yesterday },
    });

    const appointmentId = faker.string.uuid();
    await page.route(
      (url) => url.pathname === `/api/v1/encounter/${encounterId}/`,
      async (route) => {
        if (route.request().method() !== "GET") return route.fallback();
        const response = await route.fetch();
        const encounter: EncounterRead = await response.json();
        const appointment: AppointmentRead = {
          id: appointmentId,
          facility: encounter.facility,
          patient: encounter.patient,
          resource_type: "practitioner" as SchedulableResourceType,
          resource: { ...encounter.created_by, id: faker.string.uuid() },
          status: "in_consultation" as AppointmentStatus,
          note: "Shortcut guard fixture",
          tags: [],
          booked_on: "2026-09-27T10:00:00Z",
          booked_by: encounter.created_by,
          created_by: encounter.created_by,
          updated_by: encounter.created_by,
          modified_date: "2026-09-27T10:00:00Z",
          token_slot: {
            id: faker.string.uuid(),
            start_datetime: "2026-09-27T10:00:00Z",
            end_datetime: "2026-09-27T10:30:00Z",
            allocated: 1,
            availability: {
              name: faker.word.words(2),
              tokens_per_slot: 1,
              schedule: { id: faker.string.uuid(), name: faker.word.words(2) },
            },
          },
          token: null,
        };
        await route.fulfill({ response, json: { ...encounter, appointment } });
      },
    );
    const writes = await captureBatches(page);

    await page.goto(
      updatesUrl(
        patientId,
        encounterId,
        `?selectedEncounter=${pastEncounterId}`,
      ),
    );
    await expect(
      page.getByText("Viewing another encounter", { exact: true }),
    ).toBeVisible();
    const bar = page.locator('[data-cy="encounter-appointment-bar"]');
    const barComplete = bar.getByRole("button", {
      name: "Complete",
      exact: true,
    });
    await expect(bar).toBeVisible();
    await expect(barComplete).toHaveCount(0);

    await page.keyboard.press("m");
    await page.keyboard.press("c");
    await settleShortcutDebounce(page);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    expect(writes).toHaveLength(0);

    await page
      .getByRole("button", { name: "Back to current encounter" })
      .click();
    await expect(
      page.getByText("Viewing another encounter", { exact: true }),
    ).toBeHidden();
    await expect(barComplete).toBeVisible();

    // On the current encounter the same keys close the encounter and its appointment.
    await page.keyboard.press("m");
    await page.keyboard.press("c");
    await expect.poll(() => writes.length).toBe(1);
    expect(batchEntries(writes[0])).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          url: `/api/v1/encounter/${encounterId}/`,
          body: expect.objectContaining({ status: "completed" }),
        }),
        expect.objectContaining({
          url: `/api/v1/facility/${facilityId}/appointments/${appointmentId}/`,
          body: expect.objectContaining({ status: "fulfilled" }),
        }),
      ]),
    );
  });
});
