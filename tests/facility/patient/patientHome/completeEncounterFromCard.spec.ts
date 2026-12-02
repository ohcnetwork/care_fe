import type { EncounterRead } from "@/types/emr/encounter/encounter";
import type {
  AppointmentRead,
  AppointmentStatus,
  SchedulableResourceType,
} from "@/types/scheduling/schedule";
import type { TokenStatus } from "@/types/tokens/token/token";
import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// The gear on an encounter card (EncounterActions) completes an active
// encounter, as Mark as Complete does on the encounter page.

async function openPatientHome(page: Page, patientId: string) {
  const response = await fetch(`${apiBaseUrl()}/api/v1/patient/${patientId}/`, {
    headers: adminApiHeaders(),
  });
  expect(response.ok).toBe(true);
  const patient = (await response.json()) as {
    phone_number: string;
    date_of_birth: string;
  };
  const search = new URLSearchParams({
    phone_number: patient.phone_number,
    year_of_birth: patient.date_of_birth.slice(0, 4),
    partial_id: patientId.slice(0, 5),
  });
  await page.goto(`/facility/${getFacilityId()}/patients/home?${search}`);
}

async function getEncounterStatus(encounterId: string) {
  const response = await fetch(
    `${apiBaseUrl()}/api/v1/encounter/${encounterId}/`,
    { headers: adminApiHeaders() },
  );
  expect(response.ok).toBe(true);
  return ((await response.json()) as { status: string }).status;
}

test.describe("Complete an encounter from its card", () => {
  test("completes an active encounter from patient home", async ({ page }) => {
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    await openPatientHome(page, patientId);

    await page.getByRole("button", { name: "Encounter Actions" }).click();
    await page.getByRole("menuitem", { name: "Complete Encounter" }).click();

    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText(
      "Are you sure you would like to mark this encounter as complete?",
    );
    await dialog.getByRole("button", { name: "Mark as Complete" }).click();

    await expectToast(page, "Encounter Completed");
    await expect.poll(() => getEncounterStatus(encounterId)).toBe("completed");
    // The Active list refreshes without the completed encounter.
    await expect(
      page.getByRole("button", { name: "Encounter Actions" }),
    ).toHaveCount(0);
  });

  test("shows the encounter completed when the list cannot refetch", async ({
    page,
  }) => {
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    await openPatientHome(page, patientId);

    await page.getByRole("button", { name: "Encounter Actions" }).click();
    await page.getByRole("menuitem", { name: "Complete Encounter" }).click();

    // Enter confirms: the dialog opens on Mark as Complete, not on Cancel.
    const confirm = page
      .getByRole("alertdialog")
      .getByRole("button", { name: /^Mark as Complete/ });
    await expect(confirm).toBeFocused();

    // A user whose access to the patient came through this encounter loses
    // it once the encounter closes, so the list's refetch is refused.
    await page.route(
      (url) =>
        url.pathname === "/api/v1/encounter/" &&
        url.searchParams.get("patient") === patientId,
      (route) =>
        route.fulfill({
          status: 403,
          json: { detail: "User cannot access patient" },
        }),
    );
    await page.keyboard.press("Enter");

    await expectToast(page, "Encounter Completed");
    await expect.poll(() => getEncounterStatus(encounterId)).toBe("completed");
    const badge = (text: string) =>
      page.locator('[data-slot="badge"]').filter({ hasText: text });
    await expect(badge("Completed")).toBeVisible();
    await expect(badge("In Progress")).toHaveCount(0);
  });

  test("warns and closes the active token when the appointment is already fulfilled", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);

    const appointmentId = faker.string.uuid();
    const tokenId = faker.string.uuid();
    const queueId = faker.string.uuid();

    await page.route(
      (url) => url.pathname === `/api/v1/encounter/${encounterId}/`,
      async (route) => {
        if (route.request().method() !== "GET") {
          await route.continue();
          return;
        }

        const response = await route.fetch();
        const encounter: EncounterRead = await response.json();

        const appointment: AppointmentRead = {
          id: appointmentId,
          facility: encounter.facility,
          patient: encounter.patient,
          resource_type: "practitioner" as SchedulableResourceType.Practitioner,
          resource: {
            ...encounter.created_by,
            id: faker.string.uuid(),
          },
          status: "fulfilled" as AppointmentStatus.FULFILLED,
          note: "Card completion regression test",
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
              name: "Test availability",
              tokens_per_slot: 1,
              schedule: {
                id: faker.string.uuid(),
                name: "Test schedule",
              },
            },
          },
          token: {
            id: tokenId,
            number: 7,
            note: "Active token regression fixture",
            status: "IN_PROGRESS" as TokenStatus,
            category: {
              id: faker.string.uuid(),
              name: "General",
              shorthand: "OP",
              default: true,
              resource_type:
                "practitioner" as SchedulableResourceType.Practitioner,
            },
            queue: {
              id: queueId,
              name: "Test queue",
              date: "2026-09-27",
              is_primary: true,
              system_generated: false,
            },
          },
        };

        await route.fulfill({
          response,
          json: { ...encounter, appointment },
        });
      },
    );

    await openPatientHome(page, patientId);

    await page.getByRole("button", { name: "Encounter Actions" }).click();
    await page.getByRole("menuitem", { name: "Complete Encounter" }).click();

    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByText("This action will close the Token and Encounter", {
        exact: true,
      }),
    ).toBeVisible();

    type CapturedBatchRequest = {
      url: string;
      method: string;
      reference_id: string;
      body: { status: string };
    };

    await page.route("**/api/v1/batch_requests/", async (route) => {
      const { requests } = route.request().postDataJSON() as {
        requests: CapturedBatchRequest[];
      };

      await route.fulfill({
        json: {
          results: requests.map(({ reference_id }) => ({
            reference_id,
            status_code: 200,
            data: {},
          })),
        },
      });
    });

    const batchRequestPromise = page.waitForRequest(
      "**/api/v1/batch_requests/",
    );

    await dialog.getByRole("button", { name: /Mark as Complete/ }).click();

    const batchRequest = await batchRequestPromise;
    expect(batchRequest.method()).toBe("POST");

    const { requests } = batchRequest.postDataJSON() as {
      requests: CapturedBatchRequest[];
    };

    expect(requests).toHaveLength(2);
    expect(requests).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          url: `/api/v1/encounter/${encounterId}/`,
          method: "PUT",
          reference_id: "encounter-closed",
          body: expect.objectContaining({ status: "completed" }),
        }),
        expect.objectContaining({
          url: `/api/v1/facility/${facilityId}/token/queue/${queueId}/token/${tokenId}/`,
          method: "PUT",
          reference_id: "token-closed",
          body: expect.objectContaining({ status: "FULFILLED" }),
        }),
      ]),
    );
    expect(requests.map(({ reference_id }) => reference_id)).not.toContain(
      "appointment-closed",
    );
  });

  test("sends an inpatient encounter to the discharge form", async ({
    page,
  }) => {
    const { patientId, encounterId } = await createQuestionnaireEncounter(
      getFacilityId(),
      { encounterClass: "imp" },
    );
    await openPatientHome(page, patientId);

    await page.getByRole("button", { name: "Encounter Actions" }).click();
    await expect(
      page.getByRole("menuitem", { name: "Complete Encounter" }),
    ).toHaveCount(0);
    await page.getByRole("menuitem", { name: "Mark for discharge" }).click();

    await expect(page).toHaveURL(
      new RegExp(
        `/encounter/${encounterId}/questionnaire/encounter\\?toDischarge=true`,
      ),
    );
    expect(await getEncounterStatus(encounterId)).toBe("in_progress");
  });
});
