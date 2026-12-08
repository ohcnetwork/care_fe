import { expect, type Page } from "@playwright/test";

import { adminApiHeaders, apiBaseUrl } from "./questionnaireV2";

/**
 * The Patient Home path a patient search opens: with the patient's phone
 * number, year of birth and the start of their id. `params` replaces or
 * (with `undefined`) leaves out any of them, for a link Patient Home cannot
 * verify.
 */
export function patientHomePath(
  facilityId: string,
  patient: { id: string; phone_number: string; date_of_birth: string | null },
  params: Partial<
    Record<"phone_number" | "year_of_birth" | "partial_id", string | undefined>
  > = {},
): string {
  const values = {
    phone_number: patient.phone_number,
    year_of_birth: patient.date_of_birth?.slice(0, 4),
    partial_id: patient.id.slice(0, 5),
    ...params,
  };
  const search = new URLSearchParams(
    Object.entries(values).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
  return `/facility/${facilityId}/patients/home?${search}`;
}

/**
 * Opens patient home the way a patient search does: with the patient's phone
 * number, year of birth and the start of the id, which patient home verifies.
 * Unlike the patient page, this works for users outside the patient's
 * organizations, such as the facility admin. Waits for the page to load.
 */
export async function openPatientHome(
  page: Page,
  facilityId: string,
  patientId: string,
) {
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
  await page.goto(`/facility/${facilityId}/patients/home?${search}`);
  await expect(
    page.getByRole("button", { name: "Create Encounter" }),
  ).toBeVisible();
}
