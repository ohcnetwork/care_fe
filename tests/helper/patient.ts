import { faker } from "@faker-js/faker";
import { retryOnCreateLock } from "tests/helper/createLock";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import { apiRequest } from "tests/helper/roleUser";

async function getGovtOrganizationId(
  headers: Record<string, string>,
): Promise<string> {
  const organizationsResponse = await fetch(
    `${apiBaseUrl()}/api/v1/organization/?org_type=govt&limit=1`,
    { headers },
  );
  if (!organizationsResponse.ok) {
    throw new Error(
      `Failed to fetch test patient organizations: ${organizationsResponse.status}`,
    );
  }
  const organizations = (await organizationsResponse.json()) as {
    results: { id: string }[];
  };
  const geoOrganization = organizations.results[0]?.id;
  if (!geoOrganization) {
    throw new Error("No government organization for the test patient");
  }
  return geoOrganization;
}

/**
 * Creates a throwaway patient through the API. Specs that create encounters
 * use one each: the backend caps a patient's active encounters per facility,
 * so creating them for a shared patient eventually rejects every new one.
 * Without a geo organization, the patient goes in the first government one.
 */
export async function createTestPatient(
  namePrefix = "E2E Patient",
  geoOrganizationId?: string,
): Promise<string> {
  const headers = adminApiHeaders();
  const geoOrganization =
    geoOrganizationId ?? (await getGovtOrganizationId(headers));
  const body = {
    name: `${namePrefix} ${faker.string.alphanumeric(12)}`,
    gender: "male",
    phone_number: `+91${faker.helpers.fromRegExp(/[6-9][0-9]{9}/)}`,
    date_of_birth: "1990-01-15",
    geo_organization: geoOrganization,
    identifiers: [],
  };
  // The backend creates one patient at a time.
  const { id } = await retryOnCreateLock(() =>
    apiRequest<{ id: string }>("/api/v1/patient/", { body, headers }),
  );
  return id;
}

/** Same as {@link createTestPatient}. */
export const createPatient = createTestPatient;

const GENDER_LABELS: Record<string, string> = {
  male: "Male",
  female: "Female",
  transgender: "Transgender",
  non_binary: "Non-binary",
};

/** The label the UI shows for an API gender value (the GENDER__* strings). */
export function genderLabel(gender: string): string {
  return GENDER_LABELS[gender] ?? gender;
}
