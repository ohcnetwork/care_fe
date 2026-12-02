import type { EncounterRead } from "@/types/emr/encounter/encounter";
import type {
  AppointmentRead,
  AppointmentStatus,
  SchedulableResourceType,
} from "@/types/scheduling/schedule";
import type { TokenStatus } from "@/types/tokens/token/token";
import { faker } from "@faker-js/faker";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Encounter completion warning", () => {
  async function openEncounter(
    page: Page,
    appointmentStatus?: AppointmentStatus,
    includeToken = false,
  ): Promise<{
    dialog: Locator;
    facilityId: string;
    encounterId: string;
    appointmentId?: string;
    tokenId?: string;
    queueId?: string;
  }> {
    const facilityId = getFacilityId();

    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);

    const appointmentId = appointmentStatus ? faker.string.uuid() : undefined;
    const tokenId = includeToken ? faker.string.uuid() : undefined;
    const queueId = includeToken ? faker.string.uuid() : undefined;

    if (appointmentStatus) {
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
            id: appointmentId!,
            facility: encounter.facility,
            patient: encounter.patient,
            resource_type:
              "practitioner" as SchedulableResourceType.Practitioner,
            resource: {
              ...encounter.created_by,
              id: faker.string.uuid(),
            },
            status: appointmentStatus,
            note: "Completion warning test fixture",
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
            token: includeToken
              ? {
                  id: tokenId!,
                  number: 7,
                  note: "Completion warning token fixture",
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
                    id: queueId!,
                    name: "Test queue",
                    date: "2026-09-27",
                    is_primary: true,
                    system_generated: false,
                  },
                }
              : null,
          };

          await route.fulfill({
            response,
            json: {
              ...encounter,
              appointment,
            },
          });
        },
      );
    }

    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/updates`,
    );

    await page
      .getByRole("button", { name: "Mark as Completed" })
      .evaluate((element: HTMLButtonElement) => element.click());

    return {
      dialog: page.getByRole("alertdialog", {
        name: "Mark as Complete",
      }),
      facilityId,
      encounterId,
      appointmentId,
      tokenId,
      queueId,
    };
  }

  test("does not show a warning when the encounter has no appointment", async ({
    page,
  }) => {
    const { dialog } = await openEncounter(page);

    await expect(dialog).toBeVisible();

    // Ensures no warning is displayed, including older warning wording.
    await expect(dialog.getByText(/This action will close/)).toHaveCount(0);
  });

  test("shows the appointment warning when an active appointment is linked", async ({
    page,
  }) => {
    const { dialog } = await openEncounter(
      page,
      "in_consultation" as AppointmentStatus.IN_CONSULTATION,
    );

    await expect(dialog).toBeVisible();

    await expect(
      dialog.getByText("This action will close the Appointment and Encounter", {
        exact: true,
      }),
    ).toBeVisible();

    await expect(
      dialog.getByText(
        "This action will close Appointment, Token and Encounter",
        { exact: true },
      ),
    ).toHaveCount(0);

    await expect(
      dialog.getByText("This action will close the Token and Encounter", {
        exact: true,
      }),
    ).toHaveCount(0);
  });

  test("shows the combined warning and sends all close requests when an active appointment and token are linked", async ({
    page,
  }) => {
    const { dialog, facilityId, encounterId, appointmentId, tokenId, queueId } =
      await openEncounter(
        page,
        "in_consultation" as AppointmentStatus.IN_CONSULTATION,
        true,
      );

    await expect(dialog).toBeVisible();

    await expect(
      dialog.getByText(
        "This action will close Appointment, Token and Encounter",
        { exact: true },
      ),
    ).toBeVisible();

    await expect(
      dialog.getByText("This action will close the Appointment and Encounter", {
        exact: true,
      }),
    ).toHaveCount(0);

    await expect(
      dialog.getByText("This action will close the Token and Encounter", {
        exact: true,
      }),
    ).toHaveCount(0);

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
    expect(new URL(batchRequest.url()).pathname).toBe(
      "/api/v1/batch_requests/",
    );
    const { requests } = batchRequest.postDataJSON() as {
      requests: CapturedBatchRequest[];
    };

    expect(requests).toHaveLength(3);

    expect(requests).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          url: `/api/v1/encounter/${encounterId}/`,
          method: "PUT",
          reference_id: "encounter-closed",
          body: expect.objectContaining({ status: "completed" }),
        }),
        expect.objectContaining({
          url: `/api/v1/facility/${facilityId}/appointments/${appointmentId}/`,
          method: "PUT",
          reference_id: "appointment-closed",
          body: expect.objectContaining({ status: "fulfilled" }),
        }),
        expect.objectContaining({
          url: `/api/v1/facility/${facilityId}/token/queue/${queueId}/token/${tokenId}/`,
          method: "PUT",
          reference_id: "token-closed",
          body: expect.objectContaining({ status: "FULFILLED" }),
        }),
      ]),
    );
  });

  test("does not show a warning when the linked appointment is already fulfilled", async ({
    page,
  }) => {
    const { dialog } = await openEncounter(
      page,
      "fulfilled" as AppointmentStatus.FULFILLED,
    );

    await expect(dialog).toBeVisible();

    // Also catches the old warning wording used in develop.
    await expect(dialog.getByText(/This action will close/)).toHaveCount(0);
  });

  test("shows the token-only warning when the appointment is fulfilled and the token is active", async ({
    page,
  }) => {
    const { dialog } = await openEncounter(
      page,
      "fulfilled" as AppointmentStatus.FULFILLED,
      true,
    );

    await expect(dialog).toBeVisible();

    await expect(
      dialog.getByText("This action will close the Token and Encounter", {
        exact: true,
      }),
    ).toBeVisible();

    await expect(
      dialog.getByText("This action will close the Appointment and Encounter", {
        exact: true,
      }),
    ).toHaveCount(0);

    await expect(
      dialog.getByText(
        "This action will close Appointment, Token and Encounter",
        { exact: true },
      ),
    ).toHaveCount(0);
  });
});
