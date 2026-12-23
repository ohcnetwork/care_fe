import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import { createFacility } from "tests/helper/facilitySeed";
import { createTestPatient } from "tests/helper/patient";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";

test.use({ storageState: "tests/.auth/user.json" });

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${getApiUrl()}${path}`, {
    method: "POST",
    headers: getApiHeaders(),
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(
      `POST ${path} failed: ${response.status} — ${await response.text()}`,
    );
  }
  return (await response.json()) as T;
}

test.describe("Facility Patient Identifier - Display", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  let displayName: string;
  let value: string;

  // A facility, patient and encounter of its own: an active identifier config
  // is offered in its facility's patient search and registration, and the
  // value shows wherever its patient does.
  test.beforeAll(async ({ request }) => {
    facilityId = (await createFacility(request)).id;
    patientId = await createTestPatient("Facility Identifier");
    encounterId = await createTestEncounter(facilityId, patientId);
    displayName = `Facility MRN ${faker.string.alphanumeric(6)}`;
    value = faker.string.alphanumeric(10).toUpperCase();

    // Create a facility-level identifier config and set a value for the patient.
    const config = await post<{ id: string }>(
      "/api/v1/patient_identifier_config/",
      {
        facility: facilityId,
        status: "active",
        config: {
          use: "official",
          description: "Facility level identifier",
          system: `https://example.org/${faker.string.uuid()}`,
          required: false,
          unique: false,
          regex: "",
          display: displayName,
          retrieve_config: {
            retrieve_with_dob: false,
            retrieve_with_year_of_birth: false,
            retrieve_with_otp: false,
          },
        },
      },
    );
    await post(`/api/v1/patient/${patientId}/update_identifier/`, {
      config: config.id,
      value,
    });
  });

  test("shows the facility identifier on the patient profile", async ({
    page,
  }) => {
    await page.goto(`/facility/${facilityId}/patient/${patientId}/demography`);

    await expect(page.getByText(displayName).first()).toBeVisible();
    await expect(page.getByText(value).first()).toBeVisible();
  });

  test("shows the facility identifier in the encounter header", async ({
    page,
  }) => {
    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/updates`,
    );

    await expect(page.getByText(displayName).first()).toBeVisible();
    await expect(page.getByText(value).first()).toBeVisible();
  });
});
